# Nhật ký nâng cấp hệ thống — AI Exam Importer, Kiến trúc Fallback Đa tầng & Hoàn thiện Cổng Giáo viên/Admin

> **Ngày cập nhật:** 22/12/2026  
> **Phạm vi:** `ai-learning` (FastAPI), `be-learning` (Spring Boot 3), `fe-learning` (React + TypeScript + Vite)  
> **Mục đích:** Tài liệu ghi nhận chi tiết các nâng cấp kiến trúc, luồng xử lý AI/OCR và sửa lỗi giao diện phục vụ viết báo cáo đồ án tốt nghiệp.

---

## 1. Tổng quan các hạng mục đã hoàn thiện

1. **Dữ liệu học thuật chuẩn THPT & Đại học (`DemoRichDataSeeder`)**:
   - Chuyển đổi toàn bộ bộ dữ liệu mẫu sang chương trình ôn thi THPT Quốc gia (Toán, Vật lý, Hóa học, Tiếng Anh) kèm 4 tài liệu PDF thực tế (`be-learning/uploads/materials/*.pdf`) và endpoint stream PDF trực tiếp (`MaterialStreamController`) hỗ trợ xem ngay trên trình duyệt.
2. **Tái thiết kế giao diện toàn hệ thống (UI Overhaul — Navy trầm & chuẩn No-Slop UI)**:
   - Chuẩn hóa toàn bộ nhãn tiếng Việt (`labels.ts`), tách biệt rõ các màn hình cho từng vai trò (`Student`, `Teacher`, `Admin`), bổ sung lịch sử làm bài (`StudentSubmissionController`, `StudentExamsPage`) và khắc phục lỗi engine câu hỏi (`OrderingRenderer`, `FillInBlankRenderer`).
3. **Tích hợp AI & Kiến trúc Fallback Đa tầng (`OpenRouter -> Gemini -> Mac Studio Qwen -> Local`)**:
   - Kết nối OpenRouter miễn phí (`nvidia/nemotron-3.5-super-vl:free` và chuỗi fallback model), đồng thời bổ sung `MacQwenProvider` (`qwen3-30b-a3b` chạy qua Tailscale tại `http://100.108.55.115:8000/v1`, tự động lọc thẻ `<think>...</think>`) làm tầng dự phòng cục bộ trước `local`.
4. **Tính năng Nhập đề thi thông minh từ Word / PDF / Ảnh (AI Exam Importer)**:
   - Định tuyến thông minh giữa trích xuất văn bản gốc (`.docx` qua `python-docx`, `.pdf` text qua `PyMuPDF`) và nhận dạng quang học **PaddleOCR + VietOCR** qua mạng Tailscale (`http://100.117.83.71:8005/v1/ocr`) cho PDF scan hoặc ảnh chụp đề thi.
   - Biên dịch tự động sang JSON chuẩn 4 dạng câu hỏi (`MULTIPLE_CHOICE`, `FILL_IN_BLANK`, `ORDERING`, `MATCHING`), bảo toàn công thức toán học LaTeX `$...$` và cho phép giáo viên rà soát trực tiếp (Human-in-the-loop) kèm xem trước KaTeX trước khi xuất bản nguyên đề vào MySQL.
5. **Hoàn thiện Cổng Giáo viên & Cổng Quản trị viên**:
   - Bổ sung màn hình **Chi tiết đề thi & Bảng điểm** (`/teacher/exams/:examId`), **Xem chi tiết từng câu bài làm học sinh** (`/teacher/grading`), **Ngân hàng câu hỏi** (`/teacher/questions`), trang **Hồ sơ cá nhân dùng chung** (`/profile`), khôi phục phiên đăng nhập khi tải lại trang (F5), bộ lọc môn/đề trên trang Phân tích học tập và các bảo vệ an toàn cho Admin (`/admin/users`, `/admin/dashboard`).

---

## 2. Kiến trúc AI Exam Importer & OCR Hybrid Pipeline

### 2.1. Luồng xử lý End-to-End

```text
[Giáo viên tải lên .docx / .pdf / .png / .jpg]
        │
        ▼
[fe-learning: TeacherExamImportPage (/teacher/exams/import)]
        │  multipart/form-data (file, subjectCode, ocrMode)
        ▼
[ai-learning: POST /api/v1/ai/exams/parse-file]
        ├─► (.docx)  ──────────────────────► python-docx (trích xuất đoạn văn & bảng)
        ├─► (.png/.jpg) ───────────────────► PaddleOCR + VietOCR (100.117.83.71:8005/v1/ocr)
        └─► (.pdf) ─► PyMuPDF kiểm tra từng trang:
                        ├─ Đủ ký tự text  ─► lấy text trực tiếp (nhanh, chính xác cao)
                        └─ Trang scan/ít chữ ► render 200 DPI → PaddleOCR + VietOCR
        │
        ▼
[exam_compiler.py: Chia chunk & gọi LLM complete_chat_text()]
        │  Chuỗi Fallback: OpenRouter → Gemini → Mac Studio Qwen (100.108.55.115:8000) → Local
        │  Chuẩn hóa JSON (contentPayload, solutionPayload, warnings, LaTeX $...$)
        ▼
[Bước 2 trên FE: Giáo viên rà soát, sửa đáp án, xem trước KaTeX]
        │
        ▼
[be-learning: POST /api/v1/teacher/exams]
        │  TeacherExamService.createExamWithQuestions() (@Transactional)
        │  Tạo Question + QuestionVersion (v1) + Exam + ExamQuestion
        ▼
[MySQL: Đề thi sẵn sàng cho học sinh thi ngay & giáo viên xem tại /teacher/exams/:examId]
```

### 2.2. Các thành phần mã nguồn chính

| Dịch vụ | Tệp tin | Vai trò |
|---|---|---|
| `ai-learning` | `services/exam_extractor.py` | Trích xuất `.docx`, `.pdf`, ảnh và định tuyến trang scan sang PaddleOCR + VietOCR (`http://100.117.83.71:8005/v1/ocr`). |
| `ai-learning` | `services/exam_compiler.py` | Chia nhỏ văn bản đề thi, gọi LLM sinh JSON chuẩn 4 dạng câu hỏi và gắn cờ cảnh báo (`warnings`) khi thiếu đáp án. |
| `ai-learning` | `services/llm.py` | Bổ sung `MacQwenProvider` (`mac-qwen` tại `http://100.108.55.115:8000/v1`, model `qwen3-30b-a3b`) và `complete_chat_text()`. |
| `ai-learning` | `main.py` | Endpoint `POST /api/v1/ai/exams/parse-file` (giới hạn 15MB, tối đa 20 trang PDF / 50 câu hỏi) và thông tin `ocrService`, `localLlm` tại `/api/v1/health`. |
| `be-learning` | `TeacherExamController.java`, `TeacherExamService.java` | `POST /api/v1/teacher/exams` (lưu trọn gói đề thi + câu hỏi) và `GET /api/v1/teacher/exams/{examId}` (xem chi tiết đề & bảng điểm). |
| `be-learning` | `TeacherOverviewController.java` | `GET /api/v1/teacher/grading/{submissionId}` (chi tiết từng câu bài làm) và `GET /api/v1/teacher/questions` (danh sách ngân hàng câu hỏi). |
| `fe-learning` | `TeacherExamImportPage.tsx` | Giao diện 2 bước tải tệp, rà soát, chọn đáp án đúng (hỗ trợ cả radio 1 đáp án và checkbox nhiều đáp án) và xem trước KaTeX. |
| `fe-learning` | `TeacherExamDetailPage.tsx` | Trang `/teacher/exams/:examId` hiển thị nội dung đề thi chuẩn KaTeX + đáp án và danh sách bài nộp của học sinh. |
| `fe-learning` | `TeacherGradingPage.tsx`, `TeacherQuestionsPage.tsx` | Trang chấm điểm có modal xem chi tiết bài làm từng câu và trang danh sách ngân hàng câu hỏi. |

---

## 3. Các lỗi giao diện & phân quyền đã khắc phục (Teacher & Admin)

- **Mất phiên đăng nhập khi tải lại trang (F5)**: Sửa `isAuthTokens` và `isUser` trong `fe-learning/src/stores/authStore.ts` để chấp nhận trường `refreshToken` rỗng/tùy chọn khi khôi phục từ `localStorage`.
- **Lỗi `/forbidden` & nền menu trong suốt ở góc phải**: Tạo trang `ProfilePage.tsx` tại `/profile` dùng chung cho mọi vai trò đã đăng nhập và cập nhật `AppHeader.tsx`.
- **Lỗi `404` tại `/teacher/questions`**: Xây dựng `TeacherQuestionsPage.tsx` kết nối `GET /api/v1/teacher/questions` và gắn vào sidebar Giáo viên cùng mục **Kết quả & Chấm điểm** (`/teacher/grading`).
- **Lỗi trên trang Phân tích học tập (`/teacher/analytics`)**: Bổ sung bộ chọn **Môn học** và **Bài thi** ngay trên giao diện, xử lý trạng thái đề thi chưa có bài nộp bằng thông báo rõ ràng và bỏ cắt chữ (`truncate`) ở thẻ KPI.
- **An toàn quản trị (`/admin/users`, `/admin/dashboard`)**: Hiển thị số liệu thực tế (tổng tài khoản, số môn học), vô hiệu hóa nút tự khóa trên chính tài khoản `admin` đang đăng nhập, thêm xác nhận khi khóa/mở khóa và thông báo trống khi tìm kiếm.

---

## 4. Kết quả kiểm chứng sau khi hoàn thiện

- **Backend (`be-learning`)**: `mvn package` đạt **293/293** unit & integration tests (`0` failures, `0` errors, `0` skipped).
- **AI Service (`ai-learning`)**: `pytest -q` vượt qua toàn bộ bộ test (bao gồm `tests/test_exam_import.py` và `tests/test_fallback.py`).
- **Frontend (`fe-learning`)**: `npm run typecheck` (`0` lỗi TypeScript) và `npm run test` (**16/16** file test, **172/172** tests passed).
- **Kiểm thử trình duyệt End-to-End (`http://localhost:5173`)**:
  - Đã kiểm thử thực tế luồng nhập đề từ `de_toan_thu.docx` → biên dịch AI 4 câu hỏi → xuất bản (`HTTP 201`) → xem lại nội dung KaTeX tại `/teacher/exams/912`.
  - Kiểm thử toàn bộ 9 hạng mục trên cả 2 cổng `teacher1` và `admin` với `0` console error và `0` lỗi 5xx.
