"""Deterministic rule-based exam parser for structured .docx / text exams.

Eliminates unnecessary LLM calls (0 LLM calls, <50ms) on well-structured exams
such as Vietnamese THPT exams (English reading/cloze/arrangement, Math/Science
MCQ & short-answer), while isolating any ambiguous/malformed question blocks
for surgical LLM fallback.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

# Matches section directives that start a new passage / part
_SECTION_SPLIT_RE = re.compile(
    r"(?=(?:^|\n)\s*(?:\*{0,3}|#{1,3}\s*)(?:"
    r"Read\s+the\s+(?:following\s+)?(?:passage|leaflet|advertisement|announcement|piece\s+of\s+news|article|text)\b"
    r"|Mark\s+the\s+letter\s+A,\s*B,\s*C"
    r"|PHẦN\s+[IVX0-9]+\b"
    r"|Bài\s+đọc\s*\d*"
    r"|(?:Sử\s+dụng|Dựa\s+vào)\s+thông\s+tin\s+(?:cho\s+)?dưới\s+đây\s+để\s+trả\s+lời\s+các\s+câu"
    r"|Đọc\s+đoạn\s+thông\s+tin\s+sau\s+và\s+trả\s+lời\s+các\s+câu"
    r"))",
    flags=re.IGNORECASE,
)

_QUESTION_HEADER_RE = re.compile(
    r"(?=(?:^|\n)\s*\*{0,2}(?:Câu|Question)\s+\d+\s*[\.:])",
    flags=re.IGNORECASE,
)

_QUESTION_PREFIX_RE = re.compile(
    r"^\s*\*{0,2}(?:Câu|Question)\s+(\d+)\s*[\.:]\s*\*{0,2}\s*",
    flags=re.IGNORECASE,
)

# Uppercase A./B./C./D. option markers (never matches lowercase a./b./c./d. ordering items)
_OPTION_MARKER_RE = re.compile(
    r"(?:^|(?<=\s)|(?<=\t))\*{0,2}([A-D])\s*[\.\)]\s*\*{0,2}\s+"
)

_INLINE_ANSWER_RE = re.compile(r"\[ĐÁP\s*ÁN\s*:\s*([A-D])\]", flags=re.IGNORECASE)

_DIRECTIVE_LINE_RE = re.compile(
    r"^\s*(?:\*{0,3}|#{1,3}\s*)(?:"
    r"Read\s+the\s+(?:following\s+)?(?:passage|leaflet|advertisement|announcement|piece\s+of\s+news|article|text)\b"
    r"|Mark\s+the\s+letter\b"
    r"|PHẦN\s+[IVX0-9]+\b"
    r"|Bài\s+đọc\b"
    r"|(?:Sử\s+dụng|Dựa\s+vào)\s+thông\s+tin\s+(?:cho\s+)?dưới\s+đây"
    r"|Đọc\s+đoạn\s+thông\s+tin\s+sau"
    r")",
    flags=re.IGNORECASE,
)


@dataclass
class AmbiguousBlock:
    """A single question block that failed strict deterministic validation."""

    slot_index: int
    source_number: int | None
    raw_text: str
    group_fields: dict[str, str] = field(default_factory=dict)


@dataclass
class RuleParseResult:
    """Result of deterministic rule-based parsing before optional LLM repair."""

    questions: list[dict[str, Any]]
    ambiguous: list[AmbiguousBlock]
    total_detected: int


def _strip_md_wrappers(text: str) -> str:
    return re.sub(r"^\*{1,3}|\*{1,3}$", "", text.strip()).strip()


def _detect_part_mode(section_text: str, current_mode: str) -> str:
    head = section_text[:200].lower()
    if re.search(r"phần\s+iii\b|trả\s+lời\s+ngắn", head):
        return "SHORT_ANSWER"
    if re.search(r"phần\s+ii\b|đúng\s*[-–]?\s*sai", head):
        return "TRUE_FALSE"
    if re.search(r"phần\s+i\b|nhiều\s+phương\s+án|mark\s+the\s+letter|read\s+the\s+following", head):
        return "MCQ"
    return current_mode


def _extract_cloze_sentence(passage: str, q_num: int) -> str | None:
    """Extract the sentence containing `({q_num}) ______` from a shared cloze passage."""
    marker = re.search(rf"\(\s*{q_num}\s*\)", passage)
    if not marker:
        return None
    pos = marker.start()
    # Find enclosing line/paragraph first
    line_start = passage.rfind("\n", 0, pos) + 1
    line_end = passage.find("\n", pos)
    if line_end == -1:
        line_end = len(passage)
    para = passage[line_start:line_end].strip()
    if len(para) <= 320:
        return para
    # Narrow to sentence boundaries around the blank
    rel = pos - line_start
    sent_start = max(para.rfind(". ", 0, rel), para.rfind("? ", 0, rel), para.rfind("! ", 0, rel))
    sent_start = 0 if sent_start == -1 else sent_start + 2
    sent_end_candidates = [
        idx for idx in (para.find(". ", rel), para.find("? ", rel), para.find("! ", rel)) if idx != -1
    ]
    sent_end = min(sent_end_candidates) + 1 if sent_end_candidates else len(para)
    return para[sent_start:sent_end].strip()


def _split_prompt_and_options(body: str) -> tuple[str, list[dict[str, str]]]:
    """Split a question body into `(prompt, [{id, text}, ...])` for A/B/C/D options."""
    # Find all candidate uppercase A./B./C./D. markers
    matches = list(_OPTION_MARKER_RE.finditer(body))
    if not matches:
        return body.strip(), []

    # Locate the last valid ascending sequence starting with 'A' (e.g. A, B, C, D)
    best_seq: list[re.Match[str]] = []
    for i, m in enumerate(matches):
        if m.group(1) != "A":
            continue
        seq = [m]
        expected_next = ["B", "C", "D"]
        exp_idx = 0
        for j in range(i + 1, len(matches)):
            if exp_idx >= len(expected_next):
                break
            if matches[j].group(1) == expected_next[exp_idx]:
                seq.append(matches[j])
                exp_idx += 1
        if len(seq) >= 2 and len(seq) >= len(best_seq):
            best_seq = seq

    if len(best_seq) < 2:
        return body.strip(), []

    prompt = body[: best_seq[0].start()].strip()
    options: list[dict[str, str]] = []
    for k, m in enumerate(best_seq):
        opt_id = m.group(1).lower()
        start = m.end()
        end = best_seq[k + 1].start() if k + 1 < len(best_seq) else len(body)
        opt_text = body[start:end].strip()
        # Clean stray unmatched bold markers left from "**B. **"
        opt_text = re.sub(r"^\*{2}\s*|\s*\*{2}$", "", opt_text).strip() if opt_text.count("**") % 2 == 1 else opt_text
        opt_text = _INLINE_ANSWER_RE.sub("", opt_text).strip()
        if opt_text:
            options.append({"id": opt_id, "text": opt_text})

    return prompt, options


def _extract_passage_group(
    preamble: str,
    group_index: int,
    q_numbers: list[int],
) -> dict[str, str]:
    """Build shared group metadata if `preamble` contains a real reading/cloze passage."""
    lines = [ln.strip() for ln in preamble.splitlines() if ln.strip()]
    if not lines:
        return {}

    instruction_lines: list[str] = []
    passage_lines: list[str] = []
    in_passage = False

    for ln in lines:
        if not in_passage and (
            _DIRECTIVE_LINE_RE.match(ln)
            or re.match(
                r"^(?:Họ(?:,\s*|\s+)và\s+tên|SBD|Số\s+báo\s+danh|Mã\s+đề|Thời\s+gian|Cho\s+biết\s+nguyên\s+tử\s+khối|Các\s+kí\s+hiệu|Thể\s+tích\s+khí\s+đều\s+đo)",
                ln,
                re.IGNORECASE,
            )
        ):
            if _DIRECTIVE_LINE_RE.match(ln):
                instruction_lines.append(_strip_md_wrappers(ln))
            continue
        in_passage = True
        passage_lines.append(ln)

    passage = "\n\n".join(passage_lines).strip()
    # Only treat as a shared reading passage if there is substantial passage prose (>= 120 chars)
    if len(passage) < 120:
        return {}

    instruction = " ".join(instruction_lines).strip()
    if q_numbers:
        q_range = f" (Câu {q_numbers[0]}–{q_numbers[-1]})" if len(q_numbers) > 1 else f" (Câu {q_numbers[0]})"
    else:
        q_range = ""

    is_info_group = bool(re.search(r"thông\s+tin", instruction, flags=re.IGNORECASE))
    title_prefix = "Dữ kiện chung" if is_info_group else "Bài đọc"

    return {
        "groupId": f"passage-{group_index}",
        "groupTitle": f"{title_prefix} {group_index}{q_range}",
        "instruction": instruction,
        "passage": passage,
    }


def parse_exam_by_rules(
    body_text: str,
    answer_key_map: dict[int, str] | None = None,
    explanation_map: dict[int, str] | None = None,
    tf_answer_map: dict[int, list[str]] | None = None,
    short_answer_map: dict[int, str] | None = None,
    tf_explanation_map: dict[int, str] | None = None,
    short_explanation_map: dict[int, str] | None = None,
) -> RuleParseResult:
    """Deterministically parse structured exam body into raw question dicts + ambiguous blocks.

    Note: `body_text` should already have its trailing answer-key section stripped.
    """
    normalized = re.sub(r"\n---\s*Trang\s+\d+\s*---\n", "\n", body_text.replace("\r\n", "\n")).strip()
    if not normalized:
        return RuleParseResult(questions=[], ambiguous=[], total_detected=0)

    sections = [s.strip() for s in _SECTION_SPLIT_RE.split(normalized) if s.strip()]
    if not sections:
        sections = [normalized]

    parsed_questions: list[dict[str, Any]] = []
    ambiguous_blocks: list[AmbiguousBlock] = []
    total_detected = 0
    group_counter = 0
    part_mode = "MCQ"

    for sec in sections:
        part_mode = _detect_part_mode(sec, part_mode)
        q_blocks = [b.strip() for b in _QUESTION_HEADER_RE.split(sec) if b.strip()]
        if not q_blocks:
            continue

        first_is_q = bool(_QUESTION_PREFIX_RE.match(q_blocks[0]))
        preamble = "" if first_is_q else q_blocks[0]
        raw_q_blocks = q_blocks if first_is_q else q_blocks[1:]
        if not raw_q_blocks:
            continue

        # Pre-scan question numbers in this section for groupTitle range
        sec_q_nums: list[int] = []
        for qb in raw_q_blocks:
            m_num = _QUESTION_PREFIX_RE.match(qb)
            if m_num:
                sec_q_nums.append(int(m_num.group(1)))

        group_fields: dict[str, str] = {}
        if preamble and part_mode == "MCQ":
            candidate = _extract_passage_group(preamble, group_counter + 1, sec_q_nums)
            if candidate:
                group_counter += 1
                group_fields = candidate

        for qb in raw_q_blocks:
            m_num = _QUESTION_PREFIX_RE.match(qb)
            if not m_num:
                continue
            total_detected += 1
            source_num = int(m_num.group(1))
            slot_index = total_detected
            body = qb[m_num.end() :].strip()

            # Extract any inline [ĐÁP ÁN: X] marker
            inline_ans_match = _INLINE_ANSWER_RE.search(body)
            inline_ans = inline_ans_match.group(1).lower() if inline_ans_match else None
            body_clean = _INLINE_ANSWER_RE.sub("", body).strip()

            if part_mode == "SHORT_ANSWER":
                if len(body_clean) >= 8:
                    short_ans = (
                        [short_answer_map[source_num]]
                        if short_answer_map and source_num in short_answer_map
                        else []
                    )
                    short_sol: dict[str, Any] = {"acceptedAnswers": {"b1": short_ans}}
                    if short_explanation_map and source_num in short_explanation_map:
                        short_sol["gradingNote"] = short_explanation_map[source_num]
                    parsed_questions.append(
                        {
                            "_slot": slot_index,
                            "sourceNumber": source_num,
                            "questionType": "FILL_IN_BLANK",
                            "difficultyId": 2,
                            "points": 1.0,
                            "contentPayload": {
                                **group_fields,
                                "prompt": body_clean,
                                "blanks": [{"id": "b1", "hint": "Nhập đáp án"}],
                            },
                            "solutionPayload": short_sol,
                            "warnings": [],
                        }
                    )
                else:
                    ambiguous_blocks.append(
                        AmbiguousBlock(slot_index, source_num, qb, group_fields)
                    )
                continue

            if part_mode == "TRUE_FALSE":
                tf_matches = list(
                    re.finditer(r"(?:^|\n)\s*\*{0,2}([a-d])\)\s*\*{0,2}\s*", body_clean, flags=re.IGNORECASE)
                )
                if len(tf_matches) == 4:
                    tf_stem = body_clean[: tf_matches[0].start()].strip()
                    tf_opts: list[dict[str, str]] = []
                    for k, tm in enumerate(tf_matches):
                        lid = tm.group(1).lower()
                        start = tm.end()
                        end = tf_matches[k + 1].start() if k + 1 < len(tf_matches) else len(body_clean)
                        ltxt = body_clean[start:end].strip()
                        if ltxt.count("**") % 2 == 1:
                            ltxt = re.sub(r"^\*{2}\s*|\s*\*{2}$", "", ltxt).strip()
                        tf_opts.append({"id": lid, "text": ltxt})
                    tf_correct = (
                        tf_answer_map[source_num]
                        if tf_answer_map and source_num in tf_answer_map
                        else []
                    )
                    tf_sol: dict[str, Any] = {"correctOptionIds": tf_correct}
                    if tf_explanation_map and source_num in tf_explanation_map:
                        tf_sol["gradingNote"] = tf_explanation_map[source_num]
                    parsed_questions.append(
                        {
                            "_slot": slot_index,
                            "sourceNumber": source_num,
                            "questionType": "MULTIPLE_CHOICE",
                            "difficultyId": 2,
                            "points": 1.0,
                            "contentPayload": {
                                **group_fields,
                                "prompt": tf_stem or "Chọn các mệnh đề ĐÚNG:",
                                "options": tf_opts,
                                "allowMultiple": True,
                            },
                            "solutionPayload": tf_sol,
                            "warnings": [],
                        }
                    )
                else:
                    ambiguous_blocks.append(
                        AmbiguousBlock(slot_index, source_num, qb, group_fields)
                    )
                continue

            # Standard MCQ extraction
            prompt, options = _split_prompt_and_options(body_clean)
            if not prompt and group_fields.get("passage"):
                cloze_sent = _extract_cloze_sentence(group_fields["passage"], source_num)
                prompt = cloze_sent or f"Chọn phương án thích hợp cho chỗ trống ({source_num}) trong đoạn văn."

            if prompt and 2 <= len(options) <= 6:
                correct_ids: list[str] = []
                valid_ids = {o["id"] for o in options}
                if inline_ans and inline_ans in valid_ids:
                    correct_ids = [inline_ans]
                elif answer_key_map and source_num in answer_key_map and answer_key_map[source_num] in valid_ids:
                    correct_ids = [answer_key_map[source_num]]

                sol: dict[str, Any] = {"correctOptionIds": correct_ids}
                if explanation_map and source_num in explanation_map:
                    sol["gradingNote"] = explanation_map[source_num]

                parsed_questions.append(
                    {
                        "_slot": slot_index,
                        "sourceNumber": source_num,
                        "questionType": "MULTIPLE_CHOICE",
                        "difficultyId": 2,
                        "points": 1.0,
                        "contentPayload": {
                            **group_fields,
                            "prompt": prompt,
                            "options": options,
                            "allowMultiple": False,
                        },
                        "solutionPayload": sol,
                        "warnings": [],
                    }
                )
            else:
                ambiguous_blocks.append(
                    AmbiguousBlock(slot_index, source_num, qb, group_fields)
                )

    return RuleParseResult(
        questions=parsed_questions,
        ambiguous=ambiguous_blocks,
        total_detected=total_detected,
    )
