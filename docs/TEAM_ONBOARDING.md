# Mời thành viên vào Sunrise Business OS

Tài liệu mô tả bản thay đổi đang được review. Luồng này chỉ dùng với hệ thống đã triển khai đồng bộ code và Firestore rules tương ứng. Chưa có lời mời hoặc email thật nào được gửi trong quá trình phát triển.

## Luồng đề xuất cho đội khoảng 15 người

1. Admin vào **Quản trị → Quản lý người dùng / Cloud RBAC → Lời mời**.
2. Nhập email công việc, tên, vai trò, phòng ban và người quản lý. Với Sale Executive, chọn Sale Manager phụ trách; với Sale Manager, chọn Giám đốc hoặc Admin. Chỉ Admin tạo lời mời và cấp vai trò.
3. Chọn hạn dùng trong khoảng 1–30 ngày. Nên dùng 7 ngày cho nhân sự mới; cấp lại nếu hết hạn. Không dùng một liên kết chung cho nhiều người.
4. Tạo lời mời. Admin có thể **sao chép liên kết** để gửi qua kênh đã thống nhất, hoặc bấm **Gửi email** nếu SMTP đã được cấu hình. Tạo lời mời không tự gửi email.
5. Người nhận mở liên kết, đăng nhập Google bằng đúng email được mời hoặc đăng nhập/đăng ký bằng Email/Mật khẩu. Tài khoản email mới cần xác minh email trước.
6. Màn hình xác nhận hiển thị vai trò, phòng ban, team và hạn dùng. Nhận lời mời thành công sẽ kích hoạt đúng hồ sơ và đánh dấu lời mời đã dùng trong cùng transaction.

Người dùng đã ACTIVE hoặc SUSPENDED không dùng lời mời để đổi quyền hay tự mở khóa. Admin thực hiện các thay đổi đó trong quản lý thành viên; Giám đốc chỉ gán quản lý trong phạm vi Sales đã quy định.

## Xử lý các tình huống thường gặp

| Tình huống | Cách xử lý |
| --- | --- |
| Đăng nhập nhầm email | Đăng xuất và chọn tài khoản trùng email trên lời mời. Không sửa email trong đường dẫn. |
| Email chưa xác minh | Xác minh email, tải lại trạng thái, rồi nhận lời mời. |
| Hết hạn hoặc đã thu hồi | Admin cấp lại; mã mới làm liên kết cũ không còn hợp lệ. |
| Đã nhận lời mời | Đăng nhập bình thường; không nhận lại hoặc cấp lại lời mời đã dùng. |
| SMTP chưa cấu hình | Dùng Copy link. Việc thiếu SMTP không làm mất lời mời. |
| Gửi email đang chờ hoặc chưa rõ kết quả | Bấm kiểm tra kết quả; hệ thống giữ cùng mã gửi và không tự gửi lại. |
| Muốn gửi lại sau khi đã gửi thành công | Admin chủ động bấm gửi lại; đây là một lần gửi mới. |
| Quản lý trong lời mời bị khóa hoặc đổi vai trò | Hệ thống chặn gửi và nhận; Admin thu hồi, tạo lại lời mời với quản lý đang hoạt động đúng cấp. |
| Nhân sự chuyển team | Cập nhật quản lý trực tiếp; phạm vi truy cập và danh bạ cập nhật theo hồ sơ cloud. |

## Những kiểm tra bảo vệ luồng nhận lời mời

- Email phải được xác minh và khớp email của lời mời sau chuẩn hóa chữ thường.
- Lời mời phải còn hạn, còn PENDING và đúng mã hiện tại.
- Tạo/cập nhật hồ sơ và tiêu thụ lời mời là một thao tác atomic; client không tự đưa vai trò khác vào hồ sơ.
- Không cấp super_admin thông qua lời mời tự nhận.
- Bản ghi hồ sơ ACTIVE/SUSPENDED không được lời mời ghi đè.
- Thay đổi vai trò, quản lý hoặc trạng thái đang ghi cục bộ chưa được dùng làm quyền truy cập; ứng dụng chờ xác nhận cloud.
- Khi đổi tài khoản, đăng xuất hoặc mất quyền, projection cũ được dọn và các callback của phiên cũ bị bỏ qua.

## Kiểm tra trước khi mời nhân sự thật

Admin kiểm tra APP_URL trỏ đúng tên miền HTTPS, tên miền nằm trong Firebase Authentication Authorized domains, Google provider và Email/Password được bật nếu sử dụng, SMTP đã xác minh sender, và Firestore rollout v2 đã hoàn thành. Không cần yêu cầu nhân sự cung cấp mật khẩu cho Admin.

Xem [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), [BACKEND_READINESS.md](BACKEND_READINESS.md) và [PRODUCTION_PREPARATION.md](PRODUCTION_PREPARATION.md).
