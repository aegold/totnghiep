"""Runtime configuration loaded from `.env` with persistent Admin JSON overrides.

Every setting has a safe default so the service starts even when `.env` is
missing entirely - a thesis defense must never hinge on a config file.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

_RUNTIME_OVERRIDES_PATH = (
    Path("/data/ai_runtime_settings.json")
    if Path("/data").exists()
    else BASE_DIR / "data" / "ai_runtime_settings.json"
)


def _load_overrides() -> dict[str, Any]:
    if not _RUNTIME_OVERRIDES_PATH.exists():
        return {}
    try:
        data = json.loads(_RUNTIME_OVERRIDES_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _get_str(overrides: dict[str, Any], key: str, env_key: str, default: str) -> str:
    if key in overrides and overrides[key] is not None:
        return str(overrides[key]).strip()
    return os.getenv(env_key, default).strip()


def _get_int(overrides: dict[str, Any], key: str, env_key: str, default: int) -> int:
    if key in overrides and overrides[key] is not None:
        try:
            return int(overrides[key])
        except (TypeError, ValueError):
            pass
    return int(os.getenv(env_key, str(default)))


def _get_float(overrides: dict[str, Any], key: str, env_key: str, default: float) -> float:
    if key in overrides and overrides[key] is not None:
        try:
            return float(overrides[key])
        except (TypeError, ValueError):
            pass
    return float(os.getenv(env_key, str(default)))


def _abs_path(raw: str, default: Path) -> Path:
    """Resolve a possibly-relative path against the service root."""
    candidate = Path(raw)
    return candidate if candidate.is_absolute() else (BASE_DIR / candidate).resolve()


@dataclass(frozen=True)
class Settings:
    port: int
    gemini_api_key: str
    openai_api_key: str
    gemini_model: str
    openai_model: str
    provider: str
    materials_dir: Path
    chroma_dir: Path
    chunk_size: int
    chunk_overlap: int
    top_k: int
    openrouter_api_key: str = ""
    openrouter_model: str = "google/gemma-4-31b-it:free"
    openrouter_fallback_models: tuple[str, ...] = ("google/gemma-4-26b-a4b-it:free",)
    ocr_service_url: str = "http://100.117.83.71:8006"
    ocr_timeout_seconds: float = 60.0
    vl_ocr_base_url: str = "http://100.117.83.71:11435/v1"
    vl_ocr_model: str = "qwen3-vl:8b-instruct-q4_K_M"
    vl_ocr_timeout_seconds: float = 120.0
    local_llm_base_url: str = ""
    local_llm_model: str = "qwen3-30b-a3b"


def _parse_csv(raw: str) -> tuple[str, ...]:
    return tuple(item.strip() for item in raw.split(",") if item.strip())


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    ov = _load_overrides()
    return Settings(
        port=int(os.getenv("PORT", "8000")),
        gemini_api_key=_get_str(ov, "geminiApiKey", "GEMINI_API_KEY", ""),
        openai_api_key=_get_str(ov, "openaiApiKey", "OPENAI_API_KEY", ""),
        gemini_model=_get_str(ov, "geminiModel", "GEMINI_MODEL", "gemini-2.0-flash"),
        openai_model=_get_str(ov, "openaiModel", "OPENAI_MODEL", "gpt-4o-mini"),
        provider=_get_str(ov, "provider", "AI_PROVIDER", "auto").lower(),
        materials_dir=_abs_path(
            os.getenv("MATERIALS_DIR", "../be-learning/uploads/materials"),
            BASE_DIR / "../be-learning/uploads/materials",
        ),
        chroma_dir=_abs_path(
            os.getenv("CHROMA_PERSIST_DIR", "./data/chromadb"), BASE_DIR / "data/chromadb"
        ),
        chunk_size=_get_int(ov, "chunkSize", "CHUNK_SIZE", 450),
        chunk_overlap=_get_int(ov, "chunkOverlap", "CHUNK_OVERLAP", 50),
        top_k=_get_int(ov, "topK", "TOP_K", 3),
        openrouter_api_key=_get_str(ov, "openrouterApiKey", "OPENROUTER_API_KEY", ""),
        openrouter_model=_get_str(
            ov, "openrouterModel", "OPENROUTER_MODEL", "google/gemma-4-31b-it:free"
        ),
        openrouter_fallback_models=_parse_csv(
            _get_str(
                ov,
                "openrouterFallbackModels",
                "OPENROUTER_FALLBACK_MODELS",
                "google/gemma-4-26b-a4b-it:free",
            )
        ),
        ocr_service_url=_get_str(
            ov, "ocrServiceUrl", "OCR_SERVICE_URL", "http://100.117.83.71:8006"
        ).rstrip("/"),
        ocr_timeout_seconds=_get_float(ov, "ocrTimeoutSeconds", "OCR_TIMEOUT_SECONDS", 60.0),
        vl_ocr_base_url=_get_str(
            ov, "vlOcrBaseUrl", "VL_OCR_BASE_URL", "http://100.117.83.71:11435/v1"
        ).rstrip("/"),
        vl_ocr_model=_get_str(
            ov, "vlOcrModel", "VL_OCR_MODEL", "qwen3-vl:8b-instruct-q4_K_M"
        ),
        vl_ocr_timeout_seconds=_get_float(
            ov, "vlOcrTimeoutSeconds", "VL_OCR_TIMEOUT_SECONDS", 120.0
        ),
        local_llm_base_url=_get_str(
            ov, "localLlmBaseUrl", "LOCAL_LLM_BASE_URL", "http://100.108.55.115:8000/v1"
        ).rstrip("/"),
        local_llm_model=_get_str(ov, "localLlmModel", "LOCAL_LLM_MODEL", "qwen3-30b-a3b"),
    )


def _mask(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "****"
    return f"{key[:4]}…{key[-4:]}"


def get_runtime_settings_view() -> dict[str, Any]:
    """Return current settings for Admin UI with API keys masked."""
    s = get_settings()
    return {
        "provider": s.provider,
        "localLlmBaseUrl": s.local_llm_base_url,
        "localLlmModel": s.local_llm_model,
        "vlOcrBaseUrl": s.vl_ocr_base_url,
        "vlOcrModel": s.vl_ocr_model,
        "ocrServiceUrl": s.ocr_service_url,
        "ocrTimeoutSeconds": s.ocr_timeout_seconds,
        "openrouterModel": s.openrouter_model,
        "openrouterFallbackModels": ",".join(s.openrouter_fallback_models),
        "openrouterKeyConfigured": bool(s.openrouter_api_key),
        "openrouterKeyMasked": _mask(s.openrouter_api_key),
        "geminiModel": s.gemini_model,
        "geminiKeyConfigured": bool(s.gemini_api_key),
        "geminiKeyMasked": _mask(s.gemini_api_key),
        "openaiModel": s.openai_model,
        "openaiKeyConfigured": bool(s.openai_api_key),
        "openaiKeyMasked": _mask(s.openai_api_key),
        "chunkSize": s.chunk_size,
        "chunkOverlap": s.chunk_overlap,
        "topK": s.top_k,
        "overridesPath": str(_RUNTIME_OVERRIDES_PATH),
    }


def update_runtime_settings(updates: dict[str, Any]) -> dict[str, Any]:
    """Persist Admin configuration changes and reload cached Settings immediately."""
    current = _load_overrides()
    allowed = {
        "provider",
        "localLlmBaseUrl",
        "localLlmModel",
        "vlOcrBaseUrl",
        "vlOcrModel",
        "ocrServiceUrl",
        "ocrTimeoutSeconds",
        "openrouterModel",
        "openrouterFallbackModels",
        "geminiModel",
        "openaiModel",
        "chunkSize",
        "chunkOverlap",
        "topK",
    }
    secret_fields = {"openrouterApiKey", "geminiApiKey", "openaiApiKey"}

    for k in allowed:
        if k in updates and updates[k] is not None:
            current[k] = updates[k]

    # Empty secret string preserves existing key; non-empty updates it.
    for sk in secret_fields:
        if sk in updates and isinstance(updates[sk], str) and updates[sk].strip():
            current[sk] = updates[sk].strip()

    _RUNTIME_OVERRIDES_PATH.parent.mkdir(parents=True, exist_ok=True)
    _RUNTIME_OVERRIDES_PATH.write_text(
        json.dumps(current, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    get_settings.cache_clear()
    return get_runtime_settings_view()


def has_any_provider_key(settings: Settings) -> bool:
    """True when at least one external provider is configured."""
    return bool(
        settings.openrouter_api_key
        or settings.local_llm_base_url
        or settings.gemini_api_key
        or settings.openai_api_key
    )
