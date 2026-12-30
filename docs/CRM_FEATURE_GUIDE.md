# CRM: quản lý theo mã số thuế và bàn giao khách hàng

Đợt phát triển tiếp nối candidate `108840c` của `chisvanw-ui/SRVN`. Phiên bản package giữ `0.0.0`. Các thao tác dưới đây là hành vi đã triển khai trong source candidate; cần hoàn tất rollout được duyệt trước khi sử dụng trên dữ liệu thật.

## 1. Nhập và tra cứu mã số thuế

Trong **CRM → Danh bạ**, ô tìm kiếm nhận tên, mã khách hàng hoặc MST. Dấu cách, dấu chấm và gạch nối định dạng không làm mất kết quả khớp. Danh sách vẫn chỉ chứa hồ sơ thuộc phạm vi của tài khoản.

Nút **Tra cứu MST** kiểm tra chính xác cặp MST/quốc gia trên registry của toàn CRM. Ví dụ `031.234.5678` và `0312345678` có cùng khóa tại quốc gia `VN`; mọi số 0 đầu và mã chi nhánh được giữ. Đây là đối chiếu dữ liệu CRM, không phải tra cứu cơ quan thuế hay xác nhận tình trạng pháp lý của doanh nghiệp.

Khi đã tồn tại:

- Hồ sơ trong phạm vi: có thể mở hồ sơ để tiếp tục làm việc.
- Hồ sơ ngoài phạm vi: chỉ hiện MST/quốc gia đã tra và Sales phụ trách; không trả liên hệ, doanh thu, tín dụng, hợp đồng, lịch sử chăm sóc hoặc tên/mã công ty ngoài scope. Có thể gửi yêu cầu nhận hoặc đổi khách nếu máy chủ cho phép.
- Khi hai người lưu cùng MST đồng thời, máy chủ chỉ cho một hồ sơ giữ khóa. Người còn lại thấy lỗi trùng và kết quả tra cứu được cập nhật để gửi yêu cầu.

**Chưa có MST** được lưu đúng là chưa định danh thuế, không điền MST mẫu. Hệ thống chưa thể bảo đảm phát hiện trùng cho nhóm này. Khi có thông tin, dùng **Cập nhật MST** tại hồ sơ; thao tác được kiểm tra trùng và lưu cùng registry trong transaction.

## 2. Chuyển một khách hàng

1. Mở khách mình phụ trách rồi chọn **Yêu cầu chuyển / đổi khách**, hoặc mở chức năng này từ cảnh báo trùng MST của khách cần nhận.
2. Chọn **Chuyển một khách hàng**, Sales nhận và lý do. Người yêu cầu nhận khách ngoài scope sẽ là người nhận; không được dùng luồng này để phân công khách của người khác tùy ý.
3. Kiểm tra chiều chuyển rồi gửi. Gửi yêu cầu chưa đổi người phụ trách.
4. Sales còn lại nhận popup, mở chi tiết và xác nhận đồng ý hoặc từ chối. Nếu quản lý tạo đề xuất thay hai Sales thì cả hai cần đồng ý.
5. Sau đủ đồng thuận, quản lý phù hợp nhận popup duyệt. Người duyệt phải độc lập với người tạo yêu cầu và hai bên giao/nhận. Nếu Sale Manager tạo đề nghị cho hai Sales trong team, Giám đốc/Admin khác phải duyệt; người tạo có thể hủy nhưng không được tự phê duyệt.

## 3. Hoán đổi hai khách hàng

Chọn **Hoán đổi hai khách hàng** trong cùng popup. Nếu đang xin nhận khách B, chọn khách A mình sở hữu để đổi lại. Nếu đang gửi khách A, nhập chính xác MST của khách B thuộc Sales nhận, rồi chọn kết quả đối ứng. Quản lý có phạm vi phù hợp có thể đề xuất A ↔ B mà không bắt buộc nhận một khách về mình.

Popup hiển thị cả hai chiều chuyển trước khi gửi. Hai Sales xác nhận, sau đó người quản lý độc lập duyệt. Máy chủ đổi **cả hai hồ sơ**, owner trên registry, trạng thái yêu cầu và audit trong cùng transaction. Nếu một hồ sơ hoặc phân quyền thay đổi trước duyệt, không chuyển bên nào từ yêu cầu cũ.

Việc bàn giao chỉ thay người phụ trách hồ sơ CRM. Báo giá, lô hàng và hóa đơn đã tồn tại giữ phân công hiện tại; công việc tiếp theo sử dụng quyền CRM mới theo snapshot có phân quyền.

## 4. Quyền xử lý

| Người dùng | Phạm vi |
| --- | --- |
| Sales Executive | Đọc/sửa hồ sơ mình phụ trách; gửi và phản hồi yêu cầu liên quan đến mình. Khách ngoài scope cần tra MST chính xác. |
| Sales Manager | Đề xuất hoặc chuyển trực tiếp trong team hiện tại. Duyệt yêu cầu của team khi không phải người tạo yêu cầu hoặc bên giao/nhận. |
| Giám đốc / Admin | Phạm vi toàn công ty; duyệt yêu cầu khác team khi không phải người tạo yêu cầu hoặc bên giao/nhận. Quyền Admin vẫn cần marker và hồ sơ hoạt động hợp lệ. |

Quyền chuyển trực tiếp trong team đã có của Manager vẫn được giữ qua **popup xác nhận có lý do**. API kiểm tra lại cả chủ cũ và người mới; Sales không có đường ghi `ownerId` trực tiếp.

## 5. Popup, trạng thái và thử lại

Tab **Yêu cầu** có danh sách đang xử lý và lịch sử. Popup toàn ứng dụng chỉ mở khi máy chủ cho phép người hiện tại đồng ý hoặc duyệt. Một phiên chỉ tự nhắc một lần cho mỗi phiên bản yêu cầu; vẫn có thể mở lại trong danh sách. Danh sách phân trang 30; nút tải thêm xuất hiện khi còn trang tiếp.

Tab đang hiển thị được kiểm tra định kỳ mỗi 60 giây, thêm lần cập nhật khi quay lại cửa sổ và sau thao tác; tab trình duyệt ẩn không chạy lượt đọc định kỳ. Lịch sử chỉ tải khi chọn xem hoặc yêu cầu tải lại, không dùng làm nguồn popup. Đây là thông báo trong ứng dụng, chưa có email/push hệ điều hành riêng cho CRM.

| Trạng thái | Cách xử lý |
| --- | --- |
| Chờ Sales xác nhận | Bên liên quan xem chi tiết, đồng ý hoặc từ chối; người tạo có thể hủy. |
| Chờ quản lý duyệt | Chờ người duyệt độc lập có đủ phạm vi. |
| Đã hoàn tất | Thay đổi đã được máy chủ commit; danh bạ cập nhật từ Firestore. |
| Đã từ chối / Đã hủy | Không thay người phụ trách; lịch sử giữ lý do. |
| Dữ liệu đã thay đổi (`STALE`) | Rà soát khách hàng/team/phiên bản hiện tại rồi tạo yêu cầu mới. Không áp dụng bản cũ. |

Khi mất kết nối, form giữ thông tin và mã thao tác để gửi lại cùng nội dung. Double click được chặn; phản hồi thiếu xác nhận không được coi là thành công. Đổi tài khoản/phiên hoặc phạm vi làm dọn popup, kết quả tra và phản hồi chậm của phiên cũ.

Nếu có thông báo danh mục MST chưa sẵn sàng, Admin cần làm theo [CRM_IDENTITY_ROLLOUT.md](CRM_IDENTITY_ROLLOUT.md). Không mở quyền ghi trực tiếp hoặc bật marker chỉ để bỏ thông báo.
