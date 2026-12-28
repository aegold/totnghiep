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
import hashlib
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
from .exam_media import (
    MediaAsset,
    extract_docx_element_rids,
    extract_pdf_page_images_and_tables,
    extract_scanned_layout_figures,
    format_gfm_table,
    merge_vl_placeholders_with_assets,
    new_import_id,
    save_docx_image_part,
)
from .mathtype_decoder import decode_mathtype_ole_to_latex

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
6. Công thức Toán/Lý/Hóa viết bằng LaTeX `$...$`. Bảng số liệu viết bằng Markdown table (`| ... |`).
7. Nếu trong trang có hình vẽ minh họa, đồ thị hàm số, hình học không gian, hoặc bảng biến thiên có mũi tên, hãy đặt đúng thẻ `[[HÌNH]]` trên một dòng riêng ngay tại vị trí xuất hiện của hình/bảng đó. Chỉ xuất nội dung đề thi, không thêm lời mở đầu hay giải thích."""


_NOISE_LINE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"(?:thuvienhoclieu|toanmath|vietjack|loigiaihay|tailieumoi|tuyensinh247|hoc247|moon\.vn|izone|tailieuonthi)\b", re.IGNORECASE),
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
    import_id: str = ""
    media_assets: dict[str, MediaAsset] = field(default_factory=dict)


def _is_red_color(run: Any) -> bool:
    try:
        rgb = run.font.color.rgb
        if rgb is None:
            return False
        r, g, b = rgb[0], rgb[1], rgb[2]
        return r >= 160 and g <= 90 and b <= 90
    except Exception:
        return False


def _is_answer_key_table(rows: list[list[str]]) -> bool:
    """Detect whether a table is an answer-key grid (Câu / Đáp án / Đúng-Sai)."""
    flat = " ".join(" ".join(c for c in r if c) for r in rows[:3]).lower()
    return bool(
        re.search(r"\b(?:đáp\s*án|answer\s*key)\b", flat)
        or (re.search(r"\bcâu\b", flat) and re.search(r"\b(?:a\)|đúng|sai|\b1\b)", flat))
    )


def _is_exam_header_banner_table(rows: list[list[str]]) -> bool:
    """Detect top-of-exam administrative header table (school name, exam title, code)."""
    flat = " ".join(" ".join(c for c in r if c) for r in rows).lower()
    return bool(
        re.search(r"(?:trường\s+thpt|sở\s+gd|thi\s+thử|đề\s+chính\s+thức|khảo\s+sát\s+chất\s+lượng)", flat)
        and not re.search(r"\b(?:câu|question)\s+\d+", flat)
    )


def _extract_docx(raw_bytes: bytes, import_id: str = "") -> ExtractionResult:
    doc = Document(io.BytesIO(raw_bytes))
    active_import_id = import_id or new_import_id()
    parts: list[str] = []
    media_assets: dict[str, MediaAsset] = {}
    saved_by_partname: dict[str, MediaAsset] = {}
    img_counter = 0

    para_by_el = {p._element: p for p in doc.paragraphs}
    table_by_el = {t._element: t for t in doc.tables}
    related_parts = getattr(doc.part, "related_parts", {}) or {}

    def _save_rids(rids: list[str]) -> list[str]:
        nonlocal img_counter
        tokens: list[str] = []
        for rid in rids:
            part = related_parts.get(rid)
            if part is None:
                continue
            partname = str(getattr(part, "partname", "") or "")
            already = partname in saved_by_partname
            asset = save_docx_image_part(part, active_import_id, img_counter + 1, saved_by_partname)
            if asset is not None:
                if not already:
                    img_counter += 1
                    media_assets[asset.id] = asset
                tokens.append(f"[[IMG:{asset.id}]]")
        return tokens

    def _extract_para_text(p: Any) -> tuple[str, str | None]:
        """Extract paragraph text including MathType OLE formulas as inline `$...$`."""
        ns_o = "urn:schemas-microsoft-com:office:office"
        ns_r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
        merged_runs: list[tuple[bool, bool, bool, str]] = []
        marked_answer: str | None = None

        for run in p.runs:
            txt = run.text or ""
            # Convert plain-text Word subscript/superscript (e.g. Al2O3, Ca2+) to inline LaTeX
            is_sub = False
            is_sup = False
            if txt.strip():
                try:
                    is_sub = bool(run.font.subscript)
                    is_sup = bool(run.font.superscript)
                except Exception:
                    pass
            if is_sub and txt.strip():
                txt = f"$_{{{txt.strip()}}}$"
            elif is_sup and txt.strip():
                txt = f"$^{{{txt.strip()}}}$"

            # Check if this run embeds a MathType OLE object
            ole_tex = ""
            for ole in run._element.iter(f"{{{ns_o}}}OLEObject"):
                prog = (ole.attrib.get("ProgID") or "").lower()
                rid = ole.attrib.get(f"{{{ns_r}}}id")
                if rid and ("equation" in prog or "mathtype" in prog):
                    part = related_parts.get(rid)
                    blob = getattr(part, "blob", None) if part is not None else None
                    if isinstance(blob, (bytes, bytearray)):
                        decoded = decode_mathtype_ole_to_latex(bytes(blob))
                        if decoded:
                            ole_tex += decoded

            combined = f"{txt}{ole_tex}"
            if not combined:
                continue

            m_opt = re.match(r"^\s*([A-D])\s*[\.\)]", txt)
            if m_opt:
                has_hl = False
                try:
                    has_hl = run.font.highlight_color is not None
                except Exception:
                    pass
                if _is_red_color(run) or run.underline or has_hl:
                    marked_answer = m_opt.group(1).upper()

            # Do not wrap pure MathType or sub/sup LaTeX in **bold** / *italic*
            plain_for_style = txt.strip() and not (is_sub or is_sup)
            style = (
                (bool(run.bold) if plain_for_style else False),
                (bool(run.italic) if plain_for_style else False),
                (bool(run.underline) if plain_for_style else False),
            )
            if merged_runs and merged_runs[-1][:3] == style:
                b, it, ul, prev_txt = merged_runs[-1]
                merged_runs[-1] = (b, it, ul, prev_txt + combined)
            else:
                merged_runs.append((*style, combined))

        runs_text: list[str] = []
        for is_bold, is_italic, is_under, txt in merged_runs:
            core = txt.strip()
            if core:
                lead = txt[: len(txt) - len(txt.lstrip())]
                trail = txt[len(txt.rstrip()) :]
                if is_under:
                    core = f"<u>{core}</u>"
                if is_italic:
                    core = f"*{core}*"
                if is_bold:
                    core = f"**{core}**"
                txt = f"{lead}{core}{trail}"
            runs_text.append(txt)
        t = "".join(runs_text).strip() or p.text.strip()
        return t, marked_answer

    for child_idx, child in enumerate(doc.element.body):
        tag = child.tag.split("}")[-1]
        if tag == "p":
            p = para_by_el.get(child)
            if p is None:
                continue
            t, marked_answer = _extract_para_text(p)
            img_tokens = _save_rids(extract_docx_element_rids(child))
            if t:
                if marked_answer and f"[ĐÁP ÁN: {marked_answer}]" not in t:
                    t = f"{t} [ĐÁP ÁN: {marked_answer}]"
                if img_tokens:
                    t = f"{t}\n" + " ".join(img_tokens)
                parts.append(t)
            elif img_tokens:
                parts.append(" ".join(img_tokens))

        elif tag == "tbl":
            tbl = table_by_el.get(child)
            if tbl is None:
                continue
            rows = []
            for row in tbl.rows:
                row_cells: list[str] = []
                for c in row.cells:
                    cell_parts = [_extract_para_text(cp)[0] for cp in c.paragraphs]
                    cell_txt = " ".join(x for x in cell_parts if x).strip()
                    row_cells.append(re.sub(r"\s+", " ", cell_txt))
                rows.append(row_cells)
            img_tokens = _save_rids(extract_docx_element_rids(child))
            non_empty_text = "".join("".join(r) for r in rows).strip()

            if child_idx == 0 and _is_exam_header_banner_table(rows):
                continue

            # Layout table containing only figures (e.g. side-by-side graph + photo)
            if img_tokens and len(non_empty_text) < 20:
                parts.append(" ".join(img_tokens))
                continue

            if _is_answer_key_table(rows):
                for r in rows:
                    if any(r):
                        parts.append(" | ".join(r))
            else:
                gfm = format_gfm_table([r for r in rows if any(r)])
                if gfm:
                    parts.append(gfm)
                if img_tokens:
                    parts.append(" ".join(img_tokens))

    cleaned_pages, removed = clean_exam_pages(["\n".join(parts)])
    return ExtractionResult(
        text=cleaned_pages[0] if cleaned_pages else "",
        extraction_method="docx",
        page_count=1,
        cleaned_noise_count=removed,
        import_id=active_import_id,
        media_assets=media_assets,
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


def _has_broken_math_text_layer(native: str, has_tables: bool = False) -> bool:
    """Detect Word/MathType-exported PDF pages whose text layer has broken math fonts or stacked lines."""
    if not native:
        return False
    # Answer-key summary pages with clean tables are already parsed accurately by find_tables()
    if has_tables and re.search(r"\b(?:BẢNG\s*ĐÁP\s*ÁN|ANSWER\s*KEY)\b", native, flags=re.IGNORECASE):
        return False
    if len(re.findall(r"[\ue000-\uf8ff]", native)) >= 2:
        return True
    lines = [ln.strip() for ln in native.splitlines() if ln.strip()]
    if len(lines) >= 12:
        short_count = sum(1 for ln in lines if len(ln) <= 3)
        if (short_count / len(lines)) >= 0.30:
            return True
    return False


def _extract_pdf_native_page_ordered(
    fitz_page: Any,
    page_assets: list[MediaAsset],
    table_items: list[tuple[tuple[float, float, float, float], str]],
) -> str:
    """Order PyMuPDF text blocks (preserving sub/superscripts), GFM tables, and `[[IMG:id]]` tokens."""
    table_boxes = [bbox for bbox, _ in table_items]

    def _inside_table(bx: tuple[float, float, float, float]) -> bool:
        cx = (bx[0] + bx[2]) / 2.0
        cy = (bx[1] + bx[3]) / 2.0
        return any(tb[0] - 2 <= cx <= tb[2] + 2 and tb[1] - 2 <= cy <= tb[3] + 2 for tb in table_boxes)

    # Collect colored highlight rectangles (e.g. cyan/yellow option boxes in PDF)
    highlight_rects: list[tuple[float, float, float, float]] = []
    try:
        for d in fitz_page.get_drawings():
            fill = d.get("fill")
            r = d.get("rect")
            if fill is None or r is None or len(fill) < 3:
                continue
            r_col, g_col, b_col = float(fill[0]), float(fill[1]), float(fill[2])
            if (r_col > 0.92 and g_col > 0.92 and b_col > 0.92) or (r_col < 0.1 and g_col < 0.1 and b_col < 0.1):
                continue
            rw, rh = float(r.x1 - r.x0), float(r.y1 - r.y0)
            if rw >= 14.0 and 8.0 <= rh <= 45.0:
                highlight_rects.append((float(r.x0), float(r.y0), float(r.x1), float(r.y1)))
    except Exception:
        pass

    ordered: list[tuple[float, float, str]] = []
    page_dict = fitz_page.get_text("dict") or {}
    for block in page_dict.get("blocks") or []:
        if block.get("type") != 0:
            continue
        raw_bx = block.get("bbox") or (0, 0, 0, 0)
        bx = (float(raw_bx[0]), float(raw_bx[1]), float(raw_bx[2]), float(raw_bx[3]))
        if _inside_table(bx):
            continue
        block_lines: list[str] = []
        for ln in block.get("lines") or []:
            spans = ln.get("spans") or []
            if not spans:
                continue
            sizes = [float(s.get("size") or 0) for s in spans if (s.get("text") or "").strip()]
            base_size = max(sizes) if sizes else 10.0
            ln_bbox = ln.get("bbox") or bx
            ln_mid_y = (float(ln_bbox[1]) + float(ln_bbox[3])) / 2.0
            parts: list[str] = []
            line_marked: str | None = None
            for sp in spans:
                stxt = re.sub(r"[\ue000-\uf8ff]", "", str(sp.get("text") or ""))
                if not stxt:
                    continue
                sp_size = float(sp.get("size") or base_size)
                sp_bbox = sp.get("bbox") or ln_bbox
                sp_mid_y = (float(sp_bbox[1]) + float(sp_bbox[3])) / 2.0
                if highlight_rects and line_marked is None:
                    m_opt_sp = re.match(r"^\s*([A-D])\s*[\.\)]", stxt)
                    if m_opt_sp:
                        sx0, sy0, sx1, sy1 = [float(v) for v in sp_bbox]
                        scx, scy = (sx0 + sx1) / 2.0, (sy0 + sy1) / 2.0
                        if any(hr[0] - 2 <= scx <= hr[2] + 2 and hr[1] - 2 <= scy <= hr[3] + 2 for hr in highlight_rects):
                            line_marked = m_opt_sp.group(1).upper()
                stripped = stxt.strip()
                if stripped and len(stripped) <= 12 and base_size > 0 and sp_size <= base_size * 0.78:
                    if sp_mid_y >= ln_mid_y + 0.8:
                        parts.append(f"$_{{{stripped}}}$")
                    elif sp_mid_y <= ln_mid_y - 0.8:
                        parts.append(f"$^{{{stripped}}}$")
                    else:
                        parts.append(stxt)
                else:
                    parts.append(stxt)
            line_str = "".join(parts).strip()
            if line_str:
                if line_marked and f"[ĐÁP ÁN: {line_marked}]" not in line_str:
                    line_str = f"{line_str} [ĐÁP ÁN: {line_marked}]"
                block_lines.append(line_str)
        txt = "\n".join(block_lines).strip()
        if txt:
            ordered.append((bx[1], bx[0], txt))

    for bbox, md in table_items:
        ordered.append((bbox[1], bbox[0], md))

    for asset in page_assets:
        if asset.bbox is not None:
            ordered.append((asset.bbox[1], asset.bbox[0], f"[[IMG:{asset.id}]]"))

    ordered.sort(key=lambda item: (round(item[0], 1), round(item[1], 1)))
    return "\n\n".join(item[2] for item in ordered if item[2])


async def extract_exam_text(
    filename: str,
    raw_bytes: bytes,
    subject_code: str = "TOAN",
    ocr_mode: str = "auto",
    settings: Settings | None = None,
    import_id: str = "",
    on_progress: Callable[[int, int, str], Awaitable[None]] | None = None,
) -> ExtractionResult:
    """Extract readable text/markdown + illustration media from .docx, .pdf, or image files."""
    settings = settings or get_settings()
    active_import_id = import_id or new_import_id()
    ext = Path(filename or "").suffix.lower()
    recognizer = "paddle" if subject_code.strip().upper() == "ANH" else "vietocr"

    if ext == ".docx":
        if on_progress:
            await on_progress(1, 1, "Đang đọc tệp Word (.docx) & tách hình/bảng…")
        return _extract_docx(raw_bytes, import_id=active_import_id)

    if ext in IMAGE_EXTENSIONS:
        mime = "image/png" if ext == ".png" else "image/jpeg"
        if on_progress:
            await on_progress(1, 1, "Đang nhận dạng ảnh đề thi…")
        media_assets: dict[str, MediaAsset] = {}
        layout_assets = await extract_scanned_layout_figures(
            raw_bytes, page_num=1, import_id=active_import_id, settings=settings
        )
        for a in layout_assets:
            media_assets[a.id] = a

        if ocr_mode == "vl_ocr" and settings.vl_ocr_base_url:
            try:
                vl_text = await _call_vl_ocr_image(raw_bytes, mime, settings)
                if vl_text:
                    vl_merged = merge_vl_placeholders_with_assets(vl_text, layout_assets)
                    cleaned_pages, removed = clean_exam_pages([vl_merged])
                    return ExtractionResult(
                        text=cleaned_pages[0] if cleaned_pages else vl_merged,
                        extraction_method="vl_ocr",
                        page_count=1,
                        ocr_pages=[1],
                        cleaned_noise_count=removed,
                        import_id=active_import_id,
                        media_assets=media_assets,
                    )
            except Exception as exc:
                logger.warning("VL OCR failed for image %s: %s", filename, exc)
        ocr_text = await _call_ocr(
            filename, raw_bytes, mime, page=None, recognizer=recognizer, settings=settings
        )
        if layout_assets:
            ocr_text = f"{ocr_text}\n" + "\n".join(f"[[IMG:{a.id}]]" for a in layout_assets)
        cleaned_pages, removed = clean_exam_pages([ocr_text])
        return ExtractionResult(
            text=cleaned_pages[0] if cleaned_pages else ocr_text,
            extraction_method=recognizer,
            page_count=1,
            ocr_pages=[1],
            cleaned_noise_count=removed,
            import_id=active_import_id,
            media_assets=media_assets,
        )

    if ext != ".pdf":
        raise ValueError(
            "Định dạng tệp chưa được hỗ trợ. Vui lòng chọn tệp .docx, .pdf hoặc ảnh (.png, .jpg)."
        )

    import fitz  # type: ignore[import-not-found]

    fitz_doc = fitz.open(stream=raw_bytes, filetype="pdf")
    try:
        total_pages = len(fitz_doc)
        pages_to_read = min(total_pages, MAX_PDF_PAGES)
        warnings: list[str] = []
        if total_pages > MAX_PDF_PAGES:
            warnings.append(
                f"Tệp PDF có {total_pages} trang; hệ thống chỉ xử lý tối đa {MAX_PDF_PAGES} trang đầu."
            )

        # Detect repeated edge images AND repeated watermark images anywhere on the page
        edge_xref_counts: Counter[int] = Counter()
        hash_page_counts: Counter[str] = Counter()
        if pages_to_read >= 2:
            for p_idx in range(pages_to_read):
                fp = fitz_doc[p_idx]
                ph = float(fp.rect.height)
                seen_edge_on_page: set[int] = set()
                seen_hash_on_page: set[str] = set()
                for info in fp.get_images(full=True):
                    xref = int(info[0])
                    rects = fp.get_image_rects(xref)
                    if not rects:
                        continue
                    try:
                        img_raw = fitz_doc.extract_image(xref).get("image")
                        if isinstance(img_raw, (bytes, bytearray)):
                            seen_hash_on_page.add(hashlib.sha1(bytes(img_raw)).hexdigest())
                    except Exception:
                        pass
                    for r in rects:
                        if r.y0 < ph * 0.1 or r.y1 > ph * 0.9:
                            seen_edge_on_page.add(xref)
                for xref in seen_edge_on_page:
                    edge_xref_counts[xref] += 1
                for h in seen_hash_on_page:
                    hash_page_counts[h] += 1
        repeated_edge_xrefs = {xref for xref, cnt in edge_xref_counts.items() if cnt >= 2}
        wm_threshold = max(3, math.ceil(pages_to_read * 0.5)) if pages_to_read >= 3 else 999
        repeated_watermark_hashes = {h for h, cnt in hash_page_counts.items() if cnt >= wm_threshold}

        page_texts: list[str] = []
        ocr_pages: list[int] = []
        vl_pages: list[int] = []
        native_pages = 0
        all_media_assets: dict[str, MediaAsset] = {}

        for idx in range(pages_to_read):
            page_num = idx + 1
            if on_progress:
                mode_hint = "Qwen-VL 8B" if ocr_mode == "vl_ocr" else "OCR / trích xuất"
                await on_progress(
                    page_num,
                    pages_to_read,
                    f"Đang xử lý trang {page_num}/{pages_to_read} ({mode_hint})…",
                )
            fitz_page = fitz_doc[idx]
            native = (fitz_page.get_text("text") or "").strip()

            page_assets, table_items = extract_pdf_page_images_and_tables(
                fitz_page,
                page_num,
                active_import_id,
                seen_xrefs_edge=repeated_edge_xrefs,
                seen_hashes=repeated_watermark_hashes,
            )
            for asset in page_assets:
                all_media_assets[asset.id] = asset

            if ocr_mode == "vl_ocr" and settings.vl_ocr_base_url:
                try:
                    png_bytes = _render_pdf_page_png(raw_bytes, idx, dpi=150)
                    if not page_assets:
                        page_assets = await extract_scanned_layout_figures(
                            png_bytes, page_num=page_num, import_id=active_import_id, settings=settings
                        )
                        for asset in page_assets:
                            all_media_assets[asset.id] = asset
                    vl_text = await _call_vl_ocr_image(png_bytes, "image/png", settings)
                    if vl_text:
                        vl_merged = merge_vl_placeholders_with_assets(vl_text, page_assets)
                        page_texts.append(f"--- Trang {page_num} ---\n{vl_merged}")
                        vl_pages.append(page_num)
                        ocr_pages.append(page_num)
                        continue
                except Exception as exc:
                    logger.warning("VL OCR failed for %s page %d: %s", filename, page_num, exc)
                    warnings.append(f"Trang {page_num}: VL OCR lỗi ({exc}), đã chuyển sang dự phòng.")

            need_ocr = (
                ocr_mode == "force_ocr"
                or (
                    ocr_mode == "auto"
                    and (
                        len(native) < SCAN_CHAR_THRESHOLD
                        or _has_broken_math_text_layer(native, has_tables=bool(table_items))
                    )
                )
            )
            if need_ocr and ocr_mode != "text_only":
                if ocr_mode == "auto" and settings.vl_ocr_base_url:
                    try:
                        png_bytes = _render_pdf_page_png(raw_bytes, idx, dpi=150)
                        if not page_assets:
                            page_assets = await extract_scanned_layout_figures(
                                png_bytes, page_num=page_num, import_id=active_import_id, settings=settings
                            )
                            for asset in page_assets:
                                all_media_assets[asset.id] = asset
                        vl_text = await _call_vl_ocr_image(png_bytes, "image/png", settings)
                        if vl_text:
                            vl_merged = merge_vl_placeholders_with_assets(vl_text, page_assets)
                            page_texts.append(f"--- Trang {page_num} ---\n{vl_merged}")
                            vl_pages.append(page_num)
                            ocr_pages.append(page_num)
                            continue
                    except Exception as exc:
                        logger.warning("Auto VL OCR fallback failed page %d: %s", page_num, exc)
                try:
                    if not page_assets:
                        png_bytes = _render_pdf_page_png(raw_bytes, idx, dpi=150)
                        page_assets = await extract_scanned_layout_figures(
                            png_bytes, page_num=page_num, import_id=active_import_id, settings=settings
                        )
                        for asset in page_assets:
                            all_media_assets[asset.id] = asset
                    ocr_text = await _call_ocr(
                        filename,
                        raw_bytes,
                        "application/pdf",
                        page=page_num,
                        recognizer=recognizer,
                        settings=settings,
                    )
                    if ocr_text:
                        if page_assets:
                            ocr_text = f"{ocr_text}\n" + "\n".join(
                                f"[[IMG:{a.id}]]" for a in page_assets
                            )
                        page_texts.append(f"--- Trang {page_num} ---\n{ocr_text}")
                        ocr_pages.append(page_num)
                        continue
                except Exception as exc:
                    logger.warning("OCR failed for %s page %d: %s", filename, page_num, exc)
                    warnings.append(f"Trang {page_num}: không gọi được dịch vụ OCR ({exc}).")
            if native or page_assets or table_items:
                native_pages += 1
                ordered_page = _extract_pdf_native_page_ordered(fitz_page, page_assets, table_items)
                if ordered_page:
                    page_texts.append(f"--- Trang {page_num} ---\n{ordered_page}")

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
            import_id=active_import_id,
            media_assets=all_media_assets,
        )
    finally:
        fitz_doc.close()
