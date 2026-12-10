# Kiểm thử chịu tải (Load Test Benchmark với k6)

Kịch bản [k6_ddia_benchmark.js](./k6_ddia_benchmark.js) được thiết kế để đo đạc hiệu năng và kiểm chứng các cơ chế DDIA dưới tải đồng thời (50–100+ Virtual Users):

1. **Kịch bản `read_spike`:** Giả lập 100 sinh viên mở đồng thời Bản đồ kỹ năng (`/knowledge/graph`) và Đề cương khóa học (`/student/courses/{id}/outline`) để đo hiệu quả **Redis Read-Through Cache** (`p95 < 250ms`).
2. **Kịch bản `exam_concurrency`:** Giả lập sinh viên gửi trùng yêu cầu `startExam` với cùng `X-Idempotency-Key`, xác minh hệ thống trả về cùng `submissionId` mà không tạo lượt thi trùng.
3. **Kịch bản `ai_tutor_burst`:** Giả lập sinh viên hỏi lặp lại câu hỏi tới Trợ giảng AI để đo tỉ lệ trúng **ResponseCache (`X-Cache: HIT`)**, ngưỡng **P95 Tail Latency** và cơ chế **Rate Limiting (`429`)**.

## Cách chạy

1. Khởi động toàn bộ hệ thống bằng Docker Compose:
   ```bash
   docker compose up -d --build
   ```
2. Chạy `k6` (cài tại https://k6.io/ hoặc qua Docker):
   ```bash
   k6 run load-tests/k6_ddia_benchmark.js
   ```
   *(Hoặc truyền biến môi trường tùy chỉnh: `k6 run -e EXAM_ID=902 -e COURSE_ID=904 load-tests/k6_ddia_benchmark.js`)*
