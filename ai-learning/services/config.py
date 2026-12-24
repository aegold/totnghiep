"""Runtime configuration loaded from `.env`.

Every setting has a safe default so the service starts even when `.env` is
missing entirely - a thesis defense must never hinge on a config file.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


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
    return Settings(
        port=int(os.getenv("PORT", "8000")),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.0-flash"),
        openai_model=os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
        provider=os.getenv("AI_PROVIDER", "auto").strip().lower(),
        materials_dir=_abs_path(
            os.getenv("MATERIALS_DIR", "../be-learning/uploads/materials"),
            BASE_DIR / "../be-learning/uploads/materials",
        ),
        chroma_dir=_abs_path(
            os.getenv("CHROMA_PERSIST_DIR", "./data/chromadb"), BASE_DIR / "data/chromadb"
        ),
        chunk_size=int(os.getenv("CHUNK_SIZE", "450")),
        chunk_overlap=int(os.getenv("CHUNK_OVERLAP", "50")),
        top_k=int(os.getenv("TOP_K", "3")),
        openrouter_api_key=os.getenv("OPENROUTER_API_KEY", "").strip(),
        openrouter_model=os.getenv("OPENROUTER_MODEL", "google/gemma-4-31b-it:free").strip(),
        openrouter_fallback_models=_parse_csv(
            os.getenv("OPENROUTER_FALLBACK_MODELS", "google/gemma-4-26b-a4b-it:free")
        ),
        ocr_service_url=os.getenv("OCR_SERVICE_URL", "http://100.117.83.71:8006").strip().rstrip("/"),
        ocr_timeout_seconds=float(os.getenv("OCR_TIMEOUT_SECONDS", "60")),
        vl_ocr_base_url=os.getenv("VL_OCR_BASE_URL", "http://100.117.83.71:11435/v1").strip().rstrip("/"),
        vl_ocr_model=os.getenv("VL_OCR_MODEL", "qwen3-vl:8b-instruct-q4_K_M").strip(),
        vl_ocr_timeout_seconds=float(os.getenv("VL_OCR_TIMEOUT_SECONDS", "120")),
        local_llm_base_url=os.getenv("LOCAL_LLM_BASE_URL", "http://100.108.55.115:8000/v1").strip().rstrip("/"),
        local_llm_model=os.getenv("LOCAL_LLM_MODEL", "qwen3-30b-a3b").strip(),
    )


def has_any_provider_key(settings: Settings) -> bool:
    """True when at least one external provider is configured."""
    return bool(
        settings.openrouter_api_key
        or settings.local_llm_base_url
        or settings.gemini_api_key
        or settings.openai_api_key
    )