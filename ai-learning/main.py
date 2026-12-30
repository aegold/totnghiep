"""AI Tutor microservice - FastAPI RAG service for the Adaptive LMS.

Serves `POST /api/v1/ai/tutor/chat-stream`, which the React client consumes
through `useSSEChat` / `SSEParser`. The wire contract is documented in
`fe-learning/src/features/course-learning/types.ts` and is asserted in
`tests/test_sse_contract.py`.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from services import sse
from services.config import get_runtime_settings_view, get_settings, update_runtime_settings
from services.exam_compiler import compile_exam_questions, extract_answers_and_explanations
from services.exam_extractor import extract_exam_text
from services.exam_media import get_exam_media_dir, new_import_id, save_media_bytes
from services.llm import build_provider_chain, current_subject_code, default_circuit_breaker, stream_answer
from services.rag_service import RagService
from services.resilience import ResponseCache, SlidingWindowRateLimiter
from services import system_monitor

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-7s %(name)s  %(message)s",
)
system_monitor.install_log_buffer()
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
    subjectCode: str | None = None  # noqa: N815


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
    allow_origin_regex=r"^https?://.*$",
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


@app.get("/api/v1/ai/admin/status")
async def admin_status(probe: bool = False) -> dict[str, Any]:
    """Internal status endpoint consumed by Backend AdminSystemController."""
    return system_monitor.get_ai_status(
        rag_chunks=_rag.chunk_count,
        cache_stats=_response_cache.stats(),
        circuit_breakers=default_circuit_breaker.snapshot(),
        live_probe=probe,
    )


@app.get("/api/v1/ai/admin/logs")
async def admin_logs(level: str = "ALL", q: str = "", limit: int = 150) -> dict[str, Any]:
    """Return buffered AI service logs for the Admin Ops Console."""
    bounded = max(1, min(limit, 500))
    return {
        "logs": system_monitor.get_logs(level=level, query=q, limit=bounded),
        "counts": system_monitor.log_counts(),
    }


@app.delete("/api/v1/ai/admin/logs")
async def admin_clear_logs() -> dict[str, Any]:
    """Clear the in-memory AI log ring buffer."""
    cleared = system_monitor.clear_logs()
    return {"cleared": cleared}


@app.get("/api/v1/ai/admin/config")
async def admin_get_config() -> dict[str, Any]:
    """Return runtime AI/LLM/OCR/RAG settings (API keys masked)."""
    return get_runtime_settings_view()


@app.put("/api/v1/ai/admin/config")
async def admin_update_config(payload: dict[str, Any]) -> dict[str, Any]:
    """Persist and hot-reload runtime AI/LLM/OCR/RAG settings."""
    updated = update_runtime_settings(payload)
    logger.info("Admin updated AI runtime config: provider=%s", updated.get("provider"))
    return updated


@app.post("/api/v1/ai/admin/actions/reindex-rag")
async def admin_reindex_rag() -> dict[str, Any]:
    """Force rebuild of the ChromaDB RAG index from materials directory."""
    chunks = _rag.ensure_indexed()
    logger.info("Admin triggered RAG reindex: %d chunks", chunks)
    return {"status": "OK", "chunks": chunks}


@app.post("/api/v1/ai/admin/actions/clear-cache")
async def admin_clear_cache() -> dict[str, Any]:
    """Clear AI response cache and reset provider circuit breakers."""
    _response_cache._store.clear() if hasattr(_response_cache, "_store") else None
    if hasattr(default_circuit_breaker, "_failures"):
        default_circuit_breaker._failures.clear()
    if hasattr(default_circuit_breaker, "_open_until"):
        default_circuit_breaker._open_until.clear()
    logger.info("Admin cleared AI cache and reset circuit breakers")
    return {"status": "OK", "cache": _response_cache.stats(), "circuitBreakers": default_circuit_breaker.snapshot()}


DEBUG_IMPORT_DIR = Path("/data/debug_imports") if Path("/data").exists() else Path("./data/debug_imports")


def _save_debug_import(
    filename: str,
    extracted_text: str,
    extraction_method: str,
    cleaned_noise_count: int,
    questions: list[dict[str, Any]],
) -> str | None:
    """Save a temporary JSON comparison file of the import run (keeps latest 20)."""
    try:
        DEBUG_IMPORT_DIR.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        safe_stem = re.sub(r"[^a-zA-Z0-9._-]+", "_", Path(filename).stem)[:40] or "exam"
        out_name = f"{ts}_{safe_stem}.json"
        answers, explanations = extract_answers_and_explanations(extracted_text)
        payload = {
            "filename": filename,
            "timestampUtc": ts,
            "extractionMethod": extraction_method,
            "cleanedNoiseCount": cleaned_noise_count,
            "detectedAnswerKey": answers,
            "detectedExplanations": explanations,
            "questionCount": len(questions),
            "cleanedText": extracted_text,
            "compiledQuestions": questions,
        }
        (DEBUG_IMPORT_DIR / out_name).write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        files = sorted(DEBUG_IMPORT_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in files[20:]:
            old.unlink(missing_ok=True)
        return out_name
    except Exception as exc:
        logger.warning("Failed to save debug import file: %s", exc)
        return None


@app.get("/api/v1/ai/exams/media/{import_id}/{filename}")
async def get_exam_media(import_id: str, filename: str) -> Any:
    """Serve an extracted or uploaded exam illustration image."""
    safe_import = re.sub(r"[^a-zA-Z0-9_-]", "", import_id)
    safe_name = Path(filename).name
    if not safe_import or not safe_name:
        return JSONResponse(status_code=400, content={"success": False, "message": "Đường dẫn ảnh không hợp lệ."})
    base_dir = get_exam_media_dir().resolve()
    target = (base_dir / safe_import / safe_name).resolve()
    if base_dir not in target.parents or not target.is_file():
        return JSONResponse(status_code=404, content={"success": False, "message": "Không tìm thấy ảnh minh họa."})
    ext = target.suffix.lower()
    media_type = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".bmp": "image/bmp",
    }.get(ext, "application/octet-stream")
    return FileResponse(
        path=str(target),
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.post("/api/v1/ai/exams/media/upload")
async def upload_exam_media(
    file: UploadFile = File(...),
    importId: str = Form(""),  # noqa: N803
) -> Any:
    """Allow teachers to upload/attach an illustration image during exam review."""
    raw_bytes = await file.read()
    if not raw_bytes:
        return JSONResponse(status_code=400, content={"success": False, "message": "Tệp ảnh bị rỗng."})
    if len(raw_bytes) > 5 * 1024 * 1024:
        return JSONResponse(status_code=400, content={"success": False, "message": "Ảnh vượt quá 5MB."})
    ext = Path(file.filename or "image.png").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp", ".bmp"}:
        return JSONResponse(status_code=400, content={"success": False, "message": "Chỉ hỗ trợ ảnh PNG, JPG, WEBP, BMP."})
    target_import = re.sub(r"[^a-zA-Z0-9_-]", "", importId) or new_import_id()
    safe_name = f"manual_{new_import_id()[:8]}{ext}"
    url = save_media_bytes(target_import, safe_name, raw_bytes)
    return {"success": True, "data": {"importId": target_import, "url": url, "filename": safe_name}}


@app.get("/api/v1/ai/exams/debug/{debug_name}")
async def download_debug_import(debug_name: str) -> Any:
    """Download a temporary JSON comparison file produced during exam import."""
    safe = Path(debug_name).name
    target = DEBUG_IMPORT_DIR / safe
    if not safe.endswith(".json") or not target.is_file():
        return JSONResponse(status_code=404, content={"success": False, "message": "Không tìm thấy file đối chiếu."})
    return FileResponse(path=str(target), media_type="application/json", filename=safe)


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

    import_id = new_import_id()
    try:
        extracted = await extract_exam_text(
            filename=file.filename or "exam.pdf",
            raw_bytes=raw_bytes,
            subject_code=subjectCode,
            ocr_mode=ocrMode,
            import_id=import_id,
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

    media_map = {aid: asset.url for aid, asset in extracted.media_assets.items()}
    try:
        questions, provider = await compile_exam_questions(
            extracted.text,
            subject_code=subjectCode,
            media_map=media_map,
        )
    except Exception as exc:
        logger.exception("compile_exam_questions failed: %s", exc)
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "message": f"Lỗi biên dịch câu hỏi bằng AI: {exc}",
            },
        )
    answered_count = sum(1 for q in questions if q.get("hasAnswer"))
    missing_answer_count = len(questions) - answered_count
    group_ids = {
        q["contentPayload"].get("groupId")
        for q in questions
        if isinstance(q.get("contentPayload"), dict) and q["contentPayload"].get("groupId")
    }
    debug_file = _save_debug_import(
        filename=file.filename or "exam.pdf",
        extracted_text=extracted.text,
        extraction_method=extracted.extraction_method,
        cleaned_noise_count=extracted.cleaned_noise_count,
        questions=questions,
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
            "hasAnswerKey": answered_count > 0,
            "answeredCount": answered_count,
            "missingAnswerCount": missing_answer_count,
            "groupCount": len(group_ids),
            "cleanedNoiseCount": extracted.cleaned_noise_count,
            "importId": import_id,
            "mediaCount": len(extracted.media_assets),
            "debugFile": debug_file,
            "rawTextPreview": extracted.text[:1200],
            "questions": questions,
        },
        "message": f"Đã biên dịch {len(questions)} câu hỏi từ tệp.",
    }


@app.post("/api/v1/ai/exams/parse-file-stream")
async def parse_exam_file_stream(
    file: UploadFile = File(...),
    subjectCode: str = Form("TOAN"),  # noqa: N803
    ocrMode: str = Form("auto"),  # noqa: N803
) -> Any:
    """Stream real-time extraction/OCR and LLM compilation progress as SSE."""
    raw_bytes = await file.read()
    filename = file.filename or "exam.pdf"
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

    queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()

    async def on_extract_progress(current: int, total: int, message: str) -> None:
        max_extract_pct = 40 if ocrMode in ("vl_ocr", "force_ocr") else 12
        pct = 3 + int((current / max(1, total)) * max_extract_pct)
        await queue.put(
            ("progress", {"stage": "extract", "current": current, "total": total, "percent": pct, "message": message})
        )

    async def on_compile_progress(current: int, total: int, message: str, explicit_pct: int | None = None) -> None:
        pct = explicit_pct if explicit_pct is not None else (15 + int((current / max(1, total)) * 80))
        await queue.put(
            ("progress", {"stage": "compile", "current": current, "total": total, "percent": pct, "message": message})
        )

    import_id = new_import_id()

    async def worker() -> None:
        try:
            await queue.put(
                ("progress", {"stage": "extract", "current": 0, "total": 1, "percent": 3, "message": "Đang khởi tạo trình trích xuất…"})
            )
            extracted = await extract_exam_text(
                filename=filename,
                raw_bytes=raw_bytes,
                subject_code=subjectCode,
                ocr_mode=ocrMode,
                import_id=import_id,
                on_progress=on_extract_progress,
            )
            if not extracted.text.strip():
                await queue.put(
                    ("error", {"success": False, "message": "Không trích xuất được nội dung văn bản từ tệp này."})
                )
                return

            await queue.put(
                ("progress", {"stage": "compile", "current": 0, "total": 1, "percent": 15, "message": "Đang phân tích cấu trúc & biên dịch câu hỏi…"})
            )
            media_map = {aid: asset.url for aid, asset in extracted.media_assets.items()}
            questions, provider = await compile_exam_questions(
                extracted.text,
                subject_code=subjectCode,
                media_map=media_map,
                on_progress=on_compile_progress,
            )
            answered_count = sum(1 for q in questions if q.get("hasAnswer"))
            missing_answer_count = len(questions) - answered_count
            group_ids = {
                q["contentPayload"].get("groupId")
                for q in questions
                if isinstance(q.get("contentPayload"), dict) and q["contentPayload"].get("groupId")
            }
            debug_file = _save_debug_import(
                filename=filename,
                extracted_text=extracted.text,
                extraction_method=extracted.extraction_method,
                cleaned_noise_count=extracted.cleaned_noise_count,
                questions=questions,
            )
            await queue.put(
                (
                    "result",
                    {
                        "success": True,
                        "data": {
                            "filename": filename,
                            "extractionMethod": extracted.extraction_method,
                            "pageCount": extracted.page_count,
                            "ocrPages": extracted.ocr_pages,
                            "warnings": extracted.warnings,
                            "provider": provider,
                            "hasAnswerKey": answered_count > 0,
                            "answeredCount": answered_count,
                            "missingAnswerCount": missing_answer_count,
                            "groupCount": len(group_ids),
                            "cleanedNoiseCount": extracted.cleaned_noise_count,
                            "importId": import_id,
            "mediaCount": len(extracted.media_assets),
            "debugFile": debug_file,
                            "rawTextPreview": extracted.text[:1200],
                            "questions": questions,
                        },
                        "message": f"Đã biên dịch {len(questions)} câu hỏi từ tệp.",
                    },
                )
            )
        except Exception as exc:
            logger.exception("parse_exam_file_stream failed: %s", exc)
            await queue.put(
                ("error", {"success": False, "message": f"Lỗi biên dịch đề thi: {exc}"})
            )
        finally:
            await queue.put(None)

    async def event_stream() -> AsyncIterator[str]:
        task = asyncio.create_task(worker())
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                event_name, payload = item
                yield f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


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
            request.courseId,
            f"[{request.subjectCode or ''}] {request.message}",
            request.selectedText,
            _rag.chunk_count,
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
        request.message, request.selectedText, subject_code=request.subjectCode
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
        token = current_subject_code.set(request.subjectCode)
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
        finally:
            current_subject_code.reset(token)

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