# TỪ ĐIỂN DỮ LIỆU & THIẾT KẾ CƠ SỞ DỮ LIỆU (MYSQL 8.0)

> **Cơ sở dữ liệu:** `adaptive_learning_db` (`InnoDB`, `utf8mb4_unicode_ci`)
> **Tổng số bảng:** **25 bảng** (**21 bảng nghiệp vụ** trong bộ ERD + **4 bảng hạ tầng DDIA** từ Flyway `V4` & `V5`).

---

## 1. Tổng quan 5 phân hệ dữ liệu

| Phân hệ | Số bảng | Danh sách bảng |
| :--- | :---: | :--- |
| **1. Xác thực & Phân quyền** | 4 | `users`, `roles`, `user_roles`, `refresh_tokens` |
| **2. Khóa học & Học liệu** | 7 | `subjects`, `courses`, `chapters`, `lessons`, `materials`, `learning_progress`, `lesson_knowledge_nodes` |
| **3. Đồ thị Kiến thức & Ngân hàng Câu hỏi** | 6 | `knowledge_nodes`, `knowledge_prerequisites`, `knowledge_node_mastery`, `difficulty_levels`, `questions`, `question_versions` |
| **4. Thi trực tuyến & Chấm điểm** | 4 | `exams`, `exam_questions`, `exam_submissions`, `submission_answers` |
| **5. Độ tin cậy & Dữ liệu dẫn xuất (DDIA `V4`–`V5`)** | 4 | `idempotency_records`, `outbox_events`, `processed_events`, `exam_analytics_summary` |

---

## 2. Chi tiết cấu trúc 25 bảng dữ liệu

> **Ghi chú:** Ngoài 25 bảng nghiệp vụ và hạ tầng DDIA được đặc tả dưới đây, MySQL còn có bảng hệ thống `flyway_schema_history` do Flyway tự quản lý (tổng 26 bảng vật lý trong `adaptive_learning_db`).

### Phân hệ 1: Xác thực & Phân quyền

#### 2.1. Bảng `users` (Người dùng)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `user_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh người dùng |
| `username` | `VARCHAR(50)` | `UQ`, `NN` | — | Tên đăng nhập duy nhất |
| `email` | `VARCHAR(100)` | `UQ`, `NN` | — | Địa chỉ email duy nhất |
| `password_hash` | `VARCHAR(255)` | `NN` | — | Chuỗi băm mật khẩu (BCrypt) |
| `full_name` | `VARCHAR(100)` | `NN` | — | Họ và tên hiển thị |
| `avatar_url` | `VARCHAR(500)` | `NULL` | `NULL` | Đường dẫn ảnh đại diện |
| `is_active` | `TINYINT(1)` | `NN` | `1` | Trạng thái cho phép đăng nhập (`1`: hoạt động, `0`: khóa) |
| `is_deleted` | `TINYINT(1)` | `NN` | `0` | Cờ xóa mềm để bảo toàn lịch sử |
| `deleted_at` | `DATETIME` | `NULL` | `NULL` | Thời điểm xóa mềm |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm tạo tài khoản |
| `updated_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm cập nhật gần nhất |

#### 2.2. Bảng `roles` (Vai trò hệ thống)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `role_id` | `INT` | `PK`, `AI`, `NN` | — | Mã định danh vai trò |
| `role_code` | `VARCHAR(30)` | `UQ`, `NN` | — | Mã vai trò (`ROLE_ADMIN`, `ROLE_TEACHER`, `ROLE_STUDENT`) |
| `role_name` | `VARCHAR(100)` | `NN` | — | Tên hiển thị tiếng Việt của vai trò |

#### 2.3. Bảng `user_roles` (Phân vai trò người dùng — bảng nối N:M)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `user_id` | `BIGINT` | `PK`, `FK → users.user_id`, `NN` | — | Mã người dùng |
| `role_id` | `INT` | `PK`, `FK → roles.role_id`, `NN` | — | Mã vai trò được gán |
| `assigned_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm phân vai trò |

#### 2.4. Bảng `refresh_tokens` (Phiên gia hạn đăng nhập)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `token_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh phiên gia hạn |
| `user_id` | `BIGINT` | `FK → users.user_id`, `NN` | — | Chủ sở hữu phiên |
| `token` | `VARCHAR(255)` | `UQ`, `NN` | — | Mã băm SHA-256 của Refresh Token |
| `expiry_date` | `DATETIME` | `NN` | — | Thời điểm hết hạn (7 ngày) |
| `revoked` | `TINYINT(1)` | `NN` | `0` | Cờ thu hồi phiên (`1`: đã thu hồi/xoay vòng) |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm cấp phát |

---

### Phân hệ 2: Khóa học & Học liệu

#### 2.5. Bảng `subjects` (Môn học)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `subject_id` | `INT` | `PK`, `AI`, `NN` | — | Mã định danh môn học |
| `subject_code` | `VARCHAR(30)` | `UQ`, `NN` | — | Mã môn học (ví dụ `TOAN`, `NGUVAN`, `ANH`, `VATLY`, `HOA`, `SINH`, `LICHSU`, `DIALI`, `GDKTPL`) |
| `subject_name` | `VARCHAR(150)` | `NN` | — | Tên môn học |
| `description` | `TEXT` | `NULL` | `NULL` | Mô tả đề cương môn học |

#### 2.6. Bảng `courses` (Khóa học)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `course_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh khóa học |
| `subject_id` | `INT` | `FK → subjects.subject_id`, `NN` | — | Môn học mà khóa học trực thuộc |
| `teacher_id` | `BIGINT` | `FK → users.user_id`, `NN` | — | Giảng viên phụ trách khóa học |
| `title` | `VARCHAR(200)` | `NN` | — | Tiêu đề khóa học |
| `description` | `TEXT` | `NULL` | `NULL` | Mô tả chi tiết khóa học |
| `thumbnail_url` | `VARCHAR(500)` | `NULL` | `NULL` | Đường dẫn ảnh đại diện khóa học |
| `is_published` | `TINYINT(1)` | `NN` | `0` | Trạng thái xuất bản cho sinh viên |
| `is_deleted` | `TINYINT(1)` | `NN` | `0` | Cờ xóa mềm |
| `deleted_at` | `DATETIME` | `NULL` | `NULL` | Thời điểm xóa mềm |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm tạo |
| `updated_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm cập nhật gần nhất |

#### 2.7. Bảng `chapters` (Chương học)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `chapter_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh chương |
| `course_id` | `BIGINT` | `FK → courses.course_id`, `NN` | — | Khóa học chứa chương |
| `title` | `VARCHAR(200)` | `NN` | — | Tên chương |
| `order_index` | `INT` | `NN` | — | Thứ tự sắp xếp trong khóa học |
| `is_deleted` | `TINYINT(1)` | `NN` | `0` | Cờ xóa mềm |

#### 2.8. Bảng `lessons` (Bài học)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `lesson_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh bài học |
| `chapter_id` | `BIGINT` | `FK → chapters.chapter_id`, `NN` | — | Chương chứa bài học |
| `title` | `VARCHAR(200)` | `NN` | — | Tên bài học |
| `order_index` | `INT` | `NN` | — | Thứ tự bài học trong chương |
| `is_deleted` | `TINYINT(1)` | `NN` | `0` | Cờ xóa mềm |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm tạo |

#### 2.9. Bảng `materials` (Học liệu đính kèm bài học)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `material_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh học liệu |
| `lesson_id` | `BIGINT` | `FK → lessons.lesson_id`, `NN` | — | Bài học chứa học liệu |
| `material_type` | `VARCHAR(20)` | `NN` | — | Loại học liệu (`PDF`, `VIDEO`, `SLIDES`, `DOCUMENT`) |
| `title` | `VARCHAR(200)` | `NN` | `''` | Tiêu đề học liệu |
| `file_url` | `VARCHAR(500)` | `NULL` | `NULL` | Đường dẫn tập tin PDF / Video / Slide |
| `duration_seconds` | `INT` | `NULL` | `NULL` | Thời lượng video (giây) |
| `total_slides` | `INT` | `NULL` | `NULL` | Tổng số trang/slide |
| `text_content` | `LONGTEXT` | `NULL` | `NULL` | Nội dung văn bản trích xuất hoặc bài đọc trực tiếp |
| `is_indexed_for_ai` | `TINYINT(1)` | `NN` | `0` | Đánh dấu đã được lập chỉ mục cho Trợ giảng AI |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm tải lên |

#### 2.10. Bảng `learning_progress` (Tiến độ học bài của sinh viên)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `student_id` | `BIGINT` | `PK`, `FK → users.user_id`, `NN` | — | Mã sinh viên |
| `lesson_id` | `BIGINT` | `PK`, `FK → lessons.lesson_id`, `NN` | — | Mã bài học |
| `is_completed` | `TINYINT(1)` | `NN` | `0` | Đã hoàn thành bài học hay chưa |
| `last_watched_seconds` | `INT` | `NN` | `0` | Thời điểm dừng video gần nhất (giây) |
| `updated_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm ghi nhận tiến độ gần nhất |

#### 2.11. Bảng `lesson_knowledge_nodes` (Liên kết Bài học – Nút kiến thức, N:M)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `lesson_id` | `BIGINT` | `PK`, `FK → lessons.lesson_id`, `NN` | — | Mã bài học |
| `node_id` | `BIGINT` | `PK`, `FK → knowledge_nodes.node_id`, `NN` | — | Mã nút kiến thức được giảng dạy |

---

### Phân hệ 3: Đồ thị Kiến thức & Ngân hàng Câu hỏi

#### 2.12. Bảng `knowledge_nodes` (Nút kiến thức / Kỹ năng)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `node_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh nút kiến thức |
| `subject_id` | `INT` | `FK → subjects.subject_id`, `NN` | — | Môn học sở hữu đồ thị kiến thức |
| `node_name` | `VARCHAR(150)` | `NN` | — | Tên đơn vị kiến thức / kỹ năng |
| `description` | `TEXT` | `NULL` | `NULL` | Mô tả chuẩn đầu ra của kỹ năng |

#### 2.13. Bảng `knowledge_prerequisites` (Quan hệ tiên quyết giữa các nút kiến thức — DAG)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `prerequisite_node_id` | `BIGINT` | `PK`, `FK → knowledge_nodes.node_id`, `NN` | — | Nút kiến thức cần học trước |
| `dependent_node_id` | `BIGINT` | `PK`, `FK → knowledge_nodes.node_id`, `NN` | — | Nút kiến thức phụ thuộc (học sau) |

#### 2.14. Bảng `knowledge_node_mastery` (Mức độ thành thạo kiến thức theo sinh viên)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `student_id` | `BIGINT` | `PK`, `FK → users.user_id`, `NN` | — | Mã sinh viên |
| `node_id` | `BIGINT` | `PK`, `FK → knowledge_nodes.node_id`, `NN` | — | Mã nút kiến thức |
| `mastery_score` | `INT` | `NN` | `0` | Điểm thành thạo `0..100` (`>= 80` là đã thành thạo) |
| `attempts` | `INT` | `NN` | `0` | Số lượt đánh giá đã ghi nhận trên nút này |
| `updated_at` | `DATETIME(6)` | `NN` | `CURRENT_TIMESTAMP(6)` | Thời điểm cập nhật điểm thành thạo |

#### 2.15. Bảng `difficulty_levels` (Mức độ khó câu hỏi)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `difficulty_id` | `INT` | `PK`, `AI`, `NN` | — | Mã định danh mức độ khó |
| `level_code` | `VARCHAR(20)` | `UQ`, `NN` | — | Mã chuẩn (`EASY`, `MEDIUM`, `HARD`) |
| `level_name` | `VARCHAR(50)` | `NN` | `'Không xác định'` | Nhãn hiển thị tiếng Việt (`Dễ`, `Trung bình`, `Khó`) |

#### 2.16. Bảng `questions` (Ngân hàng câu hỏi — định danh logic)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `question_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh câu hỏi |
| `node_id` | `BIGINT` | `FK → knowledge_nodes.node_id`, `NN` | — | Nút kiến thức mà câu hỏi kiểm tra |
| `author_id` | `BIGINT` | `FK → users.user_id`, `NN` | — | Giảng viên biên soạn câu hỏi |
| `difficulty_id` | `INT` | `FK → difficulty_levels.difficulty_id`, `NN` | — | Mức độ khó câu hỏi |
| `question_type` | `VARCHAR(30)` | `NN` | — | Loại câu hỏi chuẩn hóa (`MULTIPLE_CHOICE`, `FILL_IN_BLANK`, `ORDERING`, `MATCHING`) |
| `is_deleted` | `TINYINT(1)` | `NN` | `0` | Cờ xóa mềm |
| `deleted_at` | `DATETIME` | `NULL` | `NULL` | Thời điểm xóa mềm |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm khởi tạo |

#### 2.17. Bảng `question_versions` (Phiên bản bất biến của câu hỏi)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `version_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh phiên bản câu hỏi |
| `question_id` | `BIGINT` | `FK → questions.question_id`, `NN` | — | Câu hỏi cha |
| `version_number` | `INT` | `NN` | — | Số thứ tự phiên bản tăng tiến (`1, 2, 3, ...`) |
| `content_payload` | `JSON` | `NN` | — | Nội dung đề bài hiển thị cho sinh viên (tách riêng đáp án) |
| `solution_payload` | `JSON` | `NN` | — | Đáp án đúng và lời giải chi tiết dùng để chấm điểm |
| `is_active` | `TINYINT(1)` | `NN` | `1` | Đánh dấu phiên bản hiện hành (chỉ 1 bản hoạt động mỗi câu hỏi) |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm phát hành phiên bản |

---

### Phân hệ 4: Thi trực tuyến & Chấm điểm

#### 2.18. Bảng `exams` (Đề thi / Bài kiểm tra)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `exam_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh đề thi |
| `course_id` | `BIGINT` | `FK → courses.course_id`, `NN` | — | Khóa học chứa bài thi |
| `title` | `VARCHAR(200)` | `NN` | — | Tên bài kiểm tra / đề thi |
| `duration_minutes` | `INT` | `NN` | — | Thời lượng làm bài (phút) |
| `max_attempts` | `INT` | `NN` | `1` | Số lượt làm bài tối đa mỗi sinh viên |
| `is_published` | `TINYINT(1)` | `NN` | `0` | Trạng thái mở thi cho sinh viên |
| `is_deleted` | `TINYINT(1)` | `NN` | `0` | Cờ xóa mềm |
| `deleted_at` | `DATETIME` | `NULL` | `NULL` | Thời điểm xóa mềm |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm tạo đề thi |

#### 2.19. Bảng `exam_questions` (Cấu trúc câu hỏi trong đề thi — gắn cố định phiên bản)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `exam_id` | `BIGINT` | `PK`, `FK → exams.exam_id`, `NN` | — | Mã đề thi |
| `version_id` | `BIGINT` | `PK`, `FK → question_versions.version_id`, `NN` | — | Phiên bản câu hỏi cụ thể được đóng băng vào đề |
| `points` | `DECIMAL(4,2)` | `NN` | `1.00` | Điểm tối đa của câu hỏi trong đề |
| `order_index` | `INT` | `NN` | — | Thứ tự hiển thị câu hỏi |

#### 2.20. Bảng `exam_submissions` (Lượt làm bài thi của sinh viên)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `submission_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh lượt thi |
| `exam_id` | `BIGINT` | `FK → exams.exam_id`, `NN` | — | Bài thi được thực hiện |
| `student_id` | `BIGINT` | `FK → users.user_id`, `NN` | — | Sinh viên làm bài |
| `started_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm bắt đầu (mốc tính hạn nộp theo máy chủ) |
| `submitted_at` | `DATETIME` | `NULL` | `NULL` | Thời điểm nộp bài (`NULL` nghĩa là đang làm bài) |
| `tab_switch_count` | `INT` | `NN` | `0` | Số lần rời màn hình / chuyển tab được ghi nhận |

#### 2.21. Bảng `submission_answers` (Chi tiết bài làm & kết quả chấm từng câu)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `submission_id` | `BIGINT` | `PK`, `FK → exam_submissions.submission_id`, `NN` | — | Mã lượt làm bài |
| `version_id` | `BIGINT` | `PK`, `FK → question_versions.version_id`, `NN` | — | Phiên bản câu hỏi được trả lời |
| `student_response` | `JSON` | `NN` | — | Dữ liệu câu trả lời của sinh viên theo loại câu hỏi |
| `earned_points` | `DECIMAL(4,2)` | `NN` | `0.00` | Số điểm đạt được sau khi chấm tự động |
| `is_correct` | `TINYINT(1)` | `NN` | `0` | Kết quả đúng hoàn toàn (`1`) hay sai/chưa đạt (`0`) |
| `answered_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm ghi nhận câu trả lời |

---

### Phân hệ 5: Độ tin cậy, Bất đồng bộ & Dữ liệu dẫn xuất (DDIA `V4` & `V5`)

> **Ghi chú mở rộng (`V4`):** 3 bảng `courses`, `questions`, `exams` được bổ sung thêm cột `version BIGINT NOT NULL DEFAULT 0` để hỗ trợ **Optimistic Locking (`@Version`)** chống ghi đè mất dữ liệu khi đồng biên soạn.

#### 2.22. Bảng `idempotency_records` (Lưu vết lũy đẳng cho retry an toàn)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `record_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã định danh bản ghi |
| `idempotency_key` | `VARCHAR(100)` | `UQ (key, user_id, endpoint)`, `NN` | — | Khóa UUID do client gửi qua `X-Idempotency-Key` |
| `user_id` | `BIGINT` | `UQ`, `NN` | — | Người dùng thực hiện yêu cầu |
| `endpoint` | `VARCHAR(120)` | `UQ`, `NN` | — | Đường dẫn & định danh thao tác (`start`, `submit`) |
| `http_status` | `INT` | `NN` | — | Mã trạng thái HTTP đã trả về |
| `response_body` | `LONGTEXT` | `NN` | — | Nội dung JSON phản hồi gốc để phát lại khi retry |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm lưu |
| `expires_at` | `DATETIME` | `NN`, `IDX` | — | Thời điểm hết hạn bản ghi (24 giờ) |

#### 2.23. Bảng `outbox_events` (Hộp thư đi giao dịch — Transactional Outbox)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `event_id` | `BIGINT` | `PK`, `AI`, `NN` | — | Mã sự kiện tăng tiến |
| `aggregate_type` | `VARCHAR(50)` | `NN` | — | Loại thực thể phát sinh (`EXAM_SUBMISSION`) |
| `aggregate_id` | `BIGINT` | `NN` | — | Mã thực thể (`submission_id`) |
| `event_type` | `VARCHAR(80)` | `NN` | — | Tên sự kiện (`EXAM_SUBMITTED`) |
| `payload` | `LONGTEXT` | `NN` | — | Dữ liệu sự kiện JSON |
| `status` | `VARCHAR(20)` | `NN`, `IDX (status, created_at)` | `'PENDING'` | Trạng thái đẩy (`PENDING`, `PUBLISHED`, `FAILED`) |
| `retry_count` | `INT` | `NN` | `0` | Số lần thử lại khi đẩy sự kiện lỗi |
| `created_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm phát sinh trong transaction |
| `published_at` | `DATETIME` | `NULL` | `NULL` | Thời điểm relay thành công |

#### 2.24. Bảng `processed_events` (Sổ cái chống xử lý trùng cho Consumer)
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `consumer_name` | `VARCHAR(80)` | `PK`, `NN` | — | Tên consumer xử lý (`analytics-projection`) |
| `event_id` | `BIGINT` | `PK`, `NN` | — | Mã sự kiện đã xử lý |
| `processed_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm xử lý thành công |

#### 2.25. Bảng `exam_analytics_summary` (Bảng tổng hợp vật hóa đọc O(1))
| Cột | Kiểu dữ liệu | Ràng buộc | Mặc định | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `exam_id` | `BIGINT` | `PK`, `NN` | — | Mã bài thi |
| `course_id` | `BIGINT` | `IDX`, `NN` | — | Mã khóa học |
| `submission_count` | `INT` | `NN` | `0` | Tổng số lượt nộp bài đã tổng hợp |
| `total_score_sum` | `DECIMAL(12,2)` | `NN` | `0.00` | Tổng điểm đạt được tích lũy |
| `max_score_sum` | `DECIMAL(12,2)` | `NN` | `0.00` | Tổng điểm tối đa tích lũy |
| `bucket_fail` | `INT` | `NN` | `0` | Số bài thuộc nhóm Yếu / Kém (`< 40%`) |
| `bucket_average` | `INT` | `NN` | `0` | Số bài thuộc nhóm Trung bình (`40–59.99%`) |
| `bucket_good` | `INT` | `NN` | `0` | Số bài thuộc nhóm Khá (`60–79.99%`) |
| `bucket_excellent` | `INT` | `NN` | `0` | Số bài thuộc nhóm Giỏi / Xuất sắc (`>= 80%`) |
| `updated_at` | `DATETIME` | `NN` | `CURRENT_TIMESTAMP` | Thời điểm cập nhật gần nhất |
