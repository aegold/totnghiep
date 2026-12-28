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


@pytest.mark.asyncio
async def test_extract_docx_preserves_table_and_image_order(tmp_path, monkeypatch) -> None:
    import fitz

    monkeypatch.setenv("EXAM_MEDIA_DIR", str(tmp_path))
    doc = Document()
    doc.add_paragraph("Câu 1. Bảng số liệu:")
    tbl = doc.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = "Thời gian"
    tbl.cell(0, 1).text = "[0;20)"
    tbl.cell(1, 0).text = "Số học sinh"
    tbl.cell(1, 1).text = "5"
    doc.add_paragraph("Câu 2. Quan sát hình sau:")
    # Create a valid 100x80 PNG via PyMuPDF
    pdf = fitz.open()
    page = pdf.new_page(width=100, height=80)
    page.draw_rect(fitz.Rect(10, 10, 90, 70), color=(0, 0, 1))
    png_bytes = page.get_pixmap(alpha=False).tobytes("png")
    pdf.close()
    doc.add_picture(io.BytesIO(png_bytes))
    doc.add_paragraph("A. 1  B. 2")

    buf = io.BytesIO()
    doc.save(buf)
    res = await extract_exam_text("math_test.docx", buf.getvalue(), subject_code="TOAN", import_id="imp1")
    assert len(res.media_assets) == 1
    assert "[[IMG:img_01]]" in res.text
    assert "| Thời gian | [0;20) |" in res.text
    assert res.text.index("| Thời gian | [0;20) |") < res.text.index("Câu 2.")
    assert res.text.index("Câu 2.") < res.text.index("[[IMG:img_01]]") < res.text.index("A. 1")


def test_normalize_prompt_newlines_preserves_gfm_table() -> None:
    from services.exam_compiler import _normalize_prompt_newlines

    src = "Câu 3. Mẫu số liệu:\n| Thời gian | [0;20) |\n| --- | --- |\n| Số học sinh | 5 |"
    out = _normalize_prompt_newlines(src)
    assert "| Thời gian | [0;20) |\n| --- | --- |\n| Số học sinh | 5 |" in out


@pytest.mark.asyncio
async def test_compile_exam_questions_antidrop_and_resolve_img(monkeypatch) -> None:
    from services.exam_compiler import compile_exam_questions

    async def fake_chat(messages, settings=None, max_tokens=8192):
        # Simulate LLM forgetting [[IMG:img_01]] on Câu 1
        payload = {
            "groups": [],
            "questions": [
                {
                    "sourceNumber": 1,
                    "questionType": "MULTIPLE_CHOICE",
                    "contentPayload": {
                        "prompt": "Cho hình lăng trụ.",
                        "options": [{"id": "a", "text": "1"}, {"id": "b", "text": "2"}],
                    },
                    "solutionPayload": {"correctOptionIds": ["a"]},
                }
            ],
        }
        return json.dumps(payload), "mock"

    monkeypatch.setattr("services.exam_compiler.complete_chat_text", fake_chat)
    exam_text = "Câu 1. Cho hình lăng trụ.\n[[IMG:img_01]]\nA. 1  B. 2"
    qs, _ = await compile_exam_questions(
        exam_text,
        subject_code="TOAN",
        media_map={"img_01": "/api/v1/ai/exams/media/imp1/img_01.png"},
    )
    assert len(qs) == 1
    assert "![Hình minh họa](/api/v1/ai/exams/media/imp1/img_01.png)" in qs[0]["contentPayload"]["prompt"]


@pytest.mark.asyncio
async def test_compile_exam_questions_uses_zero_llm_rule_parser(monkeypatch) -> None:
    from services.exam_compiler import compile_exam_questions

    async def fail_if_called(*args, **kwargs):
        raise AssertionError("LLM should NOT be called on a cleanly structured exam!")

    monkeypatch.setattr("services.exam_compiler.complete_chat_text", fail_if_called)

    exam_text = """***Read the following passage and mark the letter A, B, C or D.***
Climate change has been observed across every continent over the past century, reshaping ecosystems and weather patterns worldwide. Scientists rely on proxy records such as ice cores and tree rings to reconstruct long-term climate variability.

**Câu 1.** What do scientists use to reconstruct past climate?
**A.** Ice cores\t**B.** Satellites\t**C.** Radios\t**D.** Maps
**Câu 2.** According to the passage, climate change affects ______.
**A.** only oceans\t**B.** every continent\t**C.** deserts only\t**D.** cities only
**Câu 3.** Which word is closest in meaning to "rely on"?
**A.** depend on\t**B.** ignore\t**C.** avoid\t**D.** reject

ĐÁP ÁN
| Câu | 1 | 2 | 3 |
| Đáp án | A | B | A |
"""
    qs, provider = await compile_exam_questions(exam_text, subject_code="ANH")
    assert provider == "rule-parser"
    assert len(qs) == 3
    assert all(q["hasAnswer"] for q in qs)
    assert qs[0]["solutionPayload"]["correctOptionIds"] == ["a"]
    assert qs[1]["solutionPayload"]["correctOptionIds"] == ["b"]
    assert qs[0]["contentPayload"]["groupId"] == "passage-1"
    assert "Bài đọc 1 (Câu 1–3)" in qs[0]["contentPayload"]["groupTitle"]


def test_extract_sectioned_answers_handles_gfm_tables_with_separators() -> None:
    from services.exam_compiler import extract_sectioned_answers

    text = """Câu 1. Test
BẢNG ĐÁP ÁN
PHẦN I. TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN.
| Câu | 1 | 2 | 3 |
| --- | --- | --- | --- |
| Đáp án | B | A | D |

PHẦN II. TRẮC NGHIỆM ĐÚNG SAI.
| Câu | a) | b) | c) | d) |
| --- | --- | --- | --- | --- |
| 1 | Đúng | Sai | Đúng | Đúng |

PHẦN III. TRẮC NGHIỆM TRẢ LỜI NGẮN.
| Câu | 1 | 2 |
| --- | --- | --- |
| Đáp án | 248 | 10,4 |
"""
    mcq, tf, short = extract_sectioned_answers(text)
    assert mcq == {1: "b", 2: "a", 3: "d"}
    assert tf == {1: ["a", "c", "d"]}
    assert short == {1: "248", 2: "10,4"}


def test_has_broken_math_text_layer_detects_pua_and_stacked_math() -> None:
    from services.exam_extractor import _has_broken_math_text_layer

    broken_pua = "Câu 1. Tập xác định là \uf052 \\ {k\uf070}"
    assert _has_broken_math_text_layer(broken_pua) is True

    stacked = "\n".join(["y", "x", "=", "2", "k", "π", "a", "b", "c", "d", "1", "2", "3"])
    assert _has_broken_math_text_layer(stacked) is True

    clean_prose = "\n".join([f"Line {i}: This is a normal English sentence in a reading passage." for i in range(15)])
    assert _has_broken_math_text_layer(clean_prose) is False

    answer_key_page = "BẢNG ĐÁP ÁN\n" + "\n".join(["1", "B", "2", "A", "3", "C"] * 4)
    assert _has_broken_math_text_layer(answer_key_page, has_tables=True) is False


def test_extract_sectioned_answers_flat_3parts() -> None:
    from services.exam_compiler import extract_sectioned_answers

    text = """Câu 1. Test
A. BẢNG ĐÁP ÁN
Phần I. Trắc nghiệm nhiều phương án lựa chọn
1. B 2. B 3. C 4. B
Phần II. Trắc nghiệm đúng – sai
Câu 1: a) Đ b) S c) S d) Đ
Câu 2: a) Đ b) Đ c) S d) Đ
Phần III. Trắc nghiệm trả lời ngắn
1. 13 2. 125 3. 755 4. 71,3
B. HƯỚNG DẪN GIẢI CHI TIẾT
Câu 1. Chọn B
"""
    mcq, tf, short = extract_sectioned_answers(text)
    assert mcq == {1: "b", 2: "b", 3: "c", 4: "b"}
    assert tf == {1: ["a", "d"], 2: ["a", "b", "d"]}
    assert short == {1: "13", 2: "125", 3: "755", 4: "71,3"}


def test_parse_exam_by_rules_groups_chemistry_shared_info() -> None:
    from services.exam_rule_parser import parse_exam_by_rules

    body = """PHẦN I: Thí sinh trả lời từ câu 1 đến câu 18.
Sử dụng thông tin cho dưới đây để trả lời các câu số 16 - 17:
Phèn nhôm – kali có công thức là KAl(SO4)2.12H2O, được sử dụng phổ biến để làm giảm độ đục của nước sinh hoạt trong nhiều trường hợp thực tế.
Câu 16. Chất phù hợp để tăng pH là?
A. Ca(OH)2.  B. NaCl.  C. NH4Cl.  D. Fe2(SO4)3.
Câu 17. Số phát biểu đúng là?
A. 2.  B. 4.  C. 1.  D. 3.
"""
    res = parse_exam_by_rules(body, answer_key_map={16: "d", 17: "c"})
    assert len(res.questions) == 2
    assert res.questions[0]["contentPayload"]["groupId"] == "passage-1"
    assert res.questions[1]["contentPayload"]["groupId"] == "passage-1"
    assert "Dữ kiện chung" in res.questions[0]["contentPayload"]["groupTitle"]


@pytest.mark.asyncio
async def test_extract_docx_preserves_subscripts_and_superscripts() -> None:
    doc = Document()
    p = doc.add_paragraph()
    p.add_run("Câu 1. Công thức ")
    p.add_run("Al")
    r_sub1 = p.add_run("2")
    r_sub1.font.subscript = True
    p.add_run("O")
    r_sub2 = p.add_run("3")
    r_sub2.font.subscript = True
    p.add_run(" và Ca")
    r_sup = p.add_run("2+")
    r_sup.font.superscript = True
    buf = io.BytesIO()
    doc.save(buf)

    res = await extract_exam_text("chem_sub.docx", buf.getvalue(), subject_code="HOA")
    assert "$_{2}$" in res.text
    assert "$_{3}$" in res.text
    assert "$^{2+}$" in res.text


@pytest.mark.asyncio
async def test_extract_docx_keeps_whitespace_outside_bold_markers() -> None:
    doc = Document()
    p = doc.add_paragraph()
    r = p.add_run(" - Giai đoạn 1: ")
    r.bold = True
    p.add_run("Cho hỗn hợp")
    buf = io.BytesIO()
    doc.save(buf)

    res = await extract_exam_text("bold_ws.docx", buf.getvalue(), subject_code="HOA")
    assert "**- Giai đoạn 1:**" in res.text
    assert "** -" not in res.text



def test_extract_sectioned_explanations_isolated_by_part() -> None:
    from services.exam_compiler import extract_sectioned_explanations

    text = """B. HƯỚNG DẪN GIẢI CHI TIẾT
PHẦN I. TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN
Câu 1. Chọn B
Giải thích riêng cho Phần I Câu 1.
PHẦN II. TRẮC NGHIỆM ĐÚNG – SAI
Câu 1.
a) Đúng. Giải thích Phần II Câu 1.
PHẦN III. TRẮC NGHIỆM TRẢ LỜI NGẮN
Câu 1. Đáp án: 13
Giải thích riêng cho Phần III Câu 1.
"""
    exp_mcq, exp_tf, exp_short = extract_sectioned_explanations(text)
    assert "Phần I Câu 1" in exp_mcq[1]
    assert "13" not in exp_mcq[1]
    assert "Phần II Câu 1" in exp_tf[1]
    assert "Phần III Câu 1" in exp_short[1]


@pytest.mark.asyncio
async def test_no_explanation_produces_empty_grading_note() -> None:
    from services.exam_compiler import compile_exam_questions

    text = """PHẦN I. Trắc nghiệm nhiều phương án lựa chọn.
Câu 1. Chất nào là ester? A. CH3CHO. B. CH3COOC2H5. C. H2O. D. NH3.
Câu 2. Chất nào là alkane? A. CH4. B. C2H4. C. C2H2. D. C6H6.
PHẦN II. Câu trắc nghiệm đúng sai.
Câu 1. Xét tính chất:
a) Đúng ý a.
b) Sai ý b.
c) Đúng ý c.
d) Sai ý d.
PHẦN III. Trắc nghiệm trả lời ngắn.
Câu 1. Tính số mol của 46 gam Na?

ĐÁP ÁN
Phần I
1. B  2. A
Phần II
Câu 1: a) Đ  b) S  c) Đ  d) S
Phần III
1. 2
"""
    qs, prov = await compile_exam_questions(text, subject_code="HOA")
    assert prov == "rule-parser"
    assert len(qs) == 4
    assert all(not q["solutionPayload"].get("gradingNote") for q in qs)







