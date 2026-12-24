"""Extracts text from .docx, .pdf (text, VL-OCR, or scanned), and image exam files.

Supports three OCR backends:
- `vl_ocr`: Local Qwen-VL (`qwen3-vl:8b-instruct-q4_K_M` on port 11435) — preserves
  **bold**, <u>underline</u>, [I]..[IV] markers, numbered blanks (24) ______, and
  visually highlighted answer keys.
- `force_ocr` / `auto` fallback: Tailscale Linux PaddleOCR + VietOCR (`:8005`).
- `text_only`: Direct PDF text extraction via pypdf / PyMuPDF.
"""

from __future__ import annotations

import base64
import io
import logging
import math
import os
import re
from collections import Counter
from collections.abc import Awaitable, Callable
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

VL_OCR_PROMPT = """Hãy chuyển trang đề thi trong ảnh sang văn bản Markdown chính xác 100%, giữ nguyên cấu trúc đề thi:
1. GIỮ NGUYÊN định dạng nhấn mạnh quan trọng: dùng **in đậm** cho chữ đậm, *in nghiêng* cho chữ nghiêng, và <u>gạch chân</u> cho từ/câu được gạch chân (rất quan trọng với câu hỏi "underlined sentence" / "word in paragraph").
2. GIỮ NGUYÊN các dấu mốc như [I], [II], [III], [IV] và các chỗ trống có số như (24) ______.
3. GIỮ NGUYÊN chỉ dẫn đề bài (ví dụ: "Read the following passage...", "Mark the letter A, B, C or D..."), toàn bộ đoạn văn/bài đọc và các câu hỏi Question N / Câu N kèm phương án A, B, C, D.
4. Nếu phương án đúng được đánh dấu trực quan trong ảnh (bôi vàng, tô đỏ, khoanh tròn, gạch chân riêng chữ cái đáp án A/B/C/D hoặc có bảng ĐÁP ÁN), hãy ghi chú rõ `[ĐÁP ÁN: X]` ngay cuối câu đó. Nếu KHÔNG có dấu hiệu đáp án, tuyệt đối KHÔNG tự đoán.
5. BỎ QUA HOÀN TOÀN các yếu tố nhiễu: logo ở góc trang, chữ watermark chéo/mờ ở nền trang, tên miền website chèn ở đầu/cuối trang (ví dụ `thuvienhoclieu.com`, `toanmath.com`, `vietjack.com`...), dòng quảng cáo/tải tài liệu và số trang (`Trang 1/6`).
6. Công thức Toán/Lý/Hóa viết bằng LaTeX `$...$`. Chỉ xuất nội dung đề thi, không thêm lời mở đầu hay giải thích."""


_NOISE_LINE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"(?:thuvienhoclieu|toanmath|vietjack|loigiaihay|tailieumoi|tuyensinh247|hoc247|moon\.vn|izone)\b", re.IGNORECASE),
    re.compile(r"^\s*(?:https?://|www\.|fb\.com/|facebook\.com/|zalo\.me/)\S*\s*$", re.IGNORECASE),
    re.compile(r"^\s*(?:website|nguồn|sưu tầm|tải\s+(?:nhiều\s+)?tài\s+liệu(?:\s+miễn\s+phí)?(?:\s+tại)?)\s*[:\-].*$", re.IGNORECASE),
    re.compile(r"^\s*(?:trang|page)\s+\d+(?:\s*/\s*\d+|\s+of\s+\d+)?\s*$", re.IGNORECASE),
    re.compile(r"^\s*(?:mã\s+đề\s+\d+\s*[-–]\s*trang\s+\d+(?:\s*/\s*\d+)?)\s*$", re.IGNORECASE),
    re.compile(r"^\s*[-—–\s]*HẾT[-—–\s]*$", re.IGNORECASE),
    re.compile(r"^\s*[-•]?\s*(?:học sinh không được sử dụng tài liệu|giám thị không giải thích gì thêm)\s*\.?\s*$", re.IGNORECASE),
)


def _norm_edge_line(line: str) -> str:
    """Normalize an edge line for cross-page repetition detection."""
    s = re.sub(r"\d+", "#", line.strip().lower())
    return re.sub(r"\s+", " ", s)


def _compile_extra_patterns(raw: str) -> list[re.Pattern[str]]:
    patterns: list[re.Pattern[str]] = []
    for part in raw.split(","):
        p = part.strip()
        if p:
            try:
                patterns.append(re.compile(p, re.IGNORECASE))
            except re.error:
                patterns.append(re.compile(re.escape(p), re.IGNORECASE))
    return patterns


def clean_exam_pages(pages: list[str], extra_patterns_raw: str = "") -> tuple[list[str], int]:
    """Remove watermarks, external website headers/footers, and repeated page chrome."""
    if not pages:
        return [], 0

    extra_raw = extra_patterns_raw or os.getenv("EXAM_WATERMARK_PATTERNS", "")
    extra_regexes = _compile_extra_patterns(extra_raw)

    # Layer 1: cross-page repeated header/footer detection (top 3 & bottom 3 lines per page)
    repeated_edges: set[str] = set()
    if len(pages) >= 2:
        edge_counts: Counter[str] = Counter()
        for page_text in pages:
            lines = [
                ln.strip()
                for ln in page_text.splitlines()
                if ln.strip() and not re.match(r"^---\s*Trang\s+\d+\s*---$", ln.strip())
            ]
            if not lines:
                continue
            sample_lines = set(_norm_edge_line(ln) for ln in (lines[:3] + lines[-3:]))
            for norm in sample_lines:
                if len(norm) >= 4:
                    edge_counts[norm] += 1
        threshold = max(2, math.ceil(len(pages) * 0.5))
        repeated_edges = {
            norm
            for norm, cnt in edge_counts.items()
            if cnt >= threshold
            # Never strip actual questions or answers even if short
            and not re.match(r"^(?:câu|question|[a-d][\.\)])\s", norm)
        }

    cleaned_pages: list[str] = []
    removed_count = 0

    for page_text in pages:
        kept_lines: list[str] = []
        for raw_ln in page_text.splitlines():
            stripped = raw_ln.strip()
            if not stripped:
                kept_lines.append(raw_ln)
                continue
            if re.match(r"^---\s*Trang\s+\d+\s*---$", stripped):
                kept_lines.append(raw_ln)
                continue

            is_noise = False
            if _norm_edge_line(stripped) in repeated_edges:
                is_noise = True
            elif any(rx.search(stripped) for rx in _NOISE_LINE_PATTERNS):
                is_noise = True
            elif any(rx.search(stripped) for rx in extra_regexes):
                is_noise = True

            if is_noise:
                removed_count += 1
                continue
            kept_lines.append(raw_ln)

        cleaned_pages.append("\n".join(kept_lines).strip())

    return cleaned_pages, removed_count


@dataclass
class ExtractionResult:
    text: str
    extraction_method: str
    page_count: int
    ocr_pages: list[int] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    cleaned_noise_count: int = 0


def _is_red_color(run: Any) -> bool:
    try:
        rgb = run.font.color.rgb
        if rgb is None:
            return False
        r, g, b = rgb[0], rgb[1], rgb[2]
        return r >= 160 and g <= 90 and b <= 90
    except Exception:
        return False


def _extract_docx(raw_bytes: bytes) -> ExtractionResult:
    doc = Document(io.BytesIO(raw_bytes))
    parts: list[str] = []
    for p in doc.paragraphs:
        runs_text: list[str] = []
        marked_answer: str | None = None
        for run in p.runs:
            txt = run.text
            if not txt:
                continue
            # Detect red or underlined option label like "A." or "B." (common in thuvienhoclieu.com docx)
            m_opt = re.match(r"^\s*([A-D])\s*[\.\)]", txt)
            if m_opt and (_is_red_color(run) or run.underline):
                marked_answer = m_opt.group(1).upper()
            if run.underline and txt.strip():
                txt = f"<u>{txt}</u>"
            if run.italic and txt.strip():
                txt = f"*{txt}*"
            if run.bold and txt.strip():
                txt = f"**{txt}**"
            runs_text.append(txt)
        t = "".join(runs_text).strip() or p.text.strip()
        if t:
            if marked_answer and f"[ĐÁP ÁN: {marked_answer}]" not in t:
                t = f"{t} [ĐÁP ÁN: {marked_answer}]"
            parts.append(t)
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))
    cleaned_pages, removed = clean_exam_pages(["\n".join(parts)])
    return ExtractionResult(
        text=cleaned_pages[0] if cleaned_pages else "",
        extraction_method="docx",
        page_count=1,
        cleaned_noise_count=removed,
    )


def _render_pdf_page_png(raw_bytes: bytes, page_index: int, dpi: int = 150) -> bytes:
    """Render a 0-based PDF page to PNG bytes using PyMuPDF (fitz)."""
    import fitz  # type: ignore[import-not-found]

    doc = fitz.open(stream=raw_bytes, filetype="pdf")
    try:
        page = doc.load_page(page_index)
        zoom = dpi / 72.0
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        return pix.tobytes("png")
    finally:
        doc.close()


async def _call_vl_ocr_image(
    image_bytes: bytes,
    mime_type: str,
    settings: Settings,
) -> str:
    """Call local Qwen-VL OpenAI-compatible /chat/completions with a base64 page image."""
    if not settings.vl_ocr_base_url:
        raise RuntimeError("VL_OCR_BASE_URL chưa được cấu hình.")

    b64 = base64.b64encode(image_bytes).decode("ascii")
    url = f"{settings.vl_ocr_base_url.rstrip('/')}/chat/completions"
    payload = {
        "model": settings.vl_ocr_model,
        "temperature": 0.0,
        "max_tokens": 4096,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": VL_OCR_PROMPT},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                    },
                ],
            }
        ],
    }

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(settings.vl_ocr_timeout_seconds, connect=10.0)
    ) as client:
        resp = await client.post(url, json=payload)

    if resp.status_code != 200:
        raise RuntimeError(f"VL OCR HTTP {resp.status_code}: {resp.text[:200]}")

    data = resp.json()
    text = (
        data.get("choices", [{}])[0]
        .get("message", {})
        .get("content", "")
    )
    # Strip any <think>...</think> blocks if emitted
    text = re.sub(r"<think>.*?</think>", "", str(text), flags=re.DOTALL).strip()
    return text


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
    on_progress: Callable[[int, int, str], Awaitable[None]] | None = None,
) -> ExtractionResult:
    """Extract readable text/markdown from .docx, .pdf, or image files."""
    settings = settings or get_settings()
    ext = Path(filename or "").suffix.lower()
    recognizer = "paddle" if subject_code.strip().upper() == "ANH" else "vietocr"

    if ext == ".docx":
        if on_progress:
            await on_progress(1, 1, "Đang đọc tệp Word (.docx)…")
        return _extract_docx(raw_bytes)

    if ext in IMAGE_EXTENSIONS:
        mime = "image/png" if ext == ".png" else "image/jpeg"
        if on_progress:
            await on_progress(1, 1, "Đang nhận dạng ảnh đề thi…")
        if ocr_mode == "vl_ocr" and settings.vl_ocr_base_url:
            try:
                vl_text = await _call_vl_ocr_image(raw_bytes, mime, settings)
                if vl_text:
                    cleaned_pages, removed = clean_exam_pages([vl_text])
                    return ExtractionResult(
                        text=cleaned_pages[0] if cleaned_pages else vl_text,
                        extraction_method="vl_ocr",
                        page_count=1,
                        ocr_pages=[1],
                        cleaned_noise_count=removed,
                    )
            except Exception as exc:
                logger.warning("VL OCR failed for image %s: %s", filename, exc)
        ocr_text = await _call_ocr(
            filename, raw_bytes, mime, page=None, recognizer=recognizer, settings=settings
        )
        cleaned_pages, removed = clean_exam_pages([ocr_text])
        return ExtractionResult(
            text=cleaned_pages[0] if cleaned_pages else ocr_text,
            extraction_method=recognizer,
            page_count=1,
            ocr_pages=[1],
            cleaned_noise_count=removed,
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
    vl_pages: list[int] = []
    native_pages = 0

    for idx in range(pages_to_read):
        page_num = idx + 1
        if on_progress:
            mode_hint = "Qwen-VL 8B" if ocr_mode == "vl_ocr" else "OCR / trích xuất"
            await on_progress(
                page_num,
                pages_to_read,
                f"Đang xử lý trang {page_num}/{pages_to_read} ({mode_hint})…",
            )
        native = (reader.pages[idx].extract_text() or "").strip()

        if ocr_mode == "vl_ocr" and settings.vl_ocr_base_url:
            try:
                png_bytes = _render_pdf_page_png(raw_bytes, idx, dpi=150)
                vl_text = await _call_vl_ocr_image(png_bytes, "image/png", settings)
                if vl_text:
                    page_texts.append(f"--- Trang {page_num} ---\n{vl_text}")
                    vl_pages.append(page_num)
                    ocr_pages.append(page_num)
                    continue
            except Exception as exc:
                logger.warning("VL OCR failed for %s page %d: %s", filename, page_num, exc)
                warnings.append(f"Trang {page_num}: VL OCR lỗi ({exc}), đã chuyển sang dự phòng.")

        need_ocr = (
            ocr_mode == "force_ocr"
            or (ocr_mode == "auto" and len(native) < SCAN_CHAR_THRESHOLD)
        )
        if need_ocr and ocr_mode != "text_only":
            # In auto mode on scanned pages, try VL OCR first if available, else Paddle/VietOCR
            if ocr_mode == "auto" and settings.vl_ocr_base_url:
                try:
                    png_bytes = _render_pdf_page_png(raw_bytes, idx, dpi=150)
                    vl_text = await _call_vl_ocr_image(png_bytes, "image/png", settings)
                    if vl_text:
                        page_texts.append(f"--- Trang {page_num} ---\n{vl_text}")
                        vl_pages.append(page_num)
                        ocr_pages.append(page_num)
                        continue
                except Exception as exc:
                    logger.warning("Auto VL OCR fallback failed page %d: %s", page_num, exc)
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

    if vl_pages and native_pages == 0 and len(vl_pages) == len(ocr_pages):
        method = "vl_ocr"
    elif vl_pages:
        method = "hybrid_pdf_vl_ocr"
    elif ocr_pages and native_pages > 0:
        method = "hybrid_pdf_ocr"
    elif ocr_pages:
        method = recognizer
    else:
        method = "pdf_text"

    cleaned_pages, removed_noise = clean_exam_pages(page_texts)

    return ExtractionResult(
        text="\n\n".join(p for p in cleaned_pages if p.strip()),
        extraction_method=method,
        page_count=pages_to_read,
        ocr_pages=ocr_pages,
        warnings=warnings,
        cleaned_noise_count=removed_noise,
    )
