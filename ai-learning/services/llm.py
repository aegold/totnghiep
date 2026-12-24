"""LLM providers and the fallback chain that guards the live demo.

Order: Gemini -> OpenAI -> Local Heuristic Streamer.

Every provider failure mode - missing key, DNS failure, timeout, HTTP 429, an
exhausted quota, a malformed stream - is caught and falls through to the next
option. A failure *after* tokens have already been emitted does not switch
providers, because replaying from a different model would duplicate text in the
learner's transcript; instead the stream is closed cleanly.
"""

from __future__ import annotations

import logging
from typing import Any, AsyncIterator, Protocol

import httpx

from .config import Settings, get_settings
from .heuristic import LocalHeuristicStreamer
from .rag_service import RetrievedChunk
from .resilience import Bulkhead, CircuitBreaker

logger = logging.getLogger(__name__)

# Module-level resilience guards shared across requests (DDIA Phase 4).
default_circuit_breaker = CircuitBreaker(failure_threshold=3, recovery_seconds=60.0)
default_bulkhead = Bulkhead(max_concurrent=20, acquire_timeout=2.0)

SYSTEM_PROMPT = """Bạn là trợ giảng ảo chuyên ôn thi THPT Quốc gia (Toán học, Vật lý, Hóa học, Tiếng Anh).

Nguyên tắc bắt buộc:
1. Ưu tiên giải thích dựa trên nội dung tài liệu được cung cấp trong phần ngữ cảnh; nếu trích dẫn từ tài liệu, nêu rõ tên tệp và số trang.
2. Không bịa đặt số liệu hoặc trích dẫn không có thật; nếu ngữ cảnh tài liệu chưa đề cập chi tiết, hãy nói rõ và hỗ trợ kiến thức chuẩn chương trình THPT.
3. Trả lời bằng tiếng Việt rõ ràng, mạch lạc, mang tính sư phạm và khích lệ học sinh.
4. Trình bày bằng Markdown: dùng tiêu đề con (###), gạch đầu dòng ngắn gọn, in đậm công thức/thuật ngữ chính, và dùng LaTeX ($...$ hoặc $$...$$) cho biểu thức Toán/Lý/Hóa.
5. Nếu học sinh bôi đen một đoạn văn bản, hãy tập trung giải thích chính xác đoạn đó trước.
"""


def build_messages(
    question: str, chunks: list[RetrievedChunk], selected_text: str | None, history: list[dict[str, Any]]
) -> list[dict[str, str]]:
    """Assemble the chat payload sent to the external provider."""
    context_parts: list[str] = []
    if chunks:
        joined = "\n\n".join(
            f"[{chunk.source_file} - trang {chunk.page_number}]\n{chunk.text}"
            for chunk in chunks
        )
        context_parts.append(f"### Ngữ cảnh từ tài liệu\n{joined}")
    else:
        context_parts.append(
            "### Ngữ cảnh từ tài liệu\n(Không truy xuất được đoạn nào liên quan.)"
        )
    if selected_text:
        context_parts.append(
            f"### Đoạn người học đã bôi đen\n{selected_text.strip()}"
        )

    messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
    for turn in history[-6:]:
        # `history` is client-supplied and only validated as a list of objects,
        # so a stray string must be skipped rather than raise a 500.
        if not isinstance(turn, dict):
            continue
        role = turn.get("role")
        content = turn.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content:
            messages.append({"role": role, "content": content})
    messages.append(
        {
            "role": "user",
            "content": "\n\n".join(context_parts)
            + f"\n\n### Câu hỏi\n{question.strip()}",
        }
    )
    return messages


class Provider(Protocol):
    """A source of answer tokens."""

    name: str

    async def stream(
        self, question: str, chunks: list[RetrievedChunk], selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]: ...


class GeminiProvider:
    """Google Gemini via the streaming REST endpoint."""

    name = "gemini"
    endpoint = "https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def stream(
        self, question: str, chunks: list[RetrievedChunk], selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]:
        messages = build_messages(question, chunks, selected_text, history)
        # Gemini separates the system turn from the conversation turns.
        system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
        turns = [{"role": "model" if m["role"] == "assistant" else "user",
                  "parts": [{"text": m["content"]}]}
                 for m in messages if m["role"] != "system"]

        url = self.endpoint.format(model=self._settings.gemini_model)
        payload = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": turns,
            "generationConfig": {"temperature": 0.4, "maxOutputTokens": 2048},
        }
        headers = {"x-goog-api-key": self._settings.gemini_api_key}

        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=8.0)) as client:
            async with client.stream("POST", url, json=payload, headers=headers) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode("utf-8", "replace")[:200]
                    raise RuntimeError(
                        f"Gemini HTTP {response.status_code}: {detail}"
                    )
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    piece = _extract_gemini_piece(line[5:].strip())
                    if piece:
                        yield piece


def _extract_gemini_piece(payload: str) -> str:
    """Pull the text delta out of one Gemini SSE frame, or '' if absent."""
    import json

    try:
        parsed = json.loads(payload)
    except json.JSONDecodeError:
        return ""
    candidates = parsed.get("candidates") or []
    for candidate in candidates:
        parts = (candidate.get("content") or {}).get("parts") or []
        for part in parts:
            text = part.get("text")
            if isinstance(text, str) and text:
                return text
    return ""
class OpenAIProvider:
    """OpenAI chat completions via SSE."""

    name = "openai"
    endpoint = "https://api.openai.com/v1/chat/completions"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def stream(
        self, question: str, chunks: list[RetrievedChunk], selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]:
        payload = {
            "model": self._settings.openai_model,
            "messages": build_messages(question, chunks, selected_text, history),
            "stream": True,
            "temperature": 0.4,
        }
        headers = {
            "Authorization": f"Bearer {self._settings.openai_api_key}",
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=8.0)) as client:
            async with client.stream(
                "POST", self.endpoint, json=payload, headers=headers
            ) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode("utf-8", "replace")[:200]
                    raise RuntimeError(f"OpenAI HTTP {response.status_code}: {detail}")
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        break
                    piece = _extract_openai_piece(raw)
                    if piece:
                        yield piece


def _extract_openai_piece(payload: str) -> str:
    """Pull `choices[0].delta.content` out of one OpenAI SSE frame."""
    import json

    try:
        parsed = json.loads(payload)
    except json.JSONDecodeError:
        return ""
    for choice in parsed.get("choices") or []:
        content = (choice.get("delta") or {}).get("content")
        if isinstance(content, str) and content:
            return content
    return ""


class OpenRouterProvider:
    """OpenRouter chat completions via OpenAI-compatible SSE, with per-model fallback."""

    name = "openrouter"
    endpoint = "https://openrouter.ai/api/v1/chat/completions"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def _candidate_models(self) -> list[str]:
        seen: set[str] = set()
        models: list[str] = []
        for m in (self._settings.openrouter_model, *self._settings.openrouter_fallback_models):
            cleaned = m.strip()
            if cleaned and cleaned not in seen:
                seen.add(cleaned)
                models.append(cleaned)
        return models

    async def _stream_single_model(
        self,
        model: str,
        messages: list[dict[str, str]],
    ) -> AsyncIterator[str]:
        payload = {
            "model": model,
            "messages": messages,
            "stream": True,
            "temperature": 0.4,
            "max_tokens": 4096,
            "reasoning": {"effort": "low"},
        }
        headers = {
            "Authorization": f"Bearer {self._settings.openrouter_api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "http://localhost:5173",
            "X-Title": "Adaptive LMS THPT",
        }

        async with httpx.AsyncClient(
            timeout=httpx.Timeout(25.0, connect=8.0, read=15.0)
        ) as client:
            async with client.stream(
                "POST", self.endpoint, json=payload, headers=headers
            ) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode("utf-8", "replace")[:200]
                    raise RuntimeError(
                        f"OpenRouter ({model}) HTTP {response.status_code}: {detail}"
                    )
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        break
                    piece = _extract_openai_piece(raw)
                    if piece:
                        yield piece

    async def stream(
        self, question: str, chunks: list[RetrievedChunk], selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]:
        messages = build_messages(question, chunks, selected_text, history)
        models = self._candidate_models()
        last_exc: Exception | None = None

        for model in models:
            emitted = False
            try:
                async for piece in self._stream_single_model(model, messages):
                    emitted = True
                    yield piece
                if emitted:
                    return
                raise RuntimeError(f"OpenRouter ({model}) returned empty response")
            except Exception as exc:
                if emitted:
                    logger.warning(
                        "OpenRouter model %s interrupted mid-stream: %s", model, exc
                    )
                    return
                last_exc = exc
                logger.warning(
                    "OpenRouter model %s failed before first token (%s); trying next model",
                    model,
                    exc,
                )

        raise last_exc or RuntimeError("No OpenRouter models configured")


class MacQwenProvider:
    """Local OpenAI-compatible Qwen3 endpoint on Tailscale Mac Studio (:8000)."""

    name = "mac-qwen"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def stream(
        self, question: str, chunks: list[RetrievedChunk], selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]:
        endpoint = f"{self._settings.local_llm_base_url.rstrip('/')}/chat/completions"
        payload = {
            "model": self._settings.local_llm_model,
            "messages": build_messages(question, chunks, selected_text, history),
            "stream": True,
            "temperature": 0.4,
            "max_tokens": 2048,
        }
        headers = {"Content-Type": "application/json"}

        in_think = False
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(60.0, connect=5.0, read=25.0)
        ) as client:
            async with client.stream(
                "POST", endpoint, json=payload, headers=headers
            ) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode("utf-8", "replace")[:200]
                    raise RuntimeError(f"Mac Qwen HTTP {response.status_code}: {detail}")
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        break
                    piece = _extract_openai_piece(raw)
                    if not piece:
                        continue
                    # Strip <think>...</think> blocks if Qwen3 emits them inline
                    if "<think>" in piece:
                        in_think = True
                        piece = piece.split("<think>", 1)[0]
                    if in_think:
                        if "</think>" in piece:
                            in_think = False
                            piece = piece.split("</think>", 1)[1]
                        else:
                            continue
                    if piece:
                        yield piece


class LocalProvider:
    """Wraps the heuristic streamer behind the same Provider interface."""

    name = "local"

    def __init__(self) -> None:
        self._streamer = LocalHeuristicStreamer()

    async def stream(
        self, question: str, chunks: list[RetrievedChunk], selected_text: str | None,
        history: list[dict[str, Any]],
    ) -> AsyncIterator[str]:
        async for piece in self._streamer.stream(question, chunks, selected_text):
            yield piece


def build_provider_chain(settings: Settings | None = None) -> list[Provider]:
    """Ordered providers, honouring an explicit AI_PROVIDER override."""
    settings = settings or get_settings()
    local = LocalProvider()
    if settings.provider == "local":
        return [local]
    chain: list[Provider] = []
    if settings.provider in ("auto", "openrouter") and settings.openrouter_api_key:
        chain.append(OpenRouterProvider(settings))
    if settings.provider in ("auto", "gemini") and settings.gemini_api_key:
        chain.append(GeminiProvider(settings))
    if settings.provider in ("auto", "openai") and settings.openai_api_key:
        chain.append(OpenAIProvider(settings))
    if settings.provider in ("auto", "mac-qwen") and settings.local_llm_base_url:
        chain.append(MacQwenProvider(settings))
    # The local streamer terminates the chain, so fallback is unconditional.
    return [*chain, local]


async def complete_chat_text(
    messages: list[dict[str, str]],
    settings: Settings | None = None,
    max_tokens: int = 8192,
) -> tuple[str, str]:
    """Non-streaming completion across OpenRouter -> Mac Qwen for structured tasks.

    Returns (text, provider_label). Raises RuntimeError if every external
    completion endpoint fails.
    """
    settings = settings or get_settings()
    errors: list[str] = []

    if settings.provider in ("auto", "openrouter") and settings.openrouter_api_key:
        or_provider = OpenRouterProvider(settings)
        for model in or_provider._candidate_models():
            try:
                async with httpx.AsyncClient(
                    timeout=httpx.Timeout(90.0, connect=8.0, read=75.0)
                ) as client:
                    resp = await client.post(
                        or_provider.endpoint,
                        headers={
                            "Authorization": f"Bearer {settings.openrouter_api_key}",
                            "Content-Type": "application/json",
                            "HTTP-Referer": "http://localhost:5173",
                            "X-Title": "Adaptive LMS THPT",
                        },
                        json={
                            "model": model,
                            "messages": messages,
                            "temperature": 0.1,
                            "max_tokens": max_tokens,
                            "reasoning": {"enabled": False},
                        },
                    )
                if resp.status_code != 200:
                    errors.append(f"openrouter:{model}=HTTP {resp.status_code}")
                    continue
                content = (
                    (resp.json().get("choices") or [{}])[0]
                    .get("message", {})
                    .get("content")
                    or ""
                ).strip()
                if content:
                    return content, f"openrouter:{model}"
                errors.append(f"openrouter:{model}=empty")
            except Exception as exc:
                errors.append(f"openrouter:{model}={type(exc).__name__}")

    if settings.provider in ("auto", "mac-qwen") and settings.local_llm_base_url:
        endpoint = f"{settings.local_llm_base_url.rstrip('/')}/chat/completions"
        no_think_messages = [
            (
                {**m, "content": f"/no_think\n{m['content']}"}
                if i == 0 and m.get("role") == "system"
                else m
            )
            for i, m in enumerate(messages)
        ]
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(90.0, connect=5.0, read=75.0)
            ) as client:
                resp = await client.post(
                    endpoint,
                    headers={"Content-Type": "application/json"},
                    json={
                        "model": settings.local_llm_model,
                        "messages": no_think_messages,
                        "temperature": 0.1,
                        "max_tokens": max_tokens,
                        "chat_template_kwargs": {"enable_thinking": False},
                    },
                )
            if resp.status_code == 200:
                content = (
                    (resp.json().get("choices") or [{}])[0]
                    .get("message", {})
                    .get("content")
                    or ""
                ).strip()
                if "<think>" in content and "</think>" in content:
                    content = content.split("</think>", 1)[1].strip()
                if content:
                    return content, f"mac-qwen:{settings.local_llm_model}"
                errors.append("mac-qwen=empty")
            else:
                errors.append(f"mac-qwen=HTTP {resp.status_code}")
        except Exception as exc:
            errors.append(f"mac-qwen={type(exc).__name__}")

    if settings.provider in ("auto", "local-vl") and settings.vl_ocr_base_url:
        endpoint = f"{settings.vl_ocr_base_url.rstrip('/')}/chat/completions"
        no_think_messages = [
            (
                {**m, "content": f"/no_think\n{m['content']}"}
                if i == 0 and m.get("role") == "system"
                else m
            )
            for i, m in enumerate(messages)
        ]
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(120.0, connect=5.0, read=110.0)
            ) as client:
                resp = await client.post(
                    endpoint,
                    headers={"Content-Type": "application/json"},
                    json={
                        "model": settings.vl_ocr_model,
                        "messages": no_think_messages,
                        "temperature": 0.1,
                        "max_tokens": max_tokens,
                        "chat_template_kwargs": {"enable_thinking": False},
                    },
                )
            if resp.status_code == 200:
                content = (
                    (resp.json().get("choices") or [{}])[0]
                    .get("message", {})
                    .get("content")
                    or ""
                ).strip()
                if "<think>" in content and "</think>" in content:
                    content = content.split("</think>", 1)[1].strip()
                if content:
                    return content, f"local-vl:{settings.vl_ocr_model}"
                errors.append("local-vl=empty")
            else:
                errors.append(f"local-vl=HTTP {resp.status_code}")
        except Exception as exc:
            errors.append(f"local-vl={type(exc).__name__}")

    raise RuntimeError("Không thể gọi mô hình AI biên dịch đề: " + "; ".join(errors))


async def stream_answer(
    question: str,
    chunks: list[RetrievedChunk],
    selected_text: str | None,
    history: list[dict[str, Any]],
    chain: list[Provider],
    circuit_breaker: CircuitBreaker | None = None,
    bulkhead: Bulkhead | None = None,
) -> AsyncIterator[str]:
    """Yield answer tokens, degrading through the chain on any failure.

    External providers are guarded by a CircuitBreaker (fail fast when open) and
    a Bulkhead (cap concurrent upstream streams). The local provider terminates
    the chain unconditionally.
    """
    breaker = circuit_breaker if circuit_breaker is not None else default_circuit_breaker
    guard = bulkhead if bulkhead is not None else default_bulkhead

    for index, provider in enumerate(chain):
        is_external = provider.name != "local"
        if is_external and breaker.is_open(provider.name):
            logger.warning(
                "Circuit OPEN for provider '%s'; failing fast to next provider.",
                provider.name,
            )
            continue

        acquired = False
        if is_external:
            acquired = await guard.acquire()
            if not acquired:
                logger.warning(
                    "Bulkhead saturated for provider '%s'; degrading to next provider.",
                    provider.name,
                )
                continue

        emitted = False
        try:
            async for piece in provider.stream(question, chunks, selected_text, history):
                emitted = True
                yield piece
            if is_external:
                breaker.record_success(provider.name)
            logger.info("Answer served by provider '%s'", provider.name)
            return
        except Exception as exc:
            if is_external:
                opened = breaker.record_failure(provider.name)
                if opened:
                    logger.warning("Circuit tripped OPEN for provider '%s'", provider.name)
            if emitted:
                # Switching models now would repeat text already on screen.
                logger.warning(
                    "Provider '%s' failed mid-stream after emitting tokens (%s); "
                    "closing the answer cleanly.",
                    provider.name,
                    exc,
                )
                yield "\n\n_(Câu trả lời bị ngắt do mất kết nối với dịch vụ AI.)_"
                return
            logger.warning(
                "Provider '%s' unavailable (%s); trying the next provider.",
                provider.name,
                exc,
            )
            if index == len(chain) - 1:
                yield (
                    "\n\n_(Không có dịch vụ AI nào phản hồi. Trợ giảng đã dùng "
                    "chế độ dự phòng cục bộ.)_"
                )
                return
        finally:
            if acquired:
                guard.release()
    # Unreachable in practice: LocalProvider always yields at least once.
    yield ""