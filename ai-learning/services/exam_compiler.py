"""Compiles extracted exam text into structured LMS question JSON via LLM.

Supports:
- Section-aware chunking: keeps reading passages / cloze texts paired with all
  their child questions even across page boundaries.
- Passage grouping (Phương án A): attaches optional `groupId`, `groupTitle`,
  `instruction`, and `passage` inside `contentPayload` so the frontend renders
  one shared reading passage for the entire question group.
- Answer-key detection: parses trailing answer tables (`ĐÁP ÁN` / `ANSWER KEY`)
  and explicitly flags `hasAnswer` per question without hallucinating answers.
"""

from __future__ import annotations

import asyncio
import json
import re
from collections.abc import Awaitable, Callable
from typing import Any

from .config import Settings, get_settings
from .llm import complete_chat_text

MAX_QUESTIONS = 50
CHUNK_CHAR_LIMIT = 4500

COMPILER_SYSTEM_PROMPT = """Bạn là công cụ biên dịch đề thi THPT Quốc gia sang định dạng JSON chuẩn của hệ thống LMS.

Hãy phân tích đoạn văn bản đề thi được cung cấp và trích xuất tất cả câu hỏi thành một JSON object có cấu trúc `{"groups": [...], "questions": [...]}` (KHÔNG thêm giải thích ngoài JSON).

Quy tắc định dạng:
1. `"groups"` (mảng các bài đọc / đoạn văn dùng chung, để `[]` nếu chỉ có câu hỏi rời):
   - Mỗi nhóm chỉ xuất **ĐÚNG 1 LẦN** trong `"groups"` (KHÔNG lặp lại `passage` vào từng câu hỏi):
     `{"groupId": "passage-1", "groupTitle": "Bài đọc 1 (Câu 6–13)", "instruction": "Read the following passage...", "passage": "NGUYÊN VĂN đoạn văn, giữ nguyên **in đậm**, *in nghiêng*, <u>gạch chân</u>, [I]..[IV], (24) ______"}`
2. `"questions"` (mảng từng câu hỏi):
   - QUY TẮC CHỌN `questionType` CỰC KỲ QUAN TRỌNG:
     * Nếu câu hỏi trong đề gốc CÓ các lựa chọn `A.`, `B.`, `C.`, `D.` (kể cả dạng sắp xếp câu `a-b-c-d-e` hay điền từ đoạn văn), BẮT BUỘC phải dùng `"MULTIPLE_CHOICE"` với `options` là `a, b, c, d`. TUYỆT ĐỐI KHÔNG tự ý đổi sang `"ORDERING"` nếu đề gốc có phương án A/B/C/D.
     * Chỉ dùng `"ORDERING"` khi đề gốc KHÔNG có A/B/C/D mà yêu cầu tự sắp xếp.
   - 4 giá trị `questionType` hợp lệ:
     * `"MULTIPLE_CHOICE"`:
       `contentPayload`: `{"groupId": "passage-1" (nếu thuộc nhóm), "prompt": "...", "options": [{"id": "a", "text": "..."}, ...], "allowMultiple": false}`
       `solutionPayload`: `{"correctOptionIds": ["a"], "gradingNote": "giải thích nếu có"}`
     * `"FILL_IN_BLANK"`:
       `contentPayload`: `{"groupId": "..." (nếu có), "prompt": "Câu hỏi có chỗ trống {{b1}}", "blanks": [{"id": "b1", "hint": "Nhập đáp án"}]}`
       `solutionPayload`: `{"acceptedAnswers": {"b1": ["đáp án đúng"]}}`
     * `"ORDERING"`:
       `contentPayload`: `{"groupId": "..." (nếu có), "prompt": "...", "items": [{"id": "s1", "text": "..."}, ...]}`
       `solutionPayload`: `{"correctOrder": ["s1", ...]}`
     * `"MATCHING"`:
       `contentPayload`: `{"groupId": "..." (nếu có), "prompt": "...", "leftItems": [{"id": "l1", "text": "..."}], "rightItems": [{"id": "r1", "text": "..."}]}`
       `solutionPayload`: `{"correctPairs": {"l1": "r1"}}`
3. QUY TẮC PHÁT HIỆN ĐÁP ÁN (TUYỆT ĐỐI KHÔNG TỰ ĐOÁN):
   - CHỈ điền đáp án nếu trong văn bản đề thi CÓ SẴN đáp án rõ ràng (`[ĐÁP ÁN: B]`, bảng ĐÁP ÁN).
   - Nếu tệp đề thi KHÔNG có đáp án cho câu hỏi đó, BẮT BUỘC để rỗng (`"correctOptionIds": []`, `"acceptedAnswers": {"b1": []}`, `"correctOrder": []`, `"correctPairs": {}`).
4. Trường bổ sung bắt buộc cho mỗi câu:
   - `sourceNumber`: số thứ tự câu gốc (ví dụ `1`, `6`, `24`).
   - `difficultyId`: `1` (Dễ), `2` (Trung bình), hoặc `3` (Khó).
   - `points`: số thực (mặc định `1.0`).
   - `warnings`: mảng string cảnh báo nếu thiếu đáp án hoặc cần kiểm tra.
5. Công thức Toán/Lý/Hóa viết bằng LaTeX `$...$`, giữ nguyên tiếng Việt có dấu.
6. Định dạng xuống dòng quy củ cho câu hỏi: với dạng sắp xếp câu/hội thoại/thư, mỗi mục `a.`, `b.`, `c.`, `d.`, `e.`, lời chào (`Dear...`), lời kết (`Yours faithfully,`, tên) phải nằm trên dòng riêng (dùng `\n`), KHÔNG ngắt dòng giữa chừng trong cùng một câu văn. Chỉ trả về JSON hợp lệ.
"""

# Regex matching section headers that introduce a new passage/directive
_SECTION_HEADER_RE = re.compile(
    r"(?=(?:^|\n)\s*(?:\*{0,2})(?:"
    r"Read\s+the\s+following\s+(?:passage|leaflet|piece\s+of\s+news|announcement|advertisement|text|article)"
    r"|Mark\s+the\s+letter\s+A,\s*B,\s*C"
    r"|PHẦN\s+[IVX0-9]+"
    r"|Bài\s+đọc\s*\d*"
    r"))",
    flags=re.IGNORECASE,
)

_QUESTION_SPLIT_RE = re.compile(
    r"(?=(?:^|\n)\s*(?:\*{0,2})(?:Câu|Question)\s+\d+\s*[\.:])",
    flags=re.IGNORECASE,
)

_ANSWER_KEY_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:\*{0,2}|#{1,3}\s*)(?:"
    r"ĐÁP\s*ÁN(?:\s+(?:ĐỀ\s*THI|THAM\s*KHẢO|CHÍNH\s*THỨC))?"
    r"|ANSWER\s*KEY"
    r"|BẢNG\s*ĐÁP\s*ÁN"
    r"|HƯỚNG\s*DẪN\s*(?:CHẤM|GIẢI(?:\s*CHI\s*TIẾT)?)"
    r"|LỜI\s*GIẢI\s*CHI\s*TIẾT"
    r")\b",
    flags=re.IGNORECASE,
)


def _parse_horizontal_answer_tables(tail: str) -> dict[int, str]:
    """Parse 2-row horizontal answer tables (e.g., row 1: 1 2 3..., row 2: B C A...)."""
    result: dict[int, str] = {}
    lines = [ln.strip() for ln in tail.splitlines() if ln.strip()]
    for i in range(len(lines) - 1):
        row1 = lines[i]
        row2 = lines[i + 1]
        if "|" in row1 and "|" in row2:
            cells1 = [c.strip() for c in row1.strip("|").split("|")]
            cells2 = [c.strip() for c in row2.strip("|").split("|")]
        else:
            cells1 = row1.split()
            cells2 = row2.split()

        # Strip optional leading label ("Câu", "Đáp án", etc.)
        if cells1 and not cells1[0].isdigit():
            cells1 = cells1[1:]
        if cells2 and not re.fullmatch(r"[A-F]", cells2[0], re.IGNORECASE):
            # Handle "Đáp án" (two tokens when space-split)
            while cells2 and not re.fullmatch(r"[A-F]", cells2[0], re.IGNORECASE):
                cells2 = cells2[1:]

        if (
            len(cells1) >= 2
            and len(cells1) == len(cells2)
            and all(c.isdigit() and 1 <= int(c) <= 100 for c in cells1)
            and all(re.fullmatch(r"[A-F]", c, re.IGNORECASE) for c in cells2)
        ):
            for num_s, ans_s in zip(cells1, cells2):
                result[int(num_s)] = ans_s.lower()
    return result


def extract_answers_and_explanations(text: str) -> tuple[dict[int, str], dict[int, str]]:
    """Detect and parse explicit answer keys AND detailed grading explanations."""
    answers: dict[int, str] = {}
    explanations: dict[int, str] = {}

    # 1. Inline `[ĐÁP ÁN: B]` markers from VL OCR or docx red/underlined labels near Question N
    blocks = _QUESTION_SPLIT_RE.split(text)
    for block in blocks:
        q_match = re.match(r"^\s*(?:\*{0,2})(?:Câu|Question)\s+(\d+)\s*[\.:]", block, flags=re.IGNORECASE)
        if not q_match:
            continue
        q_num = int(q_match.group(1))
        inline = re.search(r"\[ĐÁP\s*ÁN\s*:\s*([A-F])\]", block, flags=re.IGNORECASE)
        if inline:
            answers[q_num] = inline.group(1).lower()

    # 2. Trailing Answer Key / Detailed Solution section
    m = _ANSWER_KEY_HEADER_RE.search(text)
    if m:
        tail = text[m.start() :]
        # 2a. Horizontal 2-row tables ("Câu | 1 | 2 | 3" / "Đáp án | A | B | C")
        answers.update(_parse_horizontal_answer_tables(tail))

        # 2b. Multi-column table cells ("| 1 | B | 11 | C |")
        for cell_pair in re.finditer(r"\|\s*(\d{1,2})\s*\|\s*([A-F])\s*(?=\|)", tail, flags=re.IGNORECASE):
            q_num = int(cell_pair.group(1))
            if 1 <= q_num <= 100:
                answers[q_num] = cell_pair.group(2).lower()

        # 2c. Flat pairs ("1. B", "Câu 1: B", "1-B", "1) B", "Câu 1: Chọn B")
        for pair in re.finditer(
            r"(?:(?:Câu|Question)\s*)?(\d{1,2})\s*[\.\:\-\)]\s*(?:(?:Chọn|Đáp\s*án)\s*)?([A-F])\b",
            tail,
            flags=re.IGNORECASE,
        ):
            q_num = int(pair.group(1))
            if 1 <= q_num <= 100 and q_num not in answers:
                answers[q_num] = pair.group(2).lower()

        # 2d. Detailed explanations per question in HƯỚNG DẪN GIẢI / LỜI GIẢI CHI TIẾT
        sol_blocks = _QUESTION_SPLIT_RE.split(tail)
        for sb in sol_blocks:
            qm = re.match(
                r"^\s*(?:\*{0,2})(?:Câu|Question)\s+(\d+)\s*[\.:]\s*(.*)",
                sb.strip(),
                flags=re.IGNORECASE | re.DOTALL,
            )
            if not qm:
                continue
            q_num = int(qm.group(1))
            body = qm.group(2).strip()
            # Extract answer letter if stated in the solution block (e.g., "Chọn B", "Đáp án: C")
            ans_m = re.search(r"(?:Chọn|Đáp\s*án)\s*[:\-]?\s*([A-F])\b", body, flags=re.IGNORECASE)
            if ans_m and q_num not in answers:
                answers[q_num] = ans_m.group(1).lower()
            # Keep explanation text if it contains meaningful description beyond just the letter
            if len(body) > 6:
                explanations[q_num] = body[:1500]

    return answers, explanations


def extract_answer_key_map(text: str) -> dict[int, str]:
    """Detect and parse explicit answer keys across inline, list, table, and solution formats."""
    answers, _ = extract_answers_and_explanations(text)
    return answers


def _strip_answer_key_section(text: str) -> str:
    """Remove trailing answer-key table from the exam body so it isn't compiled as questions."""
    m = _ANSWER_KEY_HEADER_RE.search(text)
    if m and m.start() > len(text) * 0.4:
        return text[: m.start()].strip()
    return text


def split_exam_chunks(text: str, max_chars: int = CHUNK_CHAR_LIMIT) -> list[str]:
    """Split long exam text along section/passage boundaries first.

    If a reading/cloze section exceeds `max_chars`, its instruction + passage
    preamble is automatically prepended to every sub-chunk of its child questions
    so no question ever loses its shared reading passage.
    """
    cleaned = _strip_answer_key_section(text).strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    # Clean page markers that interrupt passages across pages
    normalized = re.sub(r"\n---\s*Trang\s+\d+\s*---\n", "\n", cleaned)
    sections = [s.strip() for s in _SECTION_HEADER_RE.split(normalized) if s.strip()]
    if not sections:
        sections = [normalized]

    chunks: list[str] = []
    current = ""

    for sec in sections:
        if len(sec) <= max_chars:
            if current and len(current) + len(sec) + 2 <= max_chars:
                current = f"{current}\n\n{sec}"
            else:
                if current:
                    chunks.append(current)
                current = sec
            continue

        # Flush any buffered smaller sections before handling an oversized section
        if current:
            chunks.append(current)
            current = ""

        # Split this oversized section at Question boundaries and carry its preamble
        q_blocks = [b.strip() for b in _QUESTION_SPLIT_RE.split(sec) if b.strip()]
        if len(q_blocks) <= 1:
            for i in range(0, len(sec), max_chars):
                chunks.append(sec[i : i + max_chars])
            continue

        # Check whether the first block is a passage/instruction preamble (not starting with Question N)
        first_is_question = bool(
            re.match(r"^(?:\*{0,2})(?:Câu|Question)\s+\d+\s*[\.:]", q_blocks[0], flags=re.IGNORECASE)
        )
        preamble = "" if first_is_question else q_blocks[0]
        question_list = q_blocks if first_is_question else q_blocks[1:]

        sub = preamble
        for qb in question_list:
            candidate_len = len(sub) + len(qb) + 2
            if candidate_len <= max_chars:
                sub = f"{sub}\n\n{qb}" if sub else qb
            else:
                if sub and sub != preamble:
                    chunks.append(sub)
                # Always carry the section's passage preamble into the next sub-chunk
                if preamble and len(preamble) + len(qb) + 2 <= max_chars:
                    sub = f"{preamble}\n\n{qb}"
                else:
                    sub = qb
        if sub and sub != preamble:
            chunks.append(sub)

    if current:
        chunks.append(current)
    return chunks


def _extract_json_array(raw_text: str) -> list[dict[str, Any]]:
    """Parse LLM JSON reply, merging any top-level `groups` into matching questions."""
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)

    parsed: Any = None
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        obj_start, obj_end = cleaned.find("{"), cleaned.rfind("}")
        arr_start, arr_end = cleaned.find("["), cleaned.rfind("]")
        candidates: list[tuple[int, int]] = []
        if obj_start != -1 and obj_end > obj_start:
            candidates.append((obj_start, obj_end + 1))
        if arr_start != -1 and arr_end > arr_start:
            candidates.append((arr_start, arr_end + 1))
        candidates.sort(key=lambda pair: pair[0])
        for s_idx, e_idx in candidates:
            try:
                parsed = json.loads(cleaned[s_idx:e_idx])
                break
            except json.JSONDecodeError:
                continue

    if isinstance(parsed, dict) and isinstance(parsed.get("questions"), list):
        group_map: dict[str, dict[str, str]] = {}
        for g in parsed.get("groups") or []:
            if not isinstance(g, dict):
                continue
            gid = str(g.get("groupId") or "").strip()
            if not gid:
                continue
            group_map[gid] = {
                k: str(g[k]).strip()
                for k in ("groupId", "groupTitle", "instruction", "passage")
                if isinstance(g.get(k), str) and str(g[k]).strip()
            }

        result: list[dict[str, Any]] = []
        for item in parsed["questions"]:
            if not isinstance(item, dict):
                continue
            cp = item.get("contentPayload")
            if isinstance(cp, dict):
                gid = str(cp.get("groupId") or item.get("groupId") or "").strip()
                if gid and gid in group_map:
                    merged_cp = {**group_map[gid], **cp}
                    item = {**item, "contentPayload": merged_cp}
            result.append(item)
        return result

    if isinstance(parsed, list):
        return [item for item in parsed if isinstance(item, dict)]
    return []


def _has_valid_answer(qtype: str, solution_payload: dict[str, Any]) -> bool:
    if qtype == "MULTIPLE_CHOICE":
        ids = solution_payload.get("correctOptionIds")
        return isinstance(ids, list) and len(ids) > 0
    if qtype == "FILL_IN_BLANK":
        acc = solution_payload.get("acceptedAnswers")
        return isinstance(acc, dict) and any(
            isinstance(v, list) and len(v) > 0 for v in acc.values()
        )
    if qtype == "ORDERING":
        order = solution_payload.get("correctOrder")
        return isinstance(order, list) and len(order) > 0
    if qtype == "MATCHING":
        pairs = solution_payload.get("correctPairs")
        return isinstance(pairs, dict) and len(pairs) > 0
    return False


def _normalize_prompt_newlines(prompt: str) -> str:
    """Ensure structured sub-items (a., b., c., d., e.) start on their own line."""
    text = prompt.replace("\r\n", "\n").strip()
    # Ensure inline sub-items like "... total population. b. The line graph..." break onto a new line
    text = re.sub(r"(?<=[^\n])\s+(?=(?:[a-e]|i{1,3}|iv)\.\s+[A-Z])", "\n", text)
    return text


def sanitize_question(
    raw: dict[str, Any],
    index: int,
    answer_key_map: dict[int, str] | None = None,
    explanation_map: dict[int, str] | None = None,
) -> dict[str, Any] | None:
    """Normalize a compiler-emitted question to match backend CreateQuestionRequest."""
    qtype = str(raw.get("questionType") or "MULTIPLE_CHOICE").strip().upper()
    if qtype not in {"MULTIPLE_CHOICE", "FILL_IN_BLANK", "ORDERING", "MATCHING"}:
        qtype = "MULTIPLE_CHOICE"

    content = raw.get("contentPayload")
    if not isinstance(content, dict):
        return None
    prompt = _normalize_prompt_newlines(str(content.get("prompt") or ""))
    if not prompt:
        return None

    solution = raw.get("solutionPayload")
    if not isinstance(solution, dict):
        solution = {}

    warnings: list[str] = [
        str(w) for w in (raw.get("warnings") or []) if isinstance(w, str) and w.strip()
    ]

    source_num: int | None = None
    try:
        if raw.get("sourceNumber") is not None:
            source_num = int(raw["sourceNumber"])
    except (TypeError, ValueError):
        source_num = None
    if source_num is None:
        m_num = re.match(r"^(?:Câu|Question)\s+(\d+)\b", prompt, flags=re.IGNORECASE)
        if m_num:
            source_num = int(m_num.group(1))
        else:
            source_num = index

    # Preserve optional passage group fields (Phương án A)
    group_fields: dict[str, str] = {}
    for key in ("groupId", "groupTitle", "instruction", "passage"):
        val = content.get(key)
        if isinstance(val, str) and val.strip():
            group_fields[key] = val.strip()

    if qtype == "MULTIPLE_CHOICE":
        raw_opts = content.get("options") if isinstance(content.get("options"), list) else []
        options: list[dict[str, str]] = []
        default_ids = ["a", "b", "c", "d", "e", "f"]
        for i, opt in enumerate(raw_opts):
            if not isinstance(opt, dict):
                continue
            oid = str(opt.get("id") or (default_ids[i] if i < len(default_ids) else f"o{i+1}")).lower()
            otext = str(opt.get("text") or "").strip()
            if otext:
                options.append({"id": oid, "text": otext})
        if len(options) < 2:
            warnings.append("Ít hơn 2 phương án lựa chọn; vui lòng kiểm tra lại.")
        valid_ids = {o["id"] for o in options}
        correct_ids = [
            str(cid).lower()
            for cid in (solution.get("correctOptionIds") or [])
            if str(cid).lower() in valid_ids
        ]
        # Fill from parsed trailing answer-key table if available
        if not correct_ids and answer_key_map and source_num in answer_key_map:
            mapped = answer_key_map[source_num]
            if mapped in valid_ids:
                correct_ids = [mapped]
        if not correct_ids:
            warnings.append("Chưa xác định được đáp án đúng.")
        content_payload: dict[str, Any] = {
            **group_fields,
            "prompt": prompt,
            "options": options,
            "allowMultiple": bool(content.get("allowMultiple", len(correct_ids) > 1)),
        }
        solution_payload: dict[str, Any] = {"correctOptionIds": correct_ids}
        note = str(solution.get("gradingNote") or "").strip()
        if not note and explanation_map and source_num in explanation_map:
            note = explanation_map[source_num]
        if note:
            solution_payload["gradingNote"] = note

    elif qtype == "FILL_IN_BLANK":
        if "{{b1}}" not in prompt and "{{" not in prompt:
            prompt = f"{prompt} {{{{b1}}}}"
        blanks = content.get("blanks") if isinstance(content.get("blanks"), list) else []
        if not blanks:
            blanks = [{"id": "b1", "hint": "Nhập đáp án"}]
        accepted = solution.get("acceptedAnswers")
        if not isinstance(accepted, dict):
            accepted = {"b1": []}
        has_any = any(isinstance(v, list) and len(v) > 0 for v in accepted.values())
        if not has_any:
            warnings.append("Chưa có đáp án điền khuyết trong tệp gốc — giáo viên cần bổ sung.")
        content_payload = {**group_fields, "prompt": prompt, "blanks": blanks}
        solution_payload = {"acceptedAnswers": accepted}

    elif qtype == "ORDERING":
        items = content.get("items") if isinstance(content.get("items"), list) else []
        order = solution.get("correctOrder") if isinstance(solution.get("correctOrder"), list) else []
        if not order:
            warnings.append("Chưa có thứ tự đáp án trong tệp gốc — giáo viên cần xác nhận.")
        content_payload = {**group_fields, "prompt": prompt, "items": items}
        solution_payload = {"correctOrder": order}

    else:  # MATCHING
        left_items = content.get("leftItems") if isinstance(content.get("leftItems"), list) else []
        right_items = content.get("rightItems") if isinstance(content.get("rightItems"), list) else []
        pairs = solution.get("correctPairs") if isinstance(solution.get("correctPairs"), dict) else {}
        if not pairs:
            warnings.append("Chưa có cặp nối đúng trong tệp gốc — giáo viên cần bổ sung.")
        content_payload = {
            **group_fields,
            "prompt": prompt,
            "leftItems": left_items,
            "rightItems": right_items,
        }
        solution_payload = {"correctPairs": pairs}

    try:
        diff = int(raw.get("difficultyId") or 2)
    except (TypeError, ValueError):
        diff = 2
    diff = max(1, min(3, diff))

    try:
        pts = float(raw.get("points") or 1.0)
    except (TypeError, ValueError):
        pts = 1.0
    pts = max(0.25, min(20.0, pts))

    has_answer = _has_valid_answer(qtype, solution_payload)

    return {
        "orderIndex": index,
        "questionType": qtype,
        "difficultyId": diff,
        "points": pts,
        "hasAnswer": has_answer,
        "contentPayload": content_payload,
        "solutionPayload": solution_payload,
        "warnings": list(dict.fromkeys(warnings)),
    }


async def compile_exam_questions(
    exam_text: str,
    subject_code: str = "TOAN",
    settings: Settings | None = None,
    on_progress: Callable[[int, int, str, int | None], Awaitable[None]] | None = None,
) -> tuple[list[dict[str, Any]], str]:
    """Compile extracted exam text into sanitized LMS question drafts."""
    settings = settings or get_settings()
    answer_key_map, explanation_map = extract_answers_and_explanations(exam_text)
    chunks = split_exam_chunks(exam_text)
    if not chunks:
        return [], "none"

    all_questions: list[dict[str, Any]] = []
    used_provider = "local"
    total_chunks = len(chunks)
    passage_to_gid: dict[str, str] = {}

    for chunk_idx, chunk in enumerate(chunks, start=1):
        if len(all_questions) >= MAX_QUESTIONS:
            break

        start_pct = 15 + int(((chunk_idx - 1) / total_chunks) * 80)
        end_pct = 15 + int((chunk_idx / total_chunks) * 80)

        if on_progress:
            await on_progress(
                chunk_idx,
                total_chunks,
                f"AI đang biên dịch phần {chunk_idx}/{total_chunks} (đã tách {len(all_questions)} câu)…",
                start_pct,
            )

        user_prompt = (
            f"Môn học: {subject_code}\n"
            f"Phần {chunk_idx}/{total_chunks} của đề thi:\n\n"
            f"{chunk}\n\n"
            "Hãy trích xuất toàn bộ câu hỏi trong phần này thành JSON `{\"groups\": [...], \"questions\": [...]}`. "
            "Mỗi đoạn văn dùng chung chỉ viết 1 lần trong `groups` và gắn `groupId` vào các câu hỏi con. "
            "Nếu câu hỏi có 4 đáp án A/B/C/D (kể cả sắp xếp a-b-c-d-e), BẮT BUỘC giữ là MULTIPLE_CHOICE. "
            "CHỈ điền đáp án nếu tệp gốc có sẵn đáp án, tuyệt đối không tự đoán."
        )

        # Smoothly advance progress while waiting for LLM on this chunk
        stop_ticker = asyncio.Event()

        async def ticker() -> None:
            cur_pct = start_pct
            elapsed = 0
            while not stop_ticker.is_set():
                await asyncio.sleep(2.0)
                if stop_ticker.is_set():
                    break
                elapsed += 2
                if cur_pct < end_pct - 2:
                    cur_pct = min(end_pct - 2, cur_pct + 2)
                if on_progress:
                    await on_progress(
                        chunk_idx,
                        total_chunks,
                        f"AI đang biên dịch phần {chunk_idx}/{total_chunks} ({elapsed}s, đã tách {len(all_questions)} câu)…",
                        cur_pct,
                    )

        ticker_task = asyncio.create_task(ticker()) if on_progress else None
        try:
            raw_reply, provider = await complete_chat_text(
                [
                    {"role": "system", "content": COMPILER_SYSTEM_PROMPT},
                    {"role": "user", "content": user_prompt},
                ],
                settings=settings,
                max_tokens=8192,
            )
        finally:
            stop_ticker.set()
            if ticker_task is not None:
                await ticker_task

        used_provider = provider
        parsed_items = _extract_json_array(raw_reply)
        for item in parsed_items:
            if len(all_questions) >= MAX_QUESTIONS:
                break
            sanitized = sanitize_question(
                item,
                index=len(all_questions) + 1,
                answer_key_map=answer_key_map,
                explanation_map=explanation_map,
            )
            if sanitized is not None:
                cp = sanitized.get("contentPayload")
                if isinstance(cp, dict) and cp.get("passage"):
                    p_key = re.sub(r"\s+", " ", str(cp["passage"]).strip().lower())[:160]
                    if p_key not in passage_to_gid:
                        passage_to_gid[p_key] = f"passage-{len(passage_to_gid) + 1}"
                    cp["groupId"] = passage_to_gid[p_key]
                all_questions.append(sanitized)

        if on_progress:
            await on_progress(
                chunk_idx,
                total_chunks,
                f"Đã xong phần {chunk_idx}/{total_chunks} (tổng {len(all_questions)} câu)…",
                end_pct,
            )

    return all_questions, used_provider
