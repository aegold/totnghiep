"""In-memory log ring buffer and live infrastructure / LLM health probes for AI Tutor."""

from __future__ import annotations

import logging
import os
import platform
import threading
import time
import traceback
from collections import deque
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from services.config import Settings, get_settings

_START_TIME = time.monotonic()
_LOG_LOCK = threading.Lock()
_LOG_BUFFER: deque[dict[str, Any]] = deque(maxlen=500)
_INSTALLED = False


class InMemoryLogHandler(logging.Handler):
    """Captures recent AI service logs (INFO/WARNING/ERROR + tracebacks)."""

    def emit(self, record: logging.LogRecord) -> None:
        try:
            level = record.levelname.upper()
            if level == "WARNING":
                level = "WARN"
            tb: str | None = None
            if record.exc_info:
                tb = "".join(traceback.format_exception(*record.exc_info)).strip()
            entry = {
                "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
                "source": "AI",
                "level": level,
                "logger": record.name,
                "message": record.getMessage(),
                "stackTrace": tb,
            }
            with _LOG_LOCK:
                _LOG_BUFFER.append(entry)
        except Exception:  # pragma: no cover - never break logging
            pass


def install_log_buffer() -> None:
    """Attach the ring buffer handler once to the root logger (avoid duplicates)."""
    global _INSTALLED
    if _INSTALLED:
        return
    handler = InMemoryLogHandler(level=logging.INFO)
    root = logging.getLogger()
    root.addHandler(handler)
    # Attach to non-propagating uvicorn loggers only so events are never recorded twice.
    for name in ("uvicorn", "uvicorn.error"):
        lg = logging.getLogger(name)
        if not lg.propagate and handler not in lg.handlers:
            lg.addHandler(handler)
    _INSTALLED = True


def get_logs(level: str = "ALL", query: str = "", limit: int = 150) -> list[dict[str, Any]]:
    lvl = (level or "ALL").upper()
    if lvl == "WARNING":
        lvl = "WARN"
    q = (query or "").strip().lower()
    with _LOG_LOCK:
        snapshot = list(reversed(_LOG_BUFFER))
    out: list[dict[str, Any]] = []
    for item in snapshot:
        if lvl != "ALL" and item["level"] != lvl:
            continue
        if q and q not in item["message"].lower() and q not in (item["logger"] or "").lower() and q not in (item["stackTrace"] or "").lower():
            continue
        out.append(item)
        if len(out) >= limit:
            break
    return out


def log_counts() -> dict[str, int]:
    with _LOG_LOCK:
        items = list(_LOG_BUFFER)
    counts = {"total": len(items), "error": 0, "warn": 0, "info": 0}
    for it in items:
        lv = it["level"]
        if lv in ("ERROR", "CRITICAL"):
            counts["error"] += 1
        elif lv == "WARN":
            counts["warn"] += 1
        else:
            counts["info"] += 1
    return counts


def clear_logs() -> int:
    with _LOG_LOCK:
        n = len(_LOG_BUFFER)
        _LOG_BUFFER.clear()
        return n


def _mask_key(key: str) -> str | None:
    if not key:
        return None
    if len(key) <= 8:
        return "****"
    return f"{key[:4]}…{key[-4:]}"


def _read_rss_mb() -> float | None:
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    kb = int(line.split()[1])
                    return round(kb / 1024.0, 1)
    except Exception:
        return None
    return None


def _probe_url(url: str, timeout: float = 2.5, headers: dict[str, str] | None = None) -> tuple[str, int | None, str | None]:
    t0 = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout, follow_redirects=True) as client:
            resp = client.get(url, headers=headers or {})
        ms = int((time.perf_counter() - t0) * 1000)
        if resp.status_code < 500:
            return ("UP", ms, f"HTTP {resp.status_code}")
        return ("DEGRADED", ms, f"HTTP {resp.status_code}")
    except Exception as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        return ("DOWN", ms, str(exc)[:180])


def _build_provider_entries(settings: Settings, live_probe: bool) -> list[dict[str, Any]]:
    providers: list[dict[str, Any]] = []

    # 1. Local LLM (Mac Studio Qwen / Ollama OpenAI-compatible)
    local_cfg = bool(settings.local_llm_base_url)
    local_status, local_ms, local_detail = ("CONFIGURED", None, None)
    if local_cfg and live_probe:
        local_status, local_ms, local_detail = _probe_url(f"{settings.local_llm_base_url}/models", timeout=2.5)
    providers.append({
        "id": "local-llm",
        "name": "Local LLM (Qwen / OpenAI-compat)",
        "role": "Gia sư AI & Biên dịch đề thi",
        "model": settings.local_llm_model,
        "endpoint": settings.local_llm_base_url or "—",
        "apiKeyConfigured": local_cfg,
        "apiKeyMasked": "local (no key)" if local_cfg else None,
        "status": local_status if local_cfg else "UNCONFIGURED",
        "latencyMs": local_ms,
        "detail": local_detail,
    })

    # 2. VL OCR (Qwen3-VL 8B)
    vl_cfg = bool(settings.vl_ocr_base_url)
    vl_status, vl_ms, vl_detail = ("CONFIGURED", None, None)
    if vl_cfg and live_probe:
        vl_status, vl_ms, vl_detail = _probe_url(f"{settings.vl_ocr_base_url}/models", timeout=2.5)
    providers.append({
        "id": "vl-ocr",
        "name": "Vision LLM (Qwen VL)",
        "role": "Nhận diện đề thi dạng ảnh / bảng",
        "model": settings.vl_ocr_model,
        "endpoint": settings.vl_ocr_base_url or "—",
        "apiKeyConfigured": vl_cfg,
        "apiKeyMasked": "local (no key)" if vl_cfg else None,
        "status": vl_status if vl_cfg else "UNCONFIGURED",
        "latencyMs": vl_ms,
        "detail": vl_detail,
    })

    # 3. OpenRouter (NVIDIA Nemotron / Gemma)
    or_cfg = bool(settings.openrouter_api_key)
    or_status, or_ms, or_detail = ("CONFIGURED", None, None)
    if or_cfg and live_probe:
        or_status, or_ms, or_detail = _probe_url(
            "https://openrouter.ai/api/v1/models",
            timeout=3.0,
            headers={"Authorization": f"Bearer {settings.openrouter_api_key}"},
        )
    providers.append({
        "id": "openrouter",
        "name": "OpenRouter (NVIDIA / Gemma)",
        "role": "Cloud LLM dự phòng",
        "model": settings.openrouter_model,
        "fallbacks": list(settings.openrouter_fallback_models),
        "endpoint": "https://openrouter.ai/api/v1",
        "apiKeyConfigured": or_cfg,
        "apiKeyMasked": _mask_key(settings.openrouter_api_key),
        "status": or_status if or_cfg else "UNCONFIGURED",
        "latencyMs": or_ms,
        "detail": or_detail,
    })

    # 4. Google Gemini
    gm_cfg = bool(settings.gemini_api_key)
    gm_status, gm_ms, gm_detail = ("CONFIGURED", None, None)
    if gm_cfg and live_probe:
        gm_status, gm_ms, gm_detail = _probe_url(
            f"https://generativelanguage.googleapis.com/v1beta/models?key={settings.gemini_api_key}",
            timeout=3.0,
        )
    providers.append({
        "id": "gemini",
        "name": "Google Gemini",
        "role": "Cloud LLM đa phương thức",
        "model": settings.gemini_model,
        "endpoint": "https://generativelanguage.googleapis.com/v1beta",
        "apiKeyConfigured": gm_cfg,
        "apiKeyMasked": _mask_key(settings.gemini_api_key),
        "status": gm_status if gm_cfg else "UNCONFIGURED",
        "latencyMs": gm_ms,
        "detail": gm_detail,
    })

    # 5. OpenAI
    oa_cfg = bool(settings.openai_api_key)
    oa_status, oa_ms, oa_detail = ("CONFIGURED", None, None)
    if oa_cfg and live_probe:
        oa_status, oa_ms, oa_detail = _probe_url(
            "https://api.openai.com/v1/models",
            timeout=3.0,
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
        )
    providers.append({
        "id": "openai",
        "name": "OpenAI",
        "role": "Cloud LLM dự phòng",
        "model": settings.openai_model,
        "endpoint": "https://api.openai.com/v1",
        "apiKeyConfigured": oa_cfg,
        "apiKeyMasked": _mask_key(settings.openai_api_key),
        "status": oa_status if oa_cfg else "UNCONFIGURED",
        "latencyMs": oa_ms,
        "detail": oa_detail,
    })

    return providers


def get_ai_status(
    rag_chunks: int,
    cache_stats: dict[str, Any],
    circuit_breakers: dict[str, Any],
    live_probe: bool = False,
) -> dict[str, Any]:
    settings = get_settings()
    ocr_url = settings.ocr_service_url
    ocr_status, ocr_ms, ocr_detail = ("CONFIGURED", None, None)
    if ocr_url and live_probe:
        ocr_status, ocr_ms, ocr_detail = _probe_url(f"{ocr_url}/health", timeout=2.5)
        if ocr_status == "DOWN":
            # Fallback probe root URL if /health does not exist
            ocr_status, ocr_ms, ocr_detail = _probe_url(ocr_url, timeout=2.0)

    chroma_path = str(settings.chroma_dir)
    chroma_exists = os.path.exists(chroma_path)
    parsed_ocr = urlparse(ocr_url) if ocr_url else None

    return {
        "status": "UP",
        "service": "ai-tutor",
        "uptimeSeconds": int(time.monotonic() - _START_TIME),
        "pythonVersion": platform.python_version(),
        "rssMemoryMb": _read_rss_mb(),
        "providerMode": settings.provider,
        "ocrService": {
            "url": ocr_url,
            "host": parsed_ocr.netloc if parsed_ocr else None,
            "status": ocr_status if ocr_url else "UNCONFIGURED",
            "latencyMs": ocr_ms,
            "detail": ocr_detail,
            "timeoutSeconds": settings.ocr_timeout_seconds,
        },
        "chromaDb": {
            "path": chroma_path,
            "status": "UP" if chroma_exists else "DEGRADED",
            "chunks": rag_chunks,
            "materialsDir": str(settings.materials_dir),
            "chunkSize": settings.chunk_size,
            "topK": settings.top_k,
        },
        "providers": _build_provider_entries(settings, live_probe=live_probe),
        "cache": cache_stats,
        "circuitBreakers": circuit_breakers,
        "logCounts": log_counts(),
    }
