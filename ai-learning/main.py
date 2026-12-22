"""AI Tutor microservice - FastAPI RAG service for the Adaptive LMS.

Serves `POST /api/v1/ai/tutor/chat-stream`, which the React client consumes
through `useSSEChat` / `SSEParser`. The wire contract is documented in
`fe-learning/src/features/course-learning/types.ts` and is asserted in
`tests/test_sse_contract.py`.
"""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from services import sse
from services.config import get_settings
from services.exam_compiler import compile_exam_questions
from services.exam_extractor import extract_exam_text
from services.llm import build_provider_chain, default_circuit_breaker, stream_answer
from services.rag_service import RagService
from services.resilience import ResponseCache, SlidingWindowRateLimiter

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s %(name)s  %(message)s",
)
logger = logging.getLogger("ai-learning")

ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

# Between the first token and the last, a stalled upstream would leave the
# learner's cursor frozen with no explanation.
KEEPALIVE_INTERVAL_SECONDS = 15.0


class ChatRequest(BaseModel):
    """Mirrors `TutorChatRequest` in fe-learning/types.ts.

    `selected_text` is the field the client actually sends; the brief's
    `highlighted_text` does not exist in the TypeScript type, so accepting it
    would only ever be dead weight.
    """

    courseId: int = Field(ge=0)  # noqa: N815 - mirrors the wire contract
    message: str = Field(min_length=1)
    history: list[dict[str, Any]] = Field(default_factory=list)
    selectedText: str | None = None  # noqa: N815
    materialId: int | None = None  # noqa: N815


_rag = RagService()
_response_cache = ResponseCache()
_rate_limiter = SlidingWindowRateLimiter(
    limit=int(os.getenv("AI_RATE_LIMIT_PER_MINUTE", "30")),
    window_seconds=60.0,
)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if os.getenv("AI_SKIP_STARTUP_INDEX", "").lower() in ("1", "true", "yes"):
        logger.info("Skipping in-process indexing (managed by external worker_ingest.py)")
    else:
        chunk_count = _rag.ensure_indexed()
        logger.info("RAG ready with %d chunks", chunk_count)
    yield


app = FastAPI(
    title="AI Tutor Microservice",
    version="1.0.0",
    description="RAG-grounded Vietnamese tutor for the Adaptive LMS.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["Content-Type", "Cache-Control"],
)


@app.get("/api/v1/health")
async def health() -> dict[str, Any]:
    """Liveness probe used by start-all.bat's readiness gate."""
    settings = get_settings()
    providers = [provider.name for provider in build_provider_chain(settings)]
    return {
        "status": "UP",
        "service": "ai-tutor",
        "chunks": _rag.chunk_count,
        "providers": providers,
        "ocrService": settings.ocr_service_url,
        "localLlm": settings.local_llm_model if settings.local_llm_base_url else None,
        "cache": _response_cache.stats(),
        "circuitBreakers": default_circuit_breaker.snapshot(),
    }


@app.post("/api/v1/ai/exams/parse-file")
async def parse_exam_file(
    file: UploadFile = File(...),
    subjectCode: str = Form("TOAN"),  # noqa: N803
    ocrMode: str = Form("auto"),  # noqa: N803
) -> Any:
    """Extract text (.docx/.pdf/image via PaddleOCR+VietOCR) and compile questions."""
    raw_bytes = await file.read()
    if not raw_bytes:
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": "Tệp tải lên bị rỗng."},
        )
    if len(raw_bytes) > 15 * 1024 * 1024:
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": "Kích thước tệp vượt quá 15MB."},
        )

    try:
        extracted = await extract_exam_text(
            filename=file.filename or "exam.pdf",
            raw_bytes=raw_bytes,
            subject_code=subjectCode,
            ocr_mode=ocrMode,
        )
    except ValueError as exc:
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": str(exc)},
        )

    if not extracted.text.strip():
        return JSONResponse(
            status_code=422,
            content={
                "success": False,
                "message": "Không trích xuất được nội dung văn bản từ tệp này.",
            },
        )

    questions, provider = await compile_exam_questions(
        extracted.text, subject_code=subjectCode
    )
    return {
        "success": True,
        "data": {
            "filename": file.filename,
            "extractionMethod": extracted.extraction_method,
            "pageCount": extracted.page_count,
            "ocrPages": extracted.ocr_pages,
            "warnings": extracted.warnings,
            "provider": provider,
            "rawTextPreview": extracted.text[:1200],
            "questions": questions,
        },
        "message": f"Đã biên dịch {len(questions)} câu hỏi từ tệp.",
    }


@app.post("/api/v1/ai/tutor/chat-stream")
async def chat_stream(request: ChatRequest, raw_request: Request) -> Any:
    """Stream a grounded answer as Server-Sent Events.

    Protected by a per-client sliding-window rate limiter, a single-turn
    response cache, and circuit-breaker / bulkhead guards on external LLMs.
    """
    client_ip = (
        raw_request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        or (raw_request.client.host if raw_request.client else "unknown")
    )
    allowed, remaining, retry_after = _rate_limiter.allow(client_ip)
    if not allowed:
        return JSONResponse(
            status_code=429,
            content={
                "success": False,
                "errorCode": "RATE_LIMIT_EXCEEDED",
                "message": "Bạn đặt câu hỏi quá nhanh, vui lòng thử lại sau ít giây.",
            },
            headers={"Retry-After": str(retry_after)},
        )

    cacheable = len(request.history) == 0
    cache_key = (
        ResponseCache.make_key(
            request.courseId, request.message, request.selectedText, _rag.chunk_count
        )
        if cacheable
        else None
    )
    cached = _response_cache.get(cache_key) if cache_key else None
    if cached is not None:
        async def cached_event_source() -> AsyncIterator[str]:
            for source in cached.citations:
                yield sse.citation(source)
            # Replay cached answer in small deltas so SSE clients render smoothly.
            step = 24
            for i in range(0, len(cached.text), step):
                yield sse.token(cached.text[i : i + step])
            if cached.citations:
                yield sse.sources(cached.citations)
            yield sse.done()

        return StreamingResponse(
            cached_event_source(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
                "X-Cache": "HIT",
                "X-RateLimit-Remaining": str(remaining),
            },
        )

    chunks = _rag.retrieve(
        request.message, request.selectedText
    )
    if chunks:
        logger.info(
            "Retrieved %d chunk(s) for course %s", len(chunks), request.courseId
        )
    else:
        # Not an error: the learner may be asking without selecting anything.
        logger.info("No chunk retrieved; answering from selection/history only.")

    chain = build_provider_chain()
    citations = [chunk.to_citation() for chunk in chunks]

    async def event_source() -> AsyncIterator[str]:
        # Citations first so the badges exist before any prose renders.
        for source in citations:
            yield sse.citation(source)

        collected: list[str] = []
        last_beat = asyncio.get_event_loop().time()
        try:
            generator = stream_answer(
                request.message, chunks, request.selectedText, request.history, chain
            )
            pending_task: asyncio.Task[str] | None = None
            while True:
                if pending_task is None:
                    pending_task = asyncio.create_task(generator.__anext__())
                done, _ = await asyncio.wait(
                    {pending_task}, timeout=KEEPALIVE_INTERVAL_SECONDS
                )
                if not done:
                    yield sse.keepalive()
                    continue
                try:
                    piece = pending_task.result()
                except StopAsyncIteration:
                    pending_task = None
                    break
                pending_task = None

                now = asyncio.get_event_loop().time()
                if now - last_beat > KEEPALIVE_INTERVAL_SECONDS:
                    yield sse.keepalive()
                    last_beat = now
                if piece:
                    collected.append(piece)
                    yield sse.token(piece)
        except Exception as exc:  # pragma: no cover - defensive
            logger.exception("Stream failed: %s", exc)
            yield sse.error(
                "Trợ giảng AI gặp sự cố khi xử lý câu hỏi. Vui lòng thử lại."
            )
        else:
            if cache_key and collected:
                _response_cache.put(cache_key, "".join(collected), citations)

        if citations:
            yield sse.sources(citations)
        yield sse.done()

    return StreamingResponse(
        event_source(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Cache": "MISS",
            "X-RateLimit-Remaining": str(remaining),
            "Connection": "keep-alive",
            # Without this, nginx-style proxies may buffer the whole stream and
            # the UI would appear to hang until generation completed.
            "X-Accel-Buffering": "no",
        },
    )