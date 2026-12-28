"""Media extraction, filtering, and storage helpers for exam imports.

Handles:
- Persistent media storage under `/data/exam_media` (or local `./exam_media`).
- Extracting non-MathType images and layout/data tables from `.docx` XML.
- Extracting embedded images, vector figures (drawings), and tables from PDFs via PyMuPDF.
- Calling personal OCR service (`/v1/models/layout`) for figure crops on scanned pages.
"""

from __future__ import annotations

import hashlib
import io
import logging
import os
import re
import uuid
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from .config import Settings

logger = logging.getLogger(__name__)

MIN_IMAGE_PX = 40
MIN_IMAGE_PT = 35.0
MIN_VECTOR_W_PT = 70.0
MIN_VECTOR_H_PT = 50.0
MAX_BG_RATIO = 0.85

_ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}

# XML namespaces used inside WordprocessingML (.docx)
_NS_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_NS_V = "urn:schemas-microsoft-com:vml"


@dataclass
class MediaAsset:
    """An extracted or uploaded image asset linked to an exam import session."""

    id: str
    filename: str
    url: str
    page: int = 1
    bbox: tuple[float, float, float, float] | None = None
    width: int = 0
    height: int = 0


def get_exam_media_dir() -> Path:
    """Return persistent directory for extracted exam images."""
    configured = os.getenv("EXAM_MEDIA_DIR", "").strip()
    if configured:
        root = Path(configured)
    elif Path("/data").is_dir() and os.access("/data", os.W_OK):
        root = Path("/data/exam_media")
    else:
        root = Path(__file__).resolve().parent.parent / "exam_media"
    root.mkdir(parents=True, exist_ok=True)
    return root


def new_import_id() -> str:
    """Generate a URL-safe identifier for one exam import batch."""
    return uuid.uuid4().hex[:12]


def save_media_bytes(import_id: str, filename: str, raw_bytes: bytes) -> str:
    """Persist image bytes under `{media_dir}/{import_id}/{filename}` and return its API URL."""
    safe_import = re.sub(r"[^a-zA-Z0-9_-]", "", import_id) or "default"
    safe_name = Path(filename).name
    target_dir = get_exam_media_dir() / safe_import
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / safe_name).write_bytes(raw_bytes)
    return f"/api/v1/ai/exams/media/{safe_import}/{safe_name}"


def format_gfm_table(rows: list[list[str]]) -> str:
    """Format a 2D cell grid as a clean GFM Markdown table."""
    if not rows:
        return ""
    col_count = max(len(r) for r in rows)
    if col_count == 0:
        return ""

    norm_rows: list[list[str]] = []
    for r in rows:
        padded = [re.sub(r"\s+", " ", (c or "").strip()).replace("|", "\\|") for c in r]
        while len(padded) < col_count:
            padded.append("")
        norm_rows.append(padded)

    header = "| " + " | ".join(norm_rows[0]) + " |"
    sep = "| " + " | ".join(["---"] * col_count) + " |"
    body = ["| " + " | ".join(r) + " |" for r in norm_rows[1:]]
    return "\n".join([header, sep, *body])


def is_valid_illustration(
    width_px: int,
    height_px: int,
    rect: tuple[float, float, float, float] | None = None,
    page_size: tuple[float, float] | None = None,
) -> bool:
    """Filter out tiny icons/lines and full-page watermark/background images."""
    if width_px < MIN_IMAGE_PX or height_px < MIN_IMAGE_PX:
        return False
    if rect is not None:
        rw = abs(rect[2] - rect[0])
        rh = abs(rect[3] - rect[1])
        if rw < MIN_IMAGE_PT or rh < MIN_IMAGE_PT:
            return False
        if page_size is not None and page_size[0] > 0 and page_size[1] > 0:
            if (rw / page_size[0]) > MAX_BG_RATIO and (rh / page_size[1]) > MAX_BG_RATIO:
                return False
    return True


def _collect_non_ole_rids(element: ET.Element) -> list[str]:
    """Return image relationship IDs inside `element`, skipping Equation/MathType OLE objects."""
    rids: list[str] = []

    def _is_equation_object(obj_node: ET.Element) -> bool:
        for sub in obj_node:
            if sub.tag.split("}")[-1] == "OLEObject":
                prog_id = (sub.attrib.get("ProgID") or "").lower()
                if "equation" in prog_id or "mathtype" in prog_id:
                    return True
        return False

    def walk(node: ET.Element) -> None:
        local = node.tag.split("}")[-1]
        if local == "object" and _is_equation_object(node):
            return
        if local == "blip":
            rid = node.attrib.get(f"{{{_NS_R}}}embed") or node.attrib.get(f"{{{_NS_R}}}link")
            if rid:
                rids.append(rid)
        elif local == "imagedata":
            rid = node.attrib.get(f"{{{_NS_R}}}id")
            if rid:
                rids.append(rid)
        for child in node:
            walk(child)

    walk(element)
    return rids


def extract_docx_element_rids(element: Any) -> list[str]:
    """Extract ordered image rIds from a python-docx paragraph or cell XML element."""
    try:
        xml_bytes = ET.tostring(element, encoding="utf-8")
        root = ET.fromstring(xml_bytes)
    except Exception:
        return []
    return _collect_non_ole_rids(root)


def get_image_dimensions(raw_bytes: bytes) -> tuple[int, int]:
    """Read pixel dimensions of PNG/JPEG/BMP/WebP using PyMuPDF."""
    try:
        import fitz  # type: ignore[import-not-found]

        doc = fitz.open(stream=raw_bytes, filetype="png")
        try:
            page = doc[0]
            return int(page.rect.width), int(page.rect.height)
        finally:
            doc.close()
    except Exception:
        return (100, 100)


def save_docx_image_part(
    part: Any,
    import_id: str,
    counter: int,
    saved_by_partname: dict[str, MediaAsset],
) -> MediaAsset | None:
    """Save a valid non-WMF docx image part once and return its MediaAsset."""
    if part is None:
        return None
    partname = str(getattr(part, "partname", "") or "")
    if partname in saved_by_partname:
        return saved_by_partname[partname]

    ext = Path(partname).suffix.lower()
    if ext not in _ALLOWED_IMAGE_EXTS:
        return None

    blob = getattr(part, "blob", None)
    if not isinstance(blob, (bytes, bytearray)) or not blob:
        return None

    raw = bytes(blob)
    w, h = get_image_dimensions(raw)
    if not is_valid_illustration(w, h):
        return None

    asset_id = f"img_{counter:02d}"
    filename = f"{asset_id}{ext}"
    url = save_media_bytes(import_id, filename, raw)
    asset = MediaAsset(id=asset_id, filename=filename, url=url, page=1, width=w, height=h)
    saved_by_partname[partname] = asset
    return asset


def _rect_intersects(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> bool:
    return not (a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3])


def _cluster_vector_drawings(
    page: Any,
    exclude_rects: list[tuple[float, float, float, float]],
) -> list[tuple[float, float, float, float]]:
    """Cluster non-table vector drawings on a PDF page into figure bounding boxes."""
    pw, ph = float(page.rect.width), float(page.rect.height)
    raw_boxes: list[tuple[float, float, float, float]] = []
    for d in page.get_drawings():
        r = d.get("rect")
        if r is None:
            continue
        box = (float(r.x0), float(r.y0), float(r.x1), float(r.y1))
        bw, bh = box[2] - box[0], box[3] - box[1]
        # Skip page borders/frames, header/footer rules, and tiny glyph strokes
        if bw > pw * 0.85 and bh > ph * 0.85:
            continue
        if box[1] < ph * 0.06 or box[3] > ph * 0.94:
            if bh < 12.0:
                continue
        if bw < 2.0 and bh < 2.0:
            continue
        if any(_rect_intersects(box, ex) for ex in exclude_rects):
            continue
        raw_boxes.append(box)

    if not raw_boxes:
        return []

    # Connected-components merge with a 12pt margin
    pad = 12.0
    clusters: list[list[float]] = []
    for box in raw_boxes:
        expanded = (box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad)
        merged_indices = [
            idx
            for idx, cl in enumerate(clusters)
            if _rect_intersects(expanded, (cl[0], cl[1], cl[2], cl[3]))
        ]
        if not merged_indices:
            clusters.append([box[0], box[1], box[2], box[3]])
        else:
            nx0, ny0, nx1, ny1 = box
            for idx in merged_indices:
                cl = clusters[idx]
                nx0 = min(nx0, cl[0])
                ny0 = min(ny0, cl[1])
                nx1 = max(nx1, cl[2])
                ny1 = max(ny1, cl[3])
            for idx in reversed(merged_indices):
                clusters.pop(idx)
            clusters.append([nx0, ny0, nx1, ny1])

    figures: list[tuple[float, float, float, float]] = []
    for cl in clusters:
        fw, fh = cl[2] - cl[0], cl[3] - cl[1]
        if fw >= MIN_VECTOR_W_PT and fh >= MIN_VECTOR_H_PT:
            if not ((fw / pw) > MAX_BG_RATIO and (fh / ph) > MAX_BG_RATIO):
                figures.append((max(0.0, cl[0] - 4), max(0.0, cl[1] - 4), min(pw, cl[2] + 4), min(ph, cl[3] + 4)))
    figures.sort(key=lambda b: (b[1], b[0]))
    return figures


def _render_crop_png(page: Any, bbox: tuple[float, float, float, float], dpi: int = 200) -> bytes:
    import fitz  # type: ignore[import-not-found]

    clip = fitz.Rect(*bbox)
    zoom = dpi / 72.0
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=clip, alpha=False)
    return pix.tobytes("png")


def extract_pdf_page_images_and_tables(
    page: Any,
    page_num: int,
    import_id: str,
    seen_xrefs_edge: set[int] | None = None,
    seen_hashes: set[str] | None = None,
) -> tuple[list[MediaAsset], list[tuple[tuple[float, float, float, float], str]]]:
    """Extract valid embedded/vector figures and GFM tables from a PyMuPDF page."""
    pw, ph = float(page.rect.width), float(page.rect.height)
    assets: list[MediaAsset] = []
    table_items: list[tuple[tuple[float, float, float, float], str]] = []
    exclude_rects: list[tuple[float, float, float, float]] = []

    # 1. Tables via PyMuPDF find_tables()
    try:
        finder = page.find_tables()
        for tbl in getattr(finder, "tables", []) or []:
            bbox = tuple(float(v) for v in tbl.bbox)
            exclude_rects.append(bbox)  # type: ignore[arg-type]
            rows = tbl.extract() or []
            if rows:
                md = format_gfm_table(rows)
                if md:
                    table_items.append((bbox, md))  # type: ignore[arg-type]
    except Exception as exc:
        logger.debug("find_tables failed on page %d: %s", page_num, exc)

    # 2. Embedded raster images (preserving exact display rects)
    fig_idx = 0
    doc = page.parent
    img_rects_for_exclude: list[tuple[float, float, float, float]] = []
    for info in page.get_images(full=True):
        xref = int(info[0])
        if seen_xrefs_edge and xref in seen_xrefs_edge:
            continue
        rects = page.get_image_rects(xref)
        if not rects:
            continue
        try:
            extracted = doc.extract_image(xref)
        except Exception:
            continue
        raw = extracted.get("image")
        ext = f".{str(extracted.get('ext') or 'png').lower()}"
        if ext not in _ALLOWED_IMAGE_EXTS:
            ext = ".png"
        w_px = int(extracted.get("width") or 0)
        h_px = int(extracted.get("height") or 0)
        if not isinstance(raw, (bytes, bytearray)):
            continue
        if seen_hashes and hashlib.sha1(bytes(raw)).hexdigest() in seen_hashes:
            continue

        for r in rects:
            bbox = (float(r.x0), float(r.y0), float(r.x1), float(r.y1))
            if not is_valid_illustration(w_px, h_px, rect=bbox, page_size=(pw, ph)):
                continue
            img_rects_for_exclude.append(bbox)
            fig_idx += 1
            asset_id = f"p{page_num}_img{fig_idx}"
            filename = f"{asset_id}{ext}"
            url = save_media_bytes(import_id, filename, bytes(raw))
            assets.append(
                MediaAsset(
                    id=asset_id,
                    filename=filename,
                    url=url,
                    page=page_num,
                    bbox=bbox,
                    width=w_px,
                    height=h_px,
                )
            )

    # 3. Vector-drawn figures (only when not overlapping tables or raster images)
    vec_boxes = _cluster_vector_drawings(page, exclude_rects + img_rects_for_exclude)
    for vbox in vec_boxes:
        png = _render_crop_png(page, vbox, dpi=200)
        w_px, h_px = get_image_dimensions(png)
        if not is_valid_illustration(w_px, h_px, rect=vbox, page_size=(pw, ph)):
            continue
        fig_idx += 1
        asset_id = f"p{page_num}_vec{fig_idx}"
        filename = f"{asset_id}.png"
        url = save_media_bytes(import_id, filename, png)
        assets.append(
            MediaAsset(
                id=asset_id,
                filename=filename,
                url=url,
                page=page_num,
                bbox=vbox,
                width=w_px,
                height=h_px,
            )
        )

    assets.sort(key=lambda a: (a.bbox[1], a.bbox[0]) if a.bbox else (0.0, 0.0))
    return assets, table_items


async def extract_scanned_layout_figures(
    page_png: bytes,
    page_num: int,
    import_id: str,
    settings: Settings,
) -> list[MediaAsset]:
    """Call OCR service `/v1/models/layout` to detect & crop figure regions on scanned pages."""
    if not settings.ocr_service_url:
        return []
    url = f"{settings.ocr_service_url.rstrip('/')}/v1/models/layout"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=5.0)) as client:
            resp = await client.post(
                url,
                files={"file": (f"page_{page_num}.png", page_png, "image/png")},
            )
        if resp.status_code != 200:
            return []
        body = resp.json()
    except Exception as exc:
        logger.debug("Layout model call failed on page %d: %s", page_num, exc)
        return []

    boxes = body.get("boxes") or body.get("detections") or body.get("results") or []
    if not isinstance(boxes, list) or not boxes:
        return []

    import fitz  # type: ignore[import-not-found]

    doc = fitz.open(stream=page_png, filetype="png")
    try:
        page = doc[0]
        pw, ph = float(page.rect.width), float(page.rect.height)
        assets: list[MediaAsset] = []
        fig_idx = 0
        for item in boxes:
            if not isinstance(item, dict):
                continue
            label = str(item.get("label") or item.get("kind") or "").lower()
            if label not in {"figure", "image", "chart", "picture", "diagram"}:
                continue
            raw_box = item.get("bbox") or item.get("box") or item.get("coordinate")
            if not isinstance(raw_box, (list, tuple)) or len(raw_box) != 4:
                continue
            x0, y0, x1, y1 = [float(v) for v in raw_box]
            bw, bh = x1 - x0, y1 - y0
            if bw < MIN_IMAGE_PX or bh < MIN_IMAGE_PX:
                continue
            if (bw / pw) > MAX_BG_RATIO and (bh / ph) > MAX_BG_RATIO:
                continue
            clip = fitz.Rect(max(0.0, x0 - 6), max(0.0, y0 - 6), min(pw, x1 + 6), min(ph, y1 + 6))
            crop_bytes = page.get_pixmap(clip=clip, alpha=False).tobytes("png")
            fig_idx += 1
            asset_id = f"p{page_num}_fig{fig_idx}"
            filename = f"{asset_id}.png"
            saved_url = save_media_bytes(import_id, filename, crop_bytes)
            assets.append(
                MediaAsset(
                    id=asset_id,
                    filename=filename,
                    url=saved_url,
                    page=page_num,
                    bbox=(clip.x0, clip.y0, clip.x1, clip.y1),
                    width=int(clip.width),
                    height=int(clip.height),
                )
            )
        assets.sort(key=lambda a: (a.bbox[1], a.bbox[0]) if a.bbox else (0.0, 0.0))
        return assets
    finally:
        doc.close()


def merge_vl_placeholders_with_assets(vl_text: str, assets: list[MediaAsset]) -> str:
    """Replace `[[HÌNH]]` markers from Qwen-VL with extracted `[[IMG:id]]` tokens in order."""
    if not assets:
        return re.sub(r"\[\[\s*HÌNH\s*\]\]", "", vl_text, flags=re.IGNORECASE).strip()

    idx = 0

    def _repl(_match: re.Match[str]) -> str:
        nonlocal idx
        if idx < len(assets):
            token = f"[[IMG:{assets[idx].id}]]"
            idx += 1
            return token
        return ""

    merged = re.sub(r"\[\[\s*HÌNH\s*\]\]", _repl, vl_text, flags=re.IGNORECASE)
    if idx < len(assets):
        trailing = "\n".join(f"[[IMG:{a.id}]]" for a in assets[idx:])
        merged = f"{merged}\n{trailing}".strip()
    return merged
