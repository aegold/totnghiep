"""Extracts text from .docx, .pdf (text or scanned), and image exam files.

Scanned PDF pages (< 60 chars from pypdf) and image files are routed to the
Tailscale Linux PaddleOCR + VietOCR service at `settings.ocr_service_url`.
"""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass, field
from pathlib import Path

import httpx
from docx import Document
from pypdf import PdfReader

from .config import Settings, get_settings

logger = logging.getLogger(__name__)

MAX_PDF_PAGES = 20
SCAN_CHAR_THRESHOLD = 60
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}


@dataclass
class ExtractionResult:
    text: str
    extraction_method: str
    page_count: int
    ocr_pages: list[int] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _extract_docx(raw_bytes: bytes) -> ExtractionResult:
    doc = Document(io.BytesIO(raw_bytes))
    parts: list[str] = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if t:
            parts.append(t)
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))
    return ExtractionResult(
        text="\n".join(parts),
        extraction_method="docx",
        page_count=1,
    )


async def _call_ocr(
    filename: str,
    raw_bytes: bytes,
    content_type: str,
    page: int | None,
    recognizer: str,
    settings: Settings,
) -> str:
    url = f"{settings.ocr_service_url.rstrip('/')}/v1/ocr"
    data: dict[str, str] = {
        "dpi": "200",
        "return_markdown": "true",
        "detect_orientation": "true",
        "recognizer": recognizer,
    }
    if page is not None:
        data["page"] = str(page)

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(settings.ocr_timeout_seconds, connect=5.0)
    ) as client:
        resp = await client.post(
            url,
            files={"file": (filename, raw_bytes, content_type)},
            data=data,
        )
    if resp.status_code != 200:
        raise RuntimeError(f"OCR HTTP {resp.status_code}: {resp.text[:200]}")
    body = resp.json()
    return (body.get("markdown") or body.get("text") or "").strip()


async def extract_exam_text(
    filename: str,
    raw_bytes: bytes,
    subject_code: str = "TOAN",
    ocr_mode: str = "auto",
    settings: Settings | None = None,
) -> ExtractionResult:
    """Extract readable text/markdown from .docx, .pdf, or image files."""
    settings = settings or get_settings()
    ext = Path(filename or "").suffix.lower()
    recognizer = "paddle" if subject_code.strip().upper() == "ANH" else "vietocr"

    if ext == ".docx":
        return _extract_docx(raw_bytes)

    if ext in IMAGE_EXTENSIONS:
        mime = "image/png" if ext == ".png" else "image/jpeg"
        ocr_text = await _call_ocr(
            filename, raw_bytes, mime, page=None, recognizer=recognizer, settings=settings
        )
        return ExtractionResult(
            text=ocr_text,
            extraction_method=recognizer,
            page_count=1,
            ocr_pages=[1],
        )

    if ext != ".pdf":
        raise ValueError(
            "Định dạng tệp chưa được hỗ trợ. Vui lòng chọn tệp .docx, .pdf hoặc ảnh (.png, .jpg)."
        )

    reader = PdfReader(io.BytesIO(raw_bytes))
    total_pages = len(reader.pages)
    pages_to_read = min(total_pages, MAX_PDF_PAGES)
    warnings: list[str] = []
    if total_pages > MAX_PDF_PAGES:
        warnings.append(
            f"Tệp PDF có {total_pages} trang; hệ thống chỉ xử lý tối đa {MAX_PDF_PAGES} trang đầu."
        )

    page_texts: list[str] = []
    ocr_pages: list[int] = []
    native_pages = 0

    for idx in range(pages_to_read):
        page_num = idx + 1
        native = (reader.pages[idx].extract_text() or "").strip()
        need_ocr = (
            ocr_mode == "force_ocr"
            or (ocr_mode == "auto" and len(native) < SCAN_CHAR_THRESHOLD)
        )
        if need_ocr and ocr_mode != "text_only":
            try:
                ocr_text = await _call_ocr(
                    filename,
                    raw_bytes,
                    "application/pdf",
                    page=page_num,
                    recognizer=recognizer,
                    settings=settings,
                )
                if ocr_text:
                    page_texts.append(f"--- Trang {page_num} ---\n{ocr_text}")
                    ocr_pages.append(page_num)
                    continue
            except Exception as exc:
                logger.warning("OCR failed for %s page %d: %s", filename, page_num, exc)
                warnings.append(f"Trang {page_num}: không gọi được dịch vụ OCR ({exc}).")
        if native:
            native_pages += 1
            page_texts.append(f"--- Trang {page_num} ---\n{native}")

    if ocr_pages and native_pages > 0:
        method = "hybrid_pdf_ocr"
    elif ocr_pages:
        method = recognizer
    else:
        method = "pdf_text"

    return ExtractionResult(
        text="\n\n".join(page_texts),
        extraction_method=method,
        page_count=pages_to_read,
        ocr_pages=ocr_pages,
        warnings=warnings,
    )
