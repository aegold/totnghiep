# ĐẶC TẢ CHI TIẾT CÁC USE CASE HỆ THỐNG

> **Hệ thống:** Hệ thống Quản lý Học tập Thích nghi & Trợ giảng AI (*Adaptive Learning Management System & AI Tutor*)
> **Phạm vi:** 23 Use Case chính (`UC01`–`UC23`) và 1 Use Case mở rộng (`UC02a`), tương ứng trực tiếp với bộ 6 sơ đồ Use Case (`docs/usecases/`) và truy vết sang 11 sơ đồ tuần tự (`docs/sequence-diagrams/SD01`–`SD11`).

---

## 1. Bảng tổng hợp danh mục Use Case

| Mã UC | Tên Use Case | Tác nhân chính | Phân hệ | Sơ đồ tuần tự liên kết |
| :---: | :--- | :--- | :--- | :--- |
| **UC01** | Đăng ký tài khoản sinh viên | Khách / Sinh viên mới | Xác thực & Quản trị | — |
| **UC02** | Đăng nhập hệ thống | Người dùng (SV / GV / Admin) | Xác thực & Quản trị | `SD01` |
| **UC02a** | Tự động gia hạn phiên làm việc *(«extend» UC02)* | Người dùng (SV / GV / Admin) | Xác thực & Quản trị | `SD02` |
| **UC03** | Xem thông tin cá nhân | Người dùng (SV / GV / Admin) | Xác thực & Quản trị | — |
| **UC04** | Đăng xuất | Người dùng (SV / GV / Admin) | Xác thực & Quản trị | — |
| **UC05** | Tạo tài khoản & Phân vai trò người dùng | Quản trị viên | Xác thực & Quản trị | — |
| **UC06** | Kích hoạt / Vô hiệu hóa tài khoản người dùng | Quản trị viên | Xác thực & Quản trị | — |
| **UC07** | Quản lý khóa học & nội dung bài giảng | Giảng viên, Quản trị viên | Học liệu & Đồ thị kiến thức | — |
| **UC08** | Quản lý nút kiến thức & quan hệ tiên quyết | Giảng viên, Quản trị viên | Học liệu & Đồ thị kiến thức | `SD03` |
| **UC09** | Soạn thảo & cập nhật câu hỏi đa dạng | Giảng viên, Quản trị viên | Học liệu & Đồ thị kiến thức | `SD04` |
| **UC10** | Xem bản đồ kỹ năng cá nhân | Sinh viên | Học tập thích nghi & AI Tutor | `SD05` |
| **UC11** | Học tài liệu khóa học (Tài liệu / Video) | Sinh viên | Học tập thích nghi & AI Tutor | — |
| **UC12** | Hỏi đáp với Trợ giảng AI | Sinh viên *(phụ: Dịch vụ AI bên ngoài)* | Học tập thích nghi & AI Tutor | `SD08` |
| **UC13** | Xem danh sách & Bắt đầu / Tiếp tục làm bài thi | Sinh viên | Thi trực tuyến & Chấm điểm | `SD06` |
| **UC14** | Thực hiện bài thi trực tuyến | Sinh viên | Thi trực tuyến & Chấm điểm | `SD06` |
| **UC15** | Nộp bài & Xem kết quả chấm điểm | Sinh viên | Thi trực tuyến & Chấm điểm | `SD07` |
| **UC16** | Xem thống kê tổng quan khóa học | Giảng viên, Quản trị viên | Phân tích học tập | `SD09` |
| **UC17** | Xem phân bố điểm & tỉ lệ làm sai từng câu hỏi | Giảng viên, Quản trị viên | Phân tích học tập | `SD09` |
| **UC18** | Theo dõi các kiến thức còn yếu của lớp | Giảng viên, Quản trị viên | Phân tích học tập | `SD09` |
| **UC19** | Phát hiện & theo dõi sinh viên có nguy cơ | Giảng viên, Quản trị viên | Phân tích học tập | `SD09` |
| **UC20** | Nhập & biên dịch đề thi tự động từ PDF/DOCX/Ảnh (OCR + AI) | Giảng viên, Quản trị viên *(phụ: Dịch vụ OCR & LLM)* | Học liệu & Đồ thị kiến thức | `SD10` |
| **UC21** | Quản trị & xóa môn học / khóa học | Quản trị viên | Xác thực & Quản trị | `SD11` |
| **UC22** | Giám sát hạ tầng, Nhật ký lỗi 3 tầng & Cài đặt hệ thống | Quản trị viên | Xác thực & Quản trị | `SD11` |
| **UC23** | Xem chi tiết bài làm, chấm điểm & xuất bảng điểm CSV | Giảng viên, Quản trị viên | Phân tích học tập | `SD09` |

---

## 2. Đặc tả chi tiết từng Use Case

### Phân hệ 1: Xác thực & Quản trị Tài khoản

#### UC01 — Đăng ký tài khoản sinh viên

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC01` |
| **Tên Use Case** | Đăng ký tài khoản sinh viên |
| **Tác nhân chính** | Khách / Sinh viên mới |
| **Mô tả tóm tắt** | Cho phép người học tự tạo tài khoản mới trên hệ thống với vai trò mặc định là Sinh viên. |
| **Tiền điều kiện** | Người dùng chưa đăng nhập và đang truy cập màn hình đăng ký. |
| **Hậu điều kiện** | Tài khoản sinh viên mới được lưu ở trạng thái kích hoạt; người dùng được cấp phiên đăng nhập và chuyển vào trang chính của Sinh viên. |
| **Luồng sự kiện chính** | 1. Người dùng chọn chức năng *Đăng ký*.<br>2. Hệ thống hiển thị biểu mẫu gồm: tên đăng nhập, email, họ tên, mật khẩu.<br>3. Người dùng điền thông tin và xác nhận đăng ký.<br>4. Hệ thống kiểm tra tính hợp lệ của dữ liệu và tính duy nhất của tên đăng nhập, email.<br>5. Hệ thống mã hóa mật khẩu, tạo tài khoản với vai trò *Sinh viên* và mở phiên làm việc mới.<br>6. Hệ thống thông báo thành công và điều hướng vào giao diện Sinh viên. |
| **Luồng thay thế / Ngoại lệ** | - **4a. Dữ liệu không hợp lệ** (email sai định dạng, mật khẩu quá ngắn, thiếu trường bắt buộc): Hệ thống hiển thị thông báo lỗi tại từng trường và giữ nguyên biểu mẫu.<br>- **4b. Tên đăng nhập hoặc email đã tồn tại**: Hệ thống từ chối đăng ký và thông báo tài khoản đã được sử dụng. |
| **Quy tắc nghiệp vụ** | Tự đăng ký chỉ được cấp vai trò *Sinh viên*, không cho phép người dùng tự chọn vai trò Giảng viên hoặc Quản trị viên. |

---

#### UC02 — Đăng nhập hệ thống

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC02` |
| **Tên Use Case** | Đăng nhập hệ thống |
| **Tác nhân chính** | Người dùng (Sinh viên / Giảng viên / Quản trị viên) |
| **Quan hệ** | Được mở rộng bởi `UC02a` (*«extend» Tự động gia hạn phiên làm việc*) |
| **Mô tả tóm tắt** | Xác thực danh tính người dùng để truy cập các chức năng phù hợp với vai trò được phân quyền. |
| **Tiền điều kiện** | Người dùng đã có tài khoản trên hệ thống. |
| **Hậu điều kiện** | Phiên làm việc hợp lệ được thiết lập và người dùng được chuyển đến trang tổng quan theo đúng vai trò. |
| **Luồng sự kiện chính** | 1. Người dùng mở màn hình đăng nhập.<br>2. Người dùng nhập tên đăng nhập (hoặc email) và mật khẩu, sau đó chọn *Đăng nhập*.<br>3. Hệ thống tìm tài khoản tương ứng, kiểm tra trạng thái hoạt động và đối chiếu mật khẩu.<br>4. Hệ thống cấp phiên làm việc, tải thông tin vai trò và điều hướng về giao diện tương ứng (*Sinh viên*, *Giảng viên* hoặc *Quản trị viên*). |
| **Luồng thay thế / Ngoại lệ** | - **3a. Sai tên đăng nhập hoặc mật khẩu**: Hệ thống từ chối đăng nhập và thông báo thông tin xác thực không đúng.<br>- **3b. Tài khoản bị vô hiệu hóa hoặc đã xóa**: Hệ thống từ chối truy cập và thông báo tài khoản đang bị khóa. |

---

#### UC02a — Tự động gia hạn phiên làm việc

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC02a` |
| **Tên Use Case** | Tự động gia hạn phiên làm việc |
| **Tác nhân chính** | Người dùng (Sinh viên / Giảng viên / Quản trị viên) |
| **Quan hệ** | Mở rộng `UC02` (*«extend»*) khi phiên truy cập ngắn hạn hết hiệu lực trong lúc người dùng đang thao tác |
| **Mô tả tóm tắt** | Gia hạn phiên làm việc một cách liền mạch ở nền mà không làm gián đoạn quá trình học tập hoặc làm bài của người dùng. |
| **Tiền điều kiện** | Người dùng đã đăng nhập trước đó và vẫn còn chứng thực gia hạn hợp lệ, chưa bị thu hồi. |
| **Hậu điều kiện** | Phiên làm việc mới được cấp phát, chứng thực gia hạn cũ được thay thế và thao tác hiện tại của người dùng tiếp tục bình thường. |
| **Luồng sự kiện chính** | 1. Người dùng thực hiện thao tác khi phiên truy cập ngắn hạn vừa hết hạn.<br>2. Hệ thống tự động gửi yêu cầu gia hạn phiên bằng chứng thực gia hạn hiện có.<br>3. Hệ thống kiểm tra chứng thực chưa hết hạn, chưa bị thu hồi và tài khoản vẫn đang hoạt động.<br>4. Hệ thống vô hiệu hóa chứng thực cũ, cấp cặp chứng thực phiên mới và tự động thực hiện lại thao tác đang chờ của người dùng. |
| **Luồng thay thế / Ngoại lệ** | - **3a. Chứng thực gia hạn hết hạn hoặc đã bị thu hồi**: Hệ thống xóa trạng thái phiên hiện tại và chuyển người dùng về màn hình đăng nhập. |

---

#### UC03 — Xem thông tin cá nhân

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC03` |
| **Tên Use Case** | Xem thông tin cá nhân |
| **Tác nhân chính** | Người dùng (Sinh viên / Giảng viên / Quản trị viên) |
| **Mô tả tóm tắt** | Hiển thị thông tin hồ sơ cơ bản và vai trò hiện tại của người dùng đang đăng nhập. |
| **Tiền điều kiện** | Người dùng đã đăng nhập hợp lệ. |
| **Hậu điều kiện** | Thông tin tài khoản (họ tên, tên đăng nhập, email, ảnh đại diện, vai trò) được hiển thị chính xác. |
| **Luồng sự kiện chính** | 1. Người dùng mở mục hồ sơ cá nhân hoặc tải lại ứng dụng.<br>2. Hệ thống xác thực phiên hiện tại và truy xuất thông tin người dùng.<br>3. Hệ thống hiển thị hồ sơ cá nhân cùng các quyền truy cập tương ứng. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Phiên không còn hợp lệ**: Kích hoạt `UC02a`; nếu không gia hạn được, chuyển về màn hình đăng nhập. |

---

#### UC04 — Đăng xuất

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC04` |
| **Tên Use Case** | Đăng xuất |
| **Tác nhân chính** | Người dùng (Sinh viên / Giảng viên / Quản trị viên) |
| **Mô tả tóm tắt** | Kết thúc phiên làm việc hiện tại và thu hồi quyền gia hạn phiên để đảm bảo an toàn tài khoản. |
| **Tiền điều kiện** | Người dùng đang đăng nhập trên hệ thống. |
| **Hậu điều kiện** | Chứng thực gia hạn bị thu hồi trên máy chủ, dữ liệu phiên ở trình duyệt bị xóa sạch và người dùng quay về màn hình đăng nhập. |
| **Luồng sự kiện chính** | 1. Người dùng chọn *Đăng xuất*.<br>2. Hệ thống ghi nhận thu hồi phiên làm việc hiện tại trên máy chủ.<br>3. Hệ thống xóa thông tin phiên phía người dùng và điều hướng về màn hình đăng nhập. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Kết nối máy chủ gián đoạn**: Hệ thống vẫn xóa phiên cục bộ phía người dùng và đưa về màn hình đăng nhập. |

---

#### UC05 — Tạo tài khoản & Phân vai trò người dùng

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC05` |
| **Tên Use Case** | Tạo tài khoản & Phân vai trò người dùng |
| **Tác nhân chính** | Quản trị viên |
| **Mô tả tóm tắt** | Cho phép quản trị viên khởi tạo tài khoản cho Giảng viên, Sinh viên hoặc Quản trị viên khác và gán vai trò tương ứng. |
| **Tiền điều kiện** | Quản trị viên đã đăng nhập với quyền `ADMIN`. |
| **Hậu điều kiện** | Tài khoản mới được lưu cùng vai trò chỉ định và sẵn sàng đăng nhập. |
| **Luồng sự kiện chính** | 1. Quản trị viên mở màn hình quản lý người dùng và chọn *Tạo tài khoản*.<br>2. Quản trị viên nhập thông tin cá nhân, mật khẩu khởi tạo và chọn vai trò.<br>3. Hệ thống kiểm tra dữ liệu hợp lệ, không trùng tên đăng nhập/email và vai trò tồn tại.<br>4. Hệ thống tạo tài khoản, gán vai trò và cập nhật danh sách người dùng. |
| **Luồng thay thế / Ngoại lệ** | - **3a. Trùng tên đăng nhập/email hoặc thiếu thông tin**: Hệ thống báo lỗi cụ thể và không tạo tài khoản. |

---

#### UC06 — Kích hoạt / Vô hiệu hóa tài khoản người dùng

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC06` |
| **Tên Use Case** | Kích hoạt / Vô hiệu hóa tài khoản người dùng |
| **Tác nhân chính** | Quản trị viên |
| **Mô tả tóm tắt** | Cho phép quản trị viên khóa tạm thời hoặc mở khóa lại quyền đăng nhập của một tài khoản mà vẫn bảo toàn dữ liệu lịch sử học tập/giảng dạy. |
| **Tiền điều kiện** | Quản trị viên đã đăng nhập và chọn một tài khoản trong danh sách người dùng. |
| **Hậu điều kiện** | Trạng thái hoạt động của tài khoản được cập nhật; nếu bị vô hiệu hóa, tài khoản không thể đăng nhập hoặc gia hạn phiên mới. |
| **Luồng sự kiện chính** | 1. Quản trị viên tra cứu và chọn tài khoản cần thay đổi trạng thái.<br>2. Quản trị viên chọn *Vô hiệu hóa* hoặc *Kích hoạt*.<br>3. Hệ thống cập nhật trạng thái hoạt động của tài khoản (không xóa dữ liệu liên quan như câu hỏi hay bài thi cũ).<br>4. Hệ thống thông báo thành công và cập nhật hiển thị trạng thái. |
| **Luồng thay thế / Ngoại lệ** | - **1a. Tài khoản không tồn tại**: Hệ thống thông báo không tìm thấy người dùng.<br>- **2a. Quản trị viên cố vô hiệu hóa chính mình**: Hệ thống từ chối để tránh mất quyền quản trị. |

---

### Phân hệ 2: Học liệu, Đồ thị Kiến thức & Ngân hàng Câu hỏi

#### UC07 — Quản lý khóa học & nội dung bài giảng

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC07` |
| **Tên Use Case** | Quản lý khóa học & nội dung bài giảng |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Mô tả tóm tắt** | Tạo, cập nhật, xuất bản hoặc ẩn khóa học cùng cấu trúc phân cấp gồm Chương, Bài học, Học liệu (tài liệu PDF, slide, văn bản, video) và liên kết bài học với các nút kiến thức. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập với vai trò Giảng viên hoặc Quản trị viên; môn học tương ứng đã tồn tại. |
| **Hậu điều kiện** | Cấu trúc khóa học và học liệu được lưu trữ nhất quán; nếu khóa học được xuất bản, sinh viên có thể nhìn thấy và theo học. |
| **Luồng sự kiện chính** | 1. Giảng viên truy cập không gian quản lý khóa học.<br>2. Giảng viên tạo mới hoặc chọn một khóa học trong chương trình chung.<br>3. Giảng viên thêm/sửa chương, bài học, đính kèm học liệu (PDF, video, nội dung văn bản) và gắn thẻ nút kiến thức cho bài học.<br>4. Hệ thống kiểm tra vai trò (`ROLE_TEACHER` hoặc `ROLE_ADMIN`) và tính hợp lệ của dữ liệu.<br>5. Hệ thống lưu thay đổi và cập nhật đề cương khóa học. |
| **Luồng thay thế / Ngoại lệ** | - **4a. Sinh viên cố gắng truy cập chức năng quản lý khóa học**: Hệ thống từ chối với mã lỗi `403 FORBIDDEN`.<br>- **4b. Giảng viên thực hiện xóa khóa học/môn học**: Hệ thống từ chối (quyền xóa khóa học/môn học chỉ cấp riêng cho `ROLE_ADMIN`).<br>- **4c. Thiếu tiêu đề hoặc định dạng học liệu không hợp lệ**: Hệ thống báo lỗi và yêu cầu bổ sung. |
| **Quy tắc nghiệp vụ** | Hệ thống áp dụng mô hình **Chương trình học công khai dùng chung (Shared Public Curriculum)**: mọi Giảng viên đều truy cập và biên soạn chung trên toàn bộ 9 môn học THPT Quốc gia. Riêng thao tác xóa khóa học/môn học chỉ dành cho Quản trị viên (`ROLE_ADMIN`). Xóa khóa học/chương/bài học sử dụng cơ chế ẩn dữ liệu (xóa mềm) để không làm hỏng lịch sử học tập và kết quả thi của sinh viên. |

---

#### UC08 — Quản lý nút kiến thức & quan hệ tiên quyết

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC08` |
| **Tên Use Case** | Quản lý nút kiến thức & quan hệ tiên quyết |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Quan hệ** | Bao gồm (*«include»*) **Kiểm tra tính hợp lệ quan hệ tiên quyết** |
| **Mô tả tóm tắt** | Xây dựng và chỉnh sửa đồ thị kiến thức của môn học gồm các đơn vị kiến thức (nút) và mối quan hệ học trước – học sau (cạnh tiên quyết). |
| **Tiền điều kiện** | Tác nhân đã đăng nhập với vai trò Giảng viên hoặc Quản trị viên; môn học đã tồn tại. |
| **Hậu điều kiện** | Nút kiến thức hoặc quan hệ tiên quyết hợp lệ được cập nhật vào đồ thị kiến thức của môn học. |
| **Luồng sự kiện chính** | 1. Giảng viên mở màn hình quản lý đồ thị kiến thức của một môn học.<br>2. Giảng viên thêm/cập nhật nút kiến thức (tên, mô tả) hoặc thiết lập cạnh tiên quyết từ kiến thức A sang kiến thức B.<br>3. Hệ thống thực hiện kiểm tra tính hợp lệ: hai nút cùng thuộc một môn học, không tự tham chiếu, không trùng cạnh và không tạo ra vòng lặp phụ thuộc.<br>4. Hệ thống lưu thay đổi và hiển thị lại đồ thị kiến thức đã cập nhật. |
| **Luồng thay thế / Ngoại lệ** | - **3a. Phát hiện vòng lặp tiên quyết** (ví dụ A → B → C → A) hoặc tự trỏ chính nó: Hệ thống từ chối lưu và thông báo lỗi vòng lặp tiên quyết.<br>- **3b. Hai nút thuộc hai môn học khác nhau hoặc quan hệ đã tồn tại**: Hệ thống từ chối và thông báo nguyên nhân cụ thể. |
| **Quy tắc nghiệp vụ** | Đồ thị kiến thức bắt buộc là đồ thị có hướng không chu trình (mọi lộ trình học đều có điểm khởi đầu rõ ràng). |

---

#### UC09 — Soạn thảo & cập nhật câu hỏi đa dạng

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC09` |
| **Tên Use Case** | Soạn thảo & cập nhật câu hỏi đa dạng |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Quan hệ** | Bao gồm (*«include»*) **Bảo mật đáp án & lưu lịch sử phiên bản câu hỏi** |
| **Mô tả tóm tắt** | Tạo mới hoặc chỉnh sửa câu hỏi thuộc **4 định dạng chuẩn** (`MULTIPLE_CHOICE`, `FILL_IN_BLANK`, `ORDERING`, `MATCHING`) gắn với nút kiến thức và mức độ khó, hỗ trợ công thức LaTeX (KaTeX) và hình minh họa. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập với vai trò Giảng viên hoặc Quản trị viên; nút kiến thức và mức độ khó đã tồn tại. |
| **Hậu điều kiện** | Phiên bản câu hỏi mới nhất được kích hoạt làm bản hiện hành; các phiên bản cũ vẫn được lưu giữ nguyên vẹn cho các đề thi đã phát hành trước đó. |
| **Luồng sự kiện chính** | 1. Giảng viên mở ngân hàng câu hỏi và chọn *Tạo câu hỏi* hoặc *Chỉnh sửa câu hỏi*.<br>2. Giảng viên chọn nút kiến thức, độ khó, loại câu hỏi; nhập nội dung đề bài (phần hiển thị cho sinh viên) và phần đáp án/giải thích (phần chấm điểm).<br>3. Hệ thống kiểm tra cấu trúc câu hỏi và rà soát để chắc chắn nội dung đề bài không chứa lộ thông tin đáp án đúng.<br>4. Khi tạo mới, hệ thống lưu câu hỏi cùng phiên bản `v1`. Khi cập nhật, hệ thống đánh dấu phiên bản cũ là không còn hiện hành và tạo phiên bản tăng tiến mới (`v2`, `v3`, ...).<br>5. Hệ thống thông báo lưu thành công. |
| **Luồng thay thế / Ngoại lệ** | - **3a. Phát hiện dữ liệu đáp án bị đặt nhầm vào nội dung hiển thị cho sinh viên**: Hệ thống từ chối lưu và cảnh báo vi phạm bảo mật đề (`PayloadLeakageGuard`).<br>- **3b. Sinh viên truy cập API soạn thảo/đọc đáp án câu hỏi**: Hệ thống từ chối với mã lỗi `403 FORBIDDEN`.<br>- **3c. Loại câu hỏi hoặc cấu trúc đáp án không hợp lệ**: Hệ thống báo lỗi chi tiết theo từng trường. |
| **Quy tắc nghiệp vụ** | Mỗi câu hỏi tại một thời điểm chỉ có duy nhất một phiên bản đang kích hoạt; các bài thi cũ luôn tham chiếu đúng phiên bản đã dùng khi sinh viên làm bài. Theo mô hình Shared Public Curriculum, mọi Giảng viên đều có thể xem, chỉnh sửa (tạo phiên bản mới) và xóa mềm câu hỏi dùng chung trong ngân hàng. |

---

### Phân hệ 3: Học tập Thích nghi & Trợ giảng AI

#### UC10 — Xem bản đồ kỹ năng cá nhân

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC10` |
| **Tên Use Case** | Xem bản đồ kỹ năng cá nhân |
| **Tác nhân chính** | Sinh viên |
| **Quan hệ** | Bao gồm (*«include»*) **Xác định trạng thái mở khóa kỹ năng** |
| **Mô tả tóm tắt** | Hiển thị trực quan đồ thị các kỹ năng/kiến thức trong môn học kèm mức độ thành thạo và trạng thái học tập của từng sinh viên để định hướng lộ trình học phù hợp. |
| **Tiền điều kiện** | Sinh viên đã đăng nhập và chọn một khóa học/môn học. |
| **Hậu điều kiện** | Bản đồ kỹ năng được hiển thị đầy đủ với trạng thái từng nút và gợi ý kiến thức tiếp theo nên học. |
| **Luồng sự kiện chính** | 1. Sinh viên mở mục *Bản đồ kỹ năng* của khóa học.<br>2. Hệ thống tải toàn bộ nút kiến thức, quan hệ tiên quyết và điểm thành thạo hiện có của sinh viên.<br>3. Hệ thống đánh giá trạng thái từng nút:<br>&nbsp;&nbsp;- **Đã thành thạo:** điểm thành thạo đạt từ 80% trở lên.<br>&nbsp;&nbsp;- **Đã mở khóa:** tất cả nút tiên quyết đã đạt thành thạo (hoặc nút không có điều kiện tiên quyết).<br>&nbsp;&nbsp;- **Đang khóa:** còn ít nhất một nút tiên quyết chưa đạt ngưỡng thành thạo.<br>4. Hệ thống hiển thị bản đồ kỹ năng cùng tiến độ tổng thể và cho phép sinh viên chọn nút đã mở khóa để vào học hoặc luyện tập. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Môn học chưa có nút kiến thức**: Hệ thống hiển thị thông báo lộ trình kiến thức đang được cập nhật. |

---

#### UC11 — Học tài liệu khóa học (Tài liệu / Video)

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC11` |
| **Tên Use Case** | Học tài liệu khóa học (Tài liệu / Video) |
| **Tác nhân chính** | Sinh viên |
| **Quan hệ** | Bao gồm (*«include»*) **Ghi nhận tiến độ học tập** |
| **Mô tả tóm tắt** | Cho phép sinh viên duyệt đề cương khóa học, đọc tài liệu (PDF/slide/văn bản) hoặc xem video bài giảng, đồng thời lưu tự động tiến độ học. |
| **Tiền điều kiện** | Sinh viên đã đăng nhập; khóa học đã được xuất bản. |
| **Hậu điều kiện** | Vị trí đang học (thời điểm xem video) hoặc trạng thái hoàn thành bài học được lưu trữ để sinh viên tiếp tục ở lần học sau. |
| **Luồng sự kiện chính** | 1. Sinh viên chọn khóa học và chọn một bài học trong đề cương.<br>2. Hệ thống tải danh sách học liệu của bài học cùng tiến độ học gần nhất của sinh viên.<br>3. Sinh viên đọc tài liệu PDF/văn bản hoặc xem video bài giảng.<br>4. Khi sinh viên chuyển thời điểm xem video hoặc nhấn đánh dấu *Hoàn thành bài học*, hệ thống tự động ghi nhận tiến độ.<br>5. Hệ thống cập nhật phần trăm hoàn thành khóa học. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Bài học chưa có học liệu đính kèm**: Hệ thống hiển thị thông báo bài học đang chờ bổ sung nội dung.<br>- **4a. Mất kết nối tạm thời khi lưu tiến độ**: Hệ thống thông báo lỗi lưu và cho phép thử lại khi có mạng. |

---

#### UC12 — Hỏi đáp với Trợ giảng AI

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC12` |
| **Tên Use Case** | Hỏi đáp với Trợ giảng AI |
| **Tác nhân chính** | Sinh viên |
| **Tác nhân phụ** | Dịch vụ AI bên ngoài |
| **Quan hệ** | - Bao gồm (*«include»*) **Tra cứu học liệu, sinh câu trả lời & trích dẫn nguồn**<br>- Mở rộng bởi (*«extend»*) **Chọn đoạn văn bản tài liệu để hỏi theo ngữ cảnh**<br>- Mở rộng bởi (*«extend»*) **Trả lời ở chế độ dự phòng ngoại tuyến** |
| **Mô tả tóm tắt** | Hỗ trợ sinh viên đặt câu hỏi chuyên môn trong lúc học và nhận câu trả lời có căn cứ kèm trích dẫn trang/tài liệu gốc trong giáo trình. |
| **Tiền điều kiện** | Sinh viên đã đăng nhập và đang mở không gian học tập; học liệu khóa học đã được lập chỉ mục tra cứu. |
| **Hậu điều kiện** | Sinh viên nhận được câu trả lời hiển thị dần theo thời gian thực cùng danh sách nguồn trích dẫn tương ứng. |
| **Luồng sự kiện chính** | 1. Sinh viên nhập câu hỏi vào khung chat Trợ giảng AI *(tùy chọn: bôi đen một đoạn văn bản trong tài liệu PDF để đính kèm ngữ cảnh)*.<br>2. Hệ thống tìm kiếm các đoạn nội dung liên quan nhất trong kho học liệu khóa học.<br>3. Hệ thống gửi câu hỏi, ngữ cảnh đã chọn (nếu có) và các đoạn học liệu tìm được tới Dịch vụ AI bên ngoài để sinh câu trả lời.<br>4. Hệ thống hiển thị câu trả lời từng phần trực tiếp lên giao diện chat, kèm danh sách tài liệu và số trang trích dẫn. |
| **Luồng thay thế / Ngoại lệ** | - **1a. Sinh viên chọn đoạn văn bản trong tài liệu**: Hệ thống tự động đính kèm đoạn trích dẫn vào câu hỏi để Trợ giảng AI giải thích đúng ngữ cảnh.<br>- **3a. Dịch vụ AI bên ngoài quá tải, không phản hồi hoặc chưa cấu hình**: Hệ thống tự động chuyển sang chế độ dự phòng ngoại tuyến, tổng hợp câu trả lời trực tiếp từ các đoạn học liệu liên quan kèm trích dẫn nguồn.<br>- **2a. Không tìm thấy đoạn học liệu phù hợp**: Hệ thống thông báo phạm vi tài liệu hiện tại chưa có thông tin để trả lời chính xác. |

---

### Phân hệ 4: Thi trực tuyến & Chấm điểm Tự động

#### UC13 — Xem danh sách & Bắt đầu / Tiếp tục làm bài thi

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC13` |
| **Tên Use Case** | Xem danh sách & Bắt đầu / Tiếp tục làm bài thi |
| **Tác nhân chính** | Sinh viên |
| **Mô tả tóm tắt** | Cho phép sinh viên xem các bài kiểm tra đã mở của khóa học, khởi tạo lượt làm bài mới hoặc tiếp tục lượt thi đang dang dở. |
| **Tiền điều kiện** | Sinh viên đã đăng nhập; bài thi ở trạng thái đã xuất bản. |
| **Hậu điều kiện** | Lượt làm bài được mở (hoặc khôi phục) với bộ câu hỏi chỉ chứa đề bài (không lộ đáp án) và mốc thời gian kết thúc chính xác do hệ thống quy định. |
| **Luồng sự kiện chính** | 1. Sinh viên xem danh sách bài thi của khóa học và chọn một bài thi.<br>2. Sinh viên nhấn *Bắt đầu làm bài* (hoặc *Tiếp tục làm bài*).<br>3. Hệ thống kiểm tra bài thi đang mở và kiểm tra sinh viên có lượt thi nào chưa nộp không.<br>4. Nếu chưa có lượt đang dở, hệ thống kiểm tra số lượt đã làm còn trong giới hạn cho phép, tạo lượt thi mới và ghi nhận thời điểm bắt đầu.<br>5. Nếu đã có lượt đang dở, hệ thống trả về chính lượt thi đó cùng thời gian còn lại tính theo đồng hồ máy chủ.<br>6. Hệ thống trả về danh sách câu hỏi đã loại bỏ hoàn toàn đáp án đúng để sinh viên làm bài. |
| **Luồng thay thế / Ngoại lệ** | - **4a. Sinh viên đã hết số lượt thi tối đa**: Hệ thống từ chối tạo lượt mới và thông báo đã đạt giới hạn lượt thi.<br>- **3a. Bài thi chưa được xuất bản hoặc không tồn tại**: Hệ thống báo không thể truy cập bài thi. |

---

#### UC14 — Thực hiện bài thi trực tuyến

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC14` |
| **Tên Use Case** | Thực hiện bài thi trực tuyến |
| **Tác nhân chính** | Sinh viên |
| **Quan hệ** | - Bao gồm (*«include»*) **Kiểm soát thời gian làm bài thi**<br>- Mở rộng bởi (*«extend»*) **Lưu tạm & khôi phục bài làm khi bị gián đoạn**<br>- Mở rộng bởi (*«extend»*) **Cảnh báo rời màn hình & tự động nộp bài khi vi phạm** |
| **Mô tả tóm tắt** | Cho phép sinh viên trả lời các câu hỏi đa dạng trong thời gian quy định với cơ chế chống mất bài và giám sát cơ bản trong phòng thi. |
| **Tiền điều kiện** | Sinh viên đã bắt đầu một lượt thi hợp lệ (`UC13`) và chưa nộp bài. |
| **Hậu điều kiện** | Các câu trả lời của sinh viên được ghi nhận đầy đủ, sẵn sàng cho bước nộp bài (`UC15`). |
| **Luồng sự kiện chính** | 1. Hệ thống hiển thị giao diện phòng thi gồm nội dung câu hỏi, bảng điều hướng câu hỏi và đồng hồ đếm ngược đồng bộ theo máy chủ.<br>2. Sinh viên lần lượt chọn/nhập câu trả lời cho từng câu hỏi và có thể di chuyển qua lại giữa các câu.<br>3. Hệ thống liên tục lưu tạm câu trả lời cục bộ để tránh mất dữ liệu khi tải lại trang.<br>4. Đồng hồ tiếp tục đếm ngược cho đến khi sinh viên chủ động chọn *Nộp bài* hoặc hết giờ. |
| **Luồng thay thế / Ngoại lệ** | - **3a. Trình duyệt bị tải lại hoặc mất kết nối ngắn**: Khi mở lại bài thi (`UC13`), hệ thống khôi phục thời gian còn lại theo máy chủ và nạp lại các câu trả lời đã lưu tạm.<br>- **4a. Sinh viên chuyển tab hoặc rời màn hình làm bài**: Hệ thống ghi nhận số lần vi phạm, hiển thị cảnh báo; nếu vượt ngưỡng cho phép, hệ thống tự động kích hoạt nộp bài (`UC15`).<br>- **4b. Hết thời gian làm bài**: Hệ thống khóa tương tác và tự động kích hoạt nộp bài (`UC15`). |

---

#### UC15 — Nộp bài & Xem kết quả chấm điểm

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC15` |
| **Tên Use Case** | Nộp bài & Xem kết quả chấm điểm |
| **Tác nhân chính** | Sinh viên |
| **Quan hệ** | - Bao gồm (*«include»*) **Chấm điểm tự động**<br>- Bao gồm (*«include»*) **Cập nhật mức độ thành thạo kỹ năng liên quan** |
| **Mô tả tóm tắt** | Tiếp nhận bài làm, chấm điểm tự động theo từng loại câu hỏi, cập nhật mức độ thành thạo trên đồ thị kiến thức và trả kết quả cho sinh viên. |
| **Tiền điều kiện** | Sinh viên có một lượt làm bài đang diễn ra (`UC14`). |
| **Hậu điều kiện** | Thời điểm nộp bài, điểm số từng câu, tổng điểm và mức độ thành thạo các nút kiến thức liên quan đều được cập nhật bền vững. |
| **Luồng sự kiện chính** | 1. Sinh viên chọn *Nộp bài* và xác nhận (hoặc hệ thống tự động nộp khi hết giờ/vi phạm).<br>2. Hệ thống xác minh lượt thi thuộc về sinh viên và chưa từng được nộp trước đó.<br>3. Hệ thống đối chiếu câu trả lời của sinh viên với đáp án đúng của đúng phiên bản câu hỏi trong đề thi để chấm điểm từng câu.<br>4. Hệ thống lưu chi tiết kết quả chấm, ghi nhận thời điểm nộp bài và tính tổng điểm.<br>5. Hệ thống tổng hợp điểm đúng/sai theo từng nút kiến thức xuất hiện trong bài thi để cập nhật mức độ thành thạo (có thể mở khóa thêm kỹ năng mới trên bản đồ `UC10`).<br>6. Hệ thống hiển thị kết quả tổng điểm và nhận xét chi tiết từng câu cho sinh viên. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Lượt thi đã được nộp trước đó**: Hệ thống từ chối chấm lại và thông báo bài thi đã hoàn tất.<br>- **2b. Nộp bài sau thời điểm hết giờ**: Hệ thống vẫn lưu và chấm điểm bài làm để không mất dữ liệu, đồng thời ghi nhận dấu thời gian nộp trễ để giảng viên theo dõi. |

---

### Phân hệ 5: Phân tích Học tập

#### UC16 — Xem thống kê tổng quan khóa học

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC16` |
| **Tên Use Case** | Xem thống kê tổng quan khóa học |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Mô tả tóm tắt** | Cung cấp bức tranh tổng thể về tình hình học tập của lớp trong một khóa học gồm sĩ số tham gia, điểm trung bình, tỉ lệ đạt và số bài nộp. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập với vai trò Giảng viên (`ROLE_TEACHER`) hoặc Quản trị viên (`ROLE_ADMIN`). |
| **Hậu điều kiện** | Các chỉ số tổng quan của khóa học được hiển thị trực quan trên bảng điều khiển phân tích. |
| **Luồng sự kiện chính** | 1. Giảng viên mở màn hình *Phân tích học tập* của một khóa học.<br>2. Hệ thống xác thực vai trò truy cập (`ROLE_TEACHER` hoặc `ROLE_ADMIN`) theo mô hình chương trình dùng chung.<br>3. Hệ thống tổng hợp dữ liệu lượt nộp bài, điểm số và tiến độ học của sinh viên trong khóa học (tối ưu bằng bảng tổng hợp `exam_analytics_summary` & cache Redis).<br>4. Hệ thống hiển thị các thẻ chỉ số tổng quan (tổng sinh viên, số bài thi đã nộp, điểm trung bình, tỉ lệ hoàn thành). |
| **Luồng thay thế / Ngoại lệ** | - **2a. Sinh viên truy cập khu vực phân tích của giảng viên**: Hệ thống từ chối với mã lỗi `403 FORBIDDEN`.<br>- **3a. Khóa học chưa có dữ liệu bài nộp**: Hệ thống hiển thị trạng thái trống kèm thông báo chưa có dữ liệu thống kê. |

---

#### UC17 — Xem phân bố điểm & tỉ lệ làm sai từng câu hỏi

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC17` |
| **Tên Use Case** | Xem phân bố điểm & tỉ lệ làm sai từng câu hỏi |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Mô tả tóm tắt** | Giúp giảng viên đánh giá độ phân hóa của bài thi qua biểu đồ phổ điểm và nhận diện các câu hỏi có tỉ lệ làm sai cao bất thường. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập và có quyền xem phân tích khóa học/bài thi. |
| **Hậu điều kiện** | Biểu đồ phổ điểm theo các khoảng điểm và danh sách câu hỏi có tỉ lệ sai cao nhất được hiển thị rõ ràng. |
| **Luồng sự kiện chính** | 1. Giảng viên chọn một bài thi trong màn hình phân tích khóa học (hoặc hệ thống tự động chọn bài thi mới nhất).<br>2. Hệ thống kiểm tra quyền truy cập và tổng hợp kết quả tất cả bài nộp đã chấm của bài thi.<br>3. Hệ thống phân nhóm điểm sinh viên vào các khoảng điểm chuẩn và tính tỉ lệ làm sai (%) của từng câu hỏi.<br>4. Hệ thống hiển thị biểu đồ cột phổ điểm và biểu đồ/bảng xếp hạng câu hỏi sinh viên hay làm sai nhất. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Bài thi chưa có sinh viên nào nộp bài**: Hệ thống hiển thị thông báo chưa có dữ liệu phổ điểm. |

---

#### UC18 — Theo dõi các kiến thức còn yếu của lớp

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC18` |
| **Tên Use Case** | Theo dõi các kiến thức còn yếu của lớp |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Mô tả tóm tắt** | Tổng hợp mức độ thành thạo trung bình của cả lớp trên từng nút kiến thức để giảng viên kịp thời điều chỉnh kế hoạch ôn tập và giảng dạy. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập và có quyền xem phân tích khóa học; môn học đã có đồ thị kiến thức và dữ liệu chấm điểm. |
| **Hậu điều kiện** | Danh sách các nút kiến thức được xếp hạng từ yếu nhất đến mạnh nhất kèm điểm thành thạo trung bình của lớp. |
| **Luồng sự kiện chính** | 1. Giảng viên xem khu vực *Kiến thức còn yếu* trên bảng điều khiển phân tích khóa học.<br>2. Hệ thống tính điểm thành thạo trung bình và số lượng sinh viên đã làm bài trên từng nút kiến thức của môn học.<br>3. Hệ thống sắp xếp và làm nổi bật những nút kiến thức có mức độ thành thạo thấp nhất để giảng viên ưu tiên phụ đạo. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Chưa có dữ liệu thành thạo cho môn học**: Hệ thống hiển thị thông báo chưa có dữ liệu đánh giá kiến thức. |

---

#### UC19 — Phát hiện & theo dõi sinh viên có nguy cơ

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC19` |
| **Tên Use Case** | Phát hiện & theo dõi sinh viên có nguy cơ |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Mô tả tóm tắt** | Tự động sàng lọc và cảnh báo danh sách sinh viên có kết quả hoặc tiến độ học tập dưới ngưỡng an toàn để giảng viên chủ động can thiệp, hỗ trợ. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập và có quyền xem phân tích khóa học. |
| **Hậu điều kiện** | Danh sách sinh viên có nguy cơ được hiển thị kèm chỉ số đánh giá và lý do cảnh báo. |
| **Luồng sự kiện chính** | 1. Giảng viên xem khu vực *Sinh viên cần chú ý* trên bảng điều khiển phân tích.<br>2. Hệ thống áp dụng tiêu chí đánh giá nguy cơ dựa trên điểm bài thi, điểm thành thạo kiến thức và/hoặc tiến độ hoàn thành học liệu.<br>3. Hệ thống lọc và liệt kê các sinh viên thuộc nhóm nguy cơ kèm thông tin chi tiết để giảng viên liên hệ hỗ trợ. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Không có sinh viên nào rơi vào nhóm nguy cơ**: Hệ thống hiển thị thông báo tình hình học tập của lớp đang ổn định. |

---

### Các Use Case mở rộng & hoàn thiện hệ thống (`UC20`–`UC23`)

#### UC20 — Nhập & biên dịch đề thi tự động từ PDF/DOCX/Ảnh (OCR + AI)

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC20` |
| **Tên Use Case** | Nhập & biên dịch đề thi tự động từ PDF/DOCX/Ảnh (OCR + AI) |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Tác nhân phụ** | Dịch vụ OCR (`:8006`), Vision LLM (`qwen3-vl:8b`), LLM Compiler |
| **Mô tả tóm tắt** | Cho phép tải lên file đề thi `.pdf`, `.docx` hoặc ảnh; hệ thống tự trích xuất văn bản, công thức LaTeX, hình/bảng, lọc watermark, gộp đoạn văn đọc hiểu, tự bắt bảng đáp án/lời giải gốc và phát tiến độ trực tiếp qua SSE để giáo viên rà soát trước khi xuất bản. |
| **Tiền điều kiện** | Tác nhân đã đăng nhập với quyền `ROLE_TEACHER` hoặc `ROLE_ADMIN`. |
| **Hậu điều kiện** | Bộ câu hỏi (chuẩn 4 loại) và đề thi mới được lưu trong 1 transaction nguyên tử vào MySQL; câu hỏi nào thiếu đáp án phải được gán trước khi xuất bản. |
| **Luồng sự kiện chính** | 1. Giáo viên mở trang *Nhập đề thi bằng AI* (`/teacher/exams/import`) và chọn tệp PDF/DOCX/Ảnh.<br>2. Frontend gọi `POST /api/v1/ai/exams/parse-file-stream` nhận luồng tiến độ SSE.<br>3. Dịch vụ AI trích xuất nội dung (dùng `python-docx` / `PyMuPDF` hoặc định tuyến trang scan sang PaddleOCR `:8006` + `qwen3-vl:8b`).<br>4. Bộ biên dịch (`ExamCompiler`) lọc watermark, tách hình/bảng, gom nhóm đọc hiểu và tự điền đáp án/lời giải gốc (nếu có).<br>5. Giáo viên kiểm tra, chỉnh sửa bằng thanh công cụ ký tự Toán/Hóa và xem trước KaTeX trực tiếp.<br>6. Giáo viên nhấn *Xuất bản đề thi* → Backend gọi `POST /api/v1/teacher/exams` lưu nguyên bộ câu hỏi & đề thi. |
| **Luồng thay thế / Ngoại lệ** | - **4a. Đề thi không có bảng đáp án**: Hệ thống gắn cờ cảnh báo; giáo viên bắt buộc gán đáp án thủ công trước khi được xuất bản.<br>- **3a. AI/OCR nội bộ quá tải**: Tự động chuyển mạch sang chuỗi LLM dự phòng (OpenRouter / Gemini). |

---

#### UC21 — Quản trị & xóa môn học / khóa học

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC21` |
| **Tên Use Case** | Quản trị & xóa môn học / khóa học |
| **Tác nhân chính** | Quản trị viên (`ROLE_ADMIN`) |
| **Mô tả tóm tắt** | Cho phép quản trị viên xem, chỉnh sửa thông tin và xóa mềm môn học / khóa học trên toàn hệ thống. |
| **Tiền điều kiện** | Đăng nhập bằng tài khoản `ROLE_ADMIN`. |
| **Hậu điều kiện** | Môn học/khóa học được cập nhật hoặc xóa mềm an toàn mà không làm mất lịch sử thi. |
| **Luồng sự kiện chính** | 1. Admin mở mục *Quản lý môn học* trong trang Quản trị.<br>2. Admin chọn chỉnh sửa hoặc xóa khóa học/môn học.<br>3. Backend (`AdminCourseController`) kiểm tra quyền `ROLE_ADMIN` và thực thi cập nhật/xóa mềm.<br>4. Hệ thống cập nhật lại danh sách và xóa cache liên quan. |
| **Luồng thay thế / Ngoại lệ** | - **3a. Giảng viên hoặc Sinh viên gọi API xóa môn/khóa học**: Hệ thống chặn với mã lỗi `403 FORBIDDEN`. |

---

#### UC22 — Giám sát hạ tầng, Nhật ký lỗi 3 tầng & Cài đặt hệ thống

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC22` |
| **Tên Use Case** | Giám sát hạ tầng, Nhật ký lỗi 3 tầng & Cài đặt hệ thống |
| **Tác nhân chính** | Quản trị viên (`ROLE_ADMIN`) |
| **Mô tả tóm tắt** | Bảng điều khiển Admin Ops Console hiển thị thời gian thực tình trạng JVM, MySQL, Redis, ChromaDB, các LLM Provider đang kết nối, nhật ký lỗi 3 tầng (FE/BE/AI), thao tác reindex RAG / xóa cache và chỉnh sửa cấu hình động (hot-reload). |
| **Tiền điều kiện** | Đăng nhập bằng tài khoản `ROLE_ADMIN`. |
| **Hậu điều kiện** | Admin nắm được sức khỏe toàn hệ thống và các thay đổi cấu hình được áp dụng ngay không cần khởi động lại. |
| **Luồng sự kiện chính** | 1. Admin truy cập `/admin` → FE gọi `GET /api/v1/admin/system/overview`.<br>2. Backend tổng hợp chỉ số JVM, MySQL, Redis và gọi `/api/v1/ai/admin/status` từ AI Service.<br>3. Admin xem/lọc/xóa nhật ký lỗi FE (thu qua `ClientErrorTelemetryController`), BE và AI.<br>4. Admin thay đổi cấu hình hệ thống (provider AI, tham số vận hành) qua `AdminSettingsController` hoặc kích hoạt *Reindex RAG* / *Clear Cache*. |
| **Luồng thay thế / Ngoại lệ** | - **2a. Dịch vụ AI tạm mất kết nối**: Vẫn hiển thị đầy đủ chỉ số JVM/MySQL/Redis kèm trạng thái cảnh báo `DOWN` cho riêng AI Service. |

---

#### UC23 — Xem chi tiết bài làm, chấm điểm & xuất bảng điểm CSV

| Mục | Nội dung |
| :--- | :--- |
| **Mã Use Case** | `UC23` |
| **Tên Use Case** | Xem chi tiết bài làm, chấm điểm & xuất bảng điểm CSV |
| **Tác nhân chính** | Giảng viên, Quản trị viên |
| **Mô tả tóm tắt** | Cho phép xem chi tiết từng câu trả lời, đáp án chuẩn, lời giải, số lần chuyển tab của từng lượt nộp bài và xuất bảng điểm ra tệp CSV để lưu trữ/báo cáo. |
| **Tiền điều kiện** | Đăng nhập bằng tài khoản `ROLE_TEACHER` hoặc `ROLE_ADMIN`. |
| **Hậu điều kiện** | Hiển thị chính xác chi tiết bài làm và tải xuống tệp `.csv` mã hóa UTF-8 (hiển thị đúng tiếng Việt trên Excel). |
| **Luồng sự kiện chính** | 1. Giáo viên mở trang *Kết quả & Chấm điểm* (`/teacher/grading`) hoặc *Xem đề & Điểm*.<br>2. Chọn một lượt nộp bài để xem chi tiết từng câu (`GET /api/v1/teacher/grading/{submissionId}`).<br>3. Nhấn *Xuất CSV* để tải bảng điểm toàn lớp/theo đề thi. |
