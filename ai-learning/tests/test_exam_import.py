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


def test_clean_exam_pages_removes_websites_and_repeated_headers_footers() -> None:
    from services.exam_extractor import clean_exam_pages

    pages = [
        "--- Trang 1 ---\nthuvienhoclieu.com\nSỞ GD&ĐT HÀ NỘI\nQuestion 1. Hello?\nA. Yes  B. No\nTrang 1/3\nTải tài liệu miễn phí tại: thuvienhoclieu.com",
        "--- Trang 2 ---\nthuvienhoclieu.com\nSỞ GD&ĐT HÀ NỘI\nQuestion 2. World?\nA. One  B. Two\nTrang 2/3\nTải tài liệu miễn phí tại: thuvienhoclieu.com",
        "--- Trang 3 ---\nthuvienhoclieu.com\nSỞ GD&ĐT HÀ NỘI\nQuestion 3. End?\nA. Up  B. Down\nTrang 3/3\n--- HẾT ---",
    ]
    cleaned, removed = clean_exam_pages(pages)
    joined = "\n".join(cleaned)
    assert removed >= 9
    assert "thuvienhoclieu" not in joined.lower()
    assert "SỞ GD&ĐT HÀ NỘI" not in joined
    assert "Question 1." in joined and "Question 2." in joined and "Question 3." in joined


def test_extract_answer_key_map_supports_horizontal_and_multicolumn_tables() -> None:
    from services.exam_compiler import extract_answer_key_map

    text = """Question 1. A?
A. 1 B. 2 C. 3 D. 4
Question 2. B?
A. 1 B. 2 C. 3 D. 4
Question 3. C?
A. 1 B. 2 C. 3 D. 4
Question 4. D?
A. 1 B. 2 C. 3 D. 4

ĐÁP ÁN ĐỀ THI
| Câu | 1 | 2 | 3 |
| Đáp án | B | D | A |
4. Chọn C
"""
    ans = extract_answer_key_map(text)
    assert ans == {1: "b", 2: "d", 3: "a", 4: "c"}, ans


def test_extract_answers_and_explanations_populates_grading_note() -> None:
    from services.exam_compiler import extract_answers_and_explanations

    text = """Question 1. Arrange:
a. First.
b. Second.
A. a - b  B. b - a

HƯỚNG DẪN GIẢI CHI TIẾT
Câu 1: Chọn A. Vì First đứng trước Second theo trình tự thời gian.
"""
    ans, exp = extract_answers_and_explanations(text)
    assert ans == {1: "a"}
    assert "First đứng trước Second" in exp[1]
    q = sanitize_question(
        {
            "sourceNumber": 1,
            "questionType": "MULTIPLE_CHOICE",
            "contentPayload": {
                "prompt": "Arrange:\na. First.\nb. Second.",
                "options": [{"id": "a", "text": "a - b"}, {"id": "b", "text": "b - a"}],
            },
            "solutionPayload": {"correctOptionIds": []},
        },
        1,
        answer_key_map=ans,
        explanation_map=exp,
    )
    assert q is not None and q["hasAnswer"] is True
    assert q["solutionPayload"]["correctOptionIds"] == ["a"]
    assert "First đứng trước Second" in q["solutionPayload"]["gradingNote"]

