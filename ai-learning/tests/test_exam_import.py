"""Unit tests for AI exam extraction (.docx / .pdf / OCR) and question compiler."""

from __future__ import annotations

import io
import json

import pytest
from docx import Document

from services.exam_compiler import _extract_json_array, sanitize_question, split_exam_chunks
from services.exam_extractor import extract_exam_text


def _make_docx_bytes(lines: list[str]) -> bytes:
    doc = Document()
    for line in lines:
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_extract_docx_reads_paragraphs() -> None:
    raw = _make_docx_bytes(["Câu 1: Đạo hàm của x^2 là:", "A. 2x", "B. x"])
    res = await extract_exam_text("de_toan.docx", raw, subject_code="TOAN")
    assert res.extraction_method == "docx"
    assert "Câu 1: Đạo hàm của x^2 là:" in res.text
    assert "A. 2x" in res.text


@pytest.mark.asyncio
async def test_extract_image_routes_to_ocr(monkeypatch) -> None:
    called: list[str] = []

    async def fake_ocr(filename, raw_bytes, content_type, page, recognizer, settings):
        called.append(recognizer)
        return "Câu 1: Phương trình x^2 - 4 = 0 có nghiệm?"

    monkeypatch.setattr("services.exam_extractor._call_ocr", fake_ocr)
    res = await extract_exam_text("scan.png", b"fake-png", subject_code="TOAN")
    assert called == ["vietocr"]
    assert res.extraction_method == "vietocr"
    assert "Câu 1" in res.text


@pytest.mark.asyncio
async def test_extract_english_image_uses_paddle_recognizer(monkeypatch) -> None:
    called: list[str] = []

    async def fake_ocr(filename, raw_bytes, content_type, page, recognizer, settings):
        called.append(recognizer)
        return "Question 1: Choose the best answer."

    monkeypatch.setattr("services.exam_extractor._call_ocr", fake_ocr)
    res = await extract_exam_text("eng.jpg", b"fake-jpg", subject_code="ANH")
    assert called == ["paddle"]
    assert res.extraction_method == "paddle"


def test_split_exam_chunks_preserves_question_boundaries() -> None:
    text = "\n".join(f"Câu {i}: Nội dung câu hỏi số {i} " + ("x" * 100) for i in range(1, 20))
    chunks = split_exam_chunks(text, max_chars=700)
    assert len(chunks) > 1
    assert all(len(c) <= 700 for c in chunks)


def test_extract_json_array_strips_markdown_fences() -> None:
    raw = '```json\n[{"questionType": "MULTIPLE_CHOICE"}]\n```'
    assert _extract_json_array(raw) == [{"questionType": "MULTIPLE_CHOICE"}]


def test_sanitize_question_flags_missing_answer() -> None:
    raw = {
        "questionType": "MULTIPLE_CHOICE",
        "difficultyId": 2,
        "points": 1.0,
        "contentPayload": {
            "prompt": "Đạo hàm của $\\sin x$ là?",
            "options": [{"id": "a", "text": "$\\cos x$"}, {"id": "b", "text": "$-\\cos x$"}],
        },
        "solutionPayload": {"correctOptionIds": []},
    }
    q = sanitize_question(raw, 1)
    assert q is not None
    assert q["questionType"] == "MULTIPLE_CHOICE"
    assert "Chưa xác định được đáp án đúng." in q["warnings"]
