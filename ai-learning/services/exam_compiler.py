"""Compiles extracted exam text into structured LMS question JSON via LLM."""

from __future__ import annotations

import json
import re
from typing import Any

from .config import Settings, get_settings
from .llm import complete_chat_text

MAX_QUESTIONS = 50
CHUNK_CHAR_LIMIT = 6000

COMPILER_SYSTEM_PROMPT = """Bạn là công cụ biên dịch đề thi THPT Quốc gia sang định dạng JSON chuẩn của hệ thống LMS.

Hãy phân tích đoạn văn bản đề thi được cung cấp và trích xuất tất cả câu hỏi thành một JSON array hợp lệ (KHÔNG thêm giải thích ngoài JSON).

Quy tắc định dạng cho từng phần tử trong JSON array:
1. Chỉ dùng 1 trong 4 giá trị `questionType`:
   - `"MULTIPLE_CHOICE"`:
     `contentPayload`: `{"prompt": "...", "options": [{"id": "a", "text": "..."}, {"id": "b", "text": "..."}, ...], "allowMultiple": false}`
     `solutionPayload`: `{"correctOptionIds": ["a"]}` (nếu đề không kèm đáp án, để `[]`)
   - `"FILL_IN_BLANK"`:
     `contentPayload`: `{"prompt": "Câu hỏi có chỗ trống {{b1}}", "blanks": [{"id": "b1", "hint": "Nhập đáp án"}]}`
     `solutionPayload`: `{"acceptedAnswers": {"b1": ["đáp án đúng"]}}` (nếu chưa có đáp án, để `{"b1": []}`)
   - `"ORDERING"`:
     `contentPayload`: `{"prompt": "...", "items": [{"id": "s1", "text": "..."}, ...]}`
     `solutionPayload`: `{"correctOrder": ["s1", ...]}`
   - `"MATCHING"`:
     `contentPayload`: `{"prompt": "...", "leftItems": [{"id": "l1", "text": "..."}], "rightItems": [{"id": "r1", "text": "..."}]}`
     `solutionPayload`: `{"correctPairs": {"l1": "r1"}}`
2. Trường bổ sung bắt buộc cho mỗi câu:
   - `difficultyId`: số nguyên `1` (Dễ), `2` (Trung bình), hoặc `3` (Khó).
   - `points`: số thực (mặc định `1.0` hoặc `2.0`).
   - `warnings`: mảng string cảnh báo nếu thiếu đáp án hoặc công thức cần giáo viên kiểm tra lại.
3. Chuyển các công thức Toán/Lý/Hóa sang LaTeX chuẩn KaTeX (`$...$`), giữ nguyên tiếng Việt có dấu.
4. Trả về DUY NHẤT một JSON array `[ ... ]` (hoặc `{"questions": [ ... ]}`).
"""


def split_exam_chunks(text: str, max_chars: int = CHUNK_CHAR_LIMIT) -> list[str]:
    """Split long exam text along question boundaries ('Câu N') when possible."""
    cleaned = text.strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    blocks = re.split(r"(?=(?:^|\n)\s*(?:Câu|Question)\s+\d+[\.:])", cleaned, flags=re.IGNORECASE)
    chunks: list[str] = []
    current = ""
    for block in blocks:
        if not block.strip():
            continue
        if len(current) + len(block) <= max_chars:
            current += ("\n" if current else "") + block.strip()
        else:
            if current:
                chunks.append(current)
            if len(block) <= max_chars:
                current = block.strip()
            else:
                # Hard slice oversized block
                for i in range(0, len(block), max_chars):
                    chunks.append(block[i : i + max_chars])
                current = ""
    if current:
        chunks.append(current)
    return chunks


def _extract_json_array(raw_text: str) -> list[dict[str, Any]]:
    cleaned = raw_text.strip()
    # Strip markdown fences if present
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        # Try locating the outermost JSON array
        start = cleaned.find("[")
        end = cleaned.rfind("]")
        if start == -1 or end <= start:
            return []
        try:
            parsed = json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError:
            return []

    if isinstance(parsed, dict) and isinstance(parsed.get("questions"), list):
        return [item for item in parsed["questions"] if isinstance(item, dict)]
    if isinstance(parsed, list):
        return [item for item in parsed if isinstance(item, dict)]
    return []


def sanitize_question(raw: dict[str, Any], index: int) -> dict[str, Any] | None:
    """Normalize a compiler-emitted question to match backend CreateQuestionRequest."""
    qtype = str(raw.get("questionType") or "MULTIPLE_CHOICE").strip().upper()
    if qtype not in {"MULTIPLE_CHOICE", "FILL_IN_BLANK", "ORDERING", "MATCHING"}:
        qtype = "MULTIPLE_CHOICE"

    content = raw.get("contentPayload")
    if not isinstance(content, dict):
        return None
    prompt = str(content.get("prompt") or "").strip()
    if not prompt:
        return None

    solution = raw.get("solutionPayload")
    if not isinstance(solution, dict):
        solution = {}

    warnings: list[str] = [
        str(w) for w in (raw.get("warnings") or []) if isinstance(w, str) and w.strip()
    ]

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
        if not correct_ids:
            warnings.append("Chưa xác định được đáp án đúng.")
        content_payload: dict[str, Any] = {
            "prompt": prompt,
            "options": options,
            "allowMultiple": bool(content.get("allowMultiple", len(correct_ids) > 1)),
        }
        solution_payload: dict[str, Any] = {"correctOptionIds": correct_ids}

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
            warnings.append("Chưa có đáp án điền khuyết mẫu.")
        content_payload = {"prompt": prompt, "blanks": blanks}
        solution_payload = {"acceptedAnswers": accepted}

    elif qtype == "ORDERING":
        items = content.get("items") if isinstance(content.get("items"), list) else []
        order = solution.get("correctOrder") if isinstance(solution.get("correctOrder"), list) else []
        if not order and items:
            order = [str(it.get("id")) for it in items if isinstance(it, dict) and it.get("id")]
            warnings.append("Đang tạm dùng thứ tự mặc định làm đáp án đúng; vui lòng kiểm tra.")
        content_payload = {"prompt": prompt, "items": items}
        solution_payload = {"correctOrder": order}

    else:  # MATCHING
        left_items = content.get("leftItems") if isinstance(content.get("leftItems"), list) else []
        right_items = content.get("rightItems") if isinstance(content.get("rightItems"), list) else []
        pairs = solution.get("correctPairs") if isinstance(solution.get("correctPairs"), dict) else {}
        if not pairs:
            warnings.append("Chưa có cặp nối đúng.")
        content_payload = {"prompt": prompt, "leftItems": left_items, "rightItems": right_items}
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

    return {
        "orderIndex": index,
        "questionType": qtype,
        "difficultyId": diff,
        "points": pts,
        "contentPayload": content_payload,
        "solutionPayload": solution_payload,
        "warnings": list(dict.fromkeys(warnings)),
    }


async def compile_exam_questions(
    extracted_text: str,
    subject_code: str = "TOAN",
    settings: Settings | None = None,
) -> tuple[list[dict[str, Any]], str]:
    """Compile extracted exam text into structured LMS questions via OpenRouter/Mac Qwen."""
    settings = settings or get_settings()
    chunks = split_exam_chunks(extracted_text)
    if not chunks:
        return [], "none"

    all_questions: list[dict[str, Any]] = []
    used_provider = ""

    for chunk_idx, chunk in enumerate(chunks, start=1):
        if len(all_questions) >= MAX_QUESTIONS:
            break
        user_msg = (
            f"Môn học: {subject_code}. Đoạn văn bản phần {chunk_idx}/{len(chunks)}:\n\n{chunk}"
        )
        raw_reply, provider_label = await complete_chat_text(
            [
                {"role": "system", "content": COMPILER_SYSTEM_PROMPT},
                {"role": "user", "content": user_msg},
            ],
            settings=settings,
            max_tokens=4096,
        )
        used_provider = provider_label
        parsed_items = _extract_json_array(raw_reply)
        for item in parsed_items:
            if len(all_questions) >= MAX_QUESTIONS:
                break
            sanitized = sanitize_question(item, len(all_questions) + 1)
            if sanitized is not None:
                all_questions.append(sanitized)

    return all_questions, used_provider
