# Mời thành viên vào Sunrise Business OS

Tài liệu mô tả bản thay đổi đang được review. Luồng này chỉ dùng với hệ thống đã triển khai đồng bộ code và Firestore rules tương ứng. Chưa có lời mời hoặc email thật nào được gửi trong quá trình phát triển.

## Luồng đề xuất cho đội khoảng 15 người

1. Admin vào **Cài Đặt Hệ Thống & Phân Quyền → Người dùng & RBAC → Mời thành viên vào công ty**.
2. Nhập email công việc, tên, vai trò, phòng ban và người quản lý. Với Sale Executive, chọn Sale Manager phụ trách; với Sale Manager, chọn Giám đốc hoặc Admin. Chỉ Admin tạo lời mời và cấp vai trò.
3. Chọn hạn dùng trong khoảng 1–30 ngày. Nên dùng 7 ngày cho nhân sự mới; cấp lại nếu hết hạn. Không dùng một liên kết chung cho nhiều người.
4. Tạo lời mời. Admin có thể **sao chép liên kết** để gửi qua kênh đã thống nhất, hoặc bấm **Gửi email** nếu SMTP đã được cấu hình. Tạo lời mời không tự gửi email.
5. Người nhận mở liên kết, đăng nhập Google bằng đúng email được mời hoặc đăng nhập/đăng ký bằng Email/Mật khẩu. Tài khoản email mới cần xác minh email trước.
6. Màn hình xác nhận hiển thị vai trò, phòng ban, team và hạn dùng. Nhận lời mời thành công sẽ kích hoạt đúng hồ sơ và đánh dấu lời mời đã dùng trong cùng transaction.

Người dùng đã ACTIVE hoặc SUSPENDED không dùng lời mời để đổi quyền hay tự mở khóa. Admin thực hiện các thay đổi đó trong quản lý thành viên; Giám đốc chỉ gán quản lý trong phạm vi Sales đã quy định.

## Mời nhiều nhân sự từ một danh sách

Trong cùng mục **Mời thành viên vào công ty**, Admin dùng khung **Mời nhiều thành viên từ danh sách**:

1. Chọn vai trò, phòng ban, quản lý và hạn dùng ở các trường phía trên. Các lựa chọn này áp dụng cho lượt tạo tiếp theo; không cấp Admin qua lời mời.
2. Dán mỗi người một dòng, tối đa **30 dòng không rỗng**, kể cả các dòng trùng hoặc sai. Có thể dùng email thuần, `Nguyễn An <an@example.com>`, hoặc dán hai cột **Tên + Email** từ Excel. Dòng trống được bỏ qua; hệ thống không tự cắt bỏ người thứ 31.
3. Kiểm tra danh sách xem trước: **Hợp lệ**, **Trùng / đã có**, **Không hợp lệ**. Email được chuẩn hóa chữ thường; tài khoản ACTIVE/SUSPENDED và mọi lời mời đã tồn tại đều được loại khỏi lượt tạo. Lời mời cũ, kể cả đã hết hạn hoặc thu hồi, không bị ghi đè hay cấp mã mới bởi chức năng nhập danh sách.
4. Bấm **Tạo N lời mời** để xác nhận tạo đúng các dòng hợp lệ. Hệ thống tạo từng lời mời, hiển thị kết quả riêng và giữ các dòng đã thành công khi một dòng khác lỗi. Các trường phân công phía trên được khóa trong lúc đợt đang chạy.
5. Nếu có lỗi, kiểm tra chi tiết, kết nối và phân công. Có thể chỉnh lựa chọn phía trên rồi bấm **Thử lại N dòng thất bại**; chỉ các dòng thất bại được xử lý lại, các dòng thành công giữ nguyên vai trò và mã đã tạo. Transaction kiểm tra bản ghi cloud hiện tại để không thay đổi lời mời vừa được người khác tạo trong lúc thao tác.
6. Bấm **Sao chép link** từng người hoặc **Sao chép N liên kết** để chia sẻ qua kênh đã thống nhất. Nếu trình duyệt chặn clipboard, nội dung được hiển thị để sao chép thủ công. Đợt tạo không tự gửi SMTP; muốn gửi email, Admin dùng nút **Gửi email** riêng trong danh sách lời mời như luồng đơn.

**Nhập danh sách mới** chỉ xóa bản xem trước/kết quả đang hiển thị; các lời mời đã tạo vẫn nằm trong danh sách cloud bên dưới. Sau khi đổi tài khoản, đăng xuất hoặc mất quyền Admin, hệ thống dừng các dòng tiếp theo và xóa bản nháp/kết quả của phiên cũ khỏi giao diện. Một transaction đã được gửi có thể hoàn tất; sau khi đăng nhập lại, kiểm tra danh sách lời mời hiện có trước khi chạy lại. Không có thao tác tự thu hồi các lời mời đã tạo thành công.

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
