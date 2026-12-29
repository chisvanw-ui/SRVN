# Tạo PDF và đính kèm email báo giá

Tính năng thuộc candidate đang review. Không có email khách hàng thật được gửi trong bộ kiểm thử.

## Quy trình sử dụng

1. Trong **Báo giá**, mở báo giá cần gửi và màn hình xem trước PDF.
2. Chọn template, bố cục, khổ giấy, ngôn ngữ Việt/Anh/song ngữ, mật độ và các tùy chọn hiển thị. Bản xem trước dùng giá bán.
3. Bấm **Đính kèm vào email**. Phần mềm tạo PDF từ lựa chọn hiện tại rồi mở màn hình soạn email, hiển thị tên file và dung lượng.
4. Kiểm tra người nhận, tiêu đề, nội dung và PDF. Muốn lưu riêng bản PDF, dùng nút tải PDF trong studio.
5. Bấm **Gửi qua SMTP** khi sẵn sàng. Bước tạo hoặc đính kèm PDF không tự gửi thư.

Vẫn có thể chọn PDF đã có sẵn trên máy. Chọn file thủ công sẽ thay attachment hiện tại; **Gỡ tệp** loại attachment khỏi bản soạn thư. File phải có đuôi `.pdf`, chữ ký PDF và dung lượng lớn hơn 0, không quá **8 MiB**.

Nếu dùng **Mở ứng dụng Mail**, trình duyệt không tự truyền attachment qua liên kết `mailto:`. Tải PDF rồi đính kèm trong ứng dụng email và chủ động xác nhận đã gửi theo quy trình hiện hữu.

## Khi nội dung thay đổi

Attachment chỉ nằm trong bộ nhớ của phiên soạn thư, không ghi PDF/base64 vào Firestore hoặc localStorage. Tệp gắn với tài khoản, mã báo giá và revision của nội dung công khai, gồm cả thông tin công ty và tỷ giá dùng khi xuất.

- Đổi báo giá, sửa nội dung báo giá/công ty hoặc đổi tài khoản sẽ bỏ attachment không còn phù hợp. Hãy tạo lại PDF sau khi sửa.
- Đổi layout/ngôn ngữ trong lúc đang tạo, đóng màn hình, đổi phiên Firebase hoặc unmount sẽ bỏ kết quả tạo cũ.
- Phản hồi SMTP muộn của nội dung cũ không đánh dấu báo giá vừa sửa thành SENT.
- Giá mua, lợi nhuận và ghi chú duyệt nội bộ không nằm trong revision công khai; metadata revision/tài khoản không được gửi kèm SMTP. SMTP chỉ nhận tên file, base64 và loại PDF.

Trên mobile, tên tệp dài được xuống dòng; nút gửi và gỡ tệp nằm trong chiều rộng màn hình.

## Kiểm chứng và giới hạn

Unit tests kiểm tra dữ liệu attachment, giới hạn file, StrictMode và các race đổi quotation/tài khoản/phiên. Browser fixture tạo báo giá tổng hợp 70 dòng, tải PDF, đính kèm trực tiếp, đổi nội dung cùng phiên bản và đổi quotation. Browser chặn mọi request ra ngoài loopback; không gọi SMTP hoặc Firestore thật.

Kiểm tra SMTP/TLS/sender và việc người nhận nhận được attachment cần thực hiện riêng trên môi trường được phê duyệt. Kết quả chi tiết ở [QA_CANDIDATE.md](QA_CANDIDATE.md).
