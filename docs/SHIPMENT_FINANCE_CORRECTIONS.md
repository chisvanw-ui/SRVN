# Sửa luồng báo giá → lô hàng → hóa đơn, thanh toán

Phạm vi candidate ngày 29/12/2026. Các thay đổi bên dưới không tự cập nhật dữ liệu Firestore đang có và không gửi thư, gọi ngân hàng hoặc phát hành hóa đơn thuế qua nhà cung cấp ngoài.

## 1. Bảo toàn giá trị báo giá khi tạo lô hàng

Trước sửa, `buildShipmentFromQuotation` chỉ chép từng dòng giá mua/bán, bỏ chiết khấu và overhead. Fixture `QT-2026-0412` cho thấy báo giá bán ròng **25.045,50 USD**, GP **2.441,02 USD**, net profit **2.046,92 USD**; lô hàng cũ lại có doanh thu **26.644,15 USD** và net profit **3.635,70 USD**.

Luồng mới có các quy tắc sau:

- Làm tròn tổng từng dòng theo đơn vị tiền tệ gốc trước khi quy đổi USD, dùng cùng cách cho báo giá và lô hàng.
- Giữ dòng giá gốc, thêm một dòng `DISCOUNT` bằng USD với giá bán âm và giá mua bằng 0. Chiết khấu phần trăm hoặc số tiền cố định chỉ áp dụng một lần; mức chiết khấu được giới hạn ở doanh thu gộp như financial engine hiện hữu.
- Sao chép `Quotation.overheadUsd` vào trường tùy chọn `Shipment.overheadUsd`. Trường này là chi phí nội bộ, được trừ sau commission khi tính net profit; không cộng vào AP của hãng tàu.
- Lô hàng lịch sử thiếu `overheadUsd` tiếp tục tính bằng 0. Không suy lại giá trị từ báo giá có thể đã được sửa sau này.
- Sửa, thêm hoặc xóa overhead phải mở lại duyệt lợi nhuận như khi sửa `costLines` hoặc `commissionRate`. Quyền Maker-Checker hiện hữu được giữ nguyên.
- Từ chối chuyển đổi khi thiếu phương án được chọn, thiếu dòng giá, số lượng không hợp lệ hoặc tỷ giá ngoại tệ không hợp lệ.

Sau sửa, fixture trên có cùng doanh thu, GP, overhead **150 USD** và net profit giữa báo giá và lô hàng. Hóa đơn AR dùng doanh thu sau chiết khấu; AP dùng giá mua thực tế, không gồm overhead nội bộ.

## 2. Dữ liệu vận hành và chống tạo trùng

Thông tin chưa có nguồn xác nhận được để trống: booking, B/L, tàu/chuyến, biển số xe, ETD/ETA, số container, seal và thời gian các mốc tương lai. Không còn tự gán `MSC AURORA`, `426E`, biển số hoặc số vận đơn mẫu.

Loại và số lượng container từ báo giá được giữ dưới dạng vị trí chờ nhập số. Khi ghi nhận container thật, hệ thống điền vào vị trí cùng loại trước khi thêm năng lực mới. ID vị trí được giữ; container trùng số trong cùng lô không được thêm lần nữa. TEU dùng bảng quy đổi hiện hữu, bao gồm **45HC = 2,25 TEU**. Seal, trọng lượng, VGM và CBM không có mặc định mẫu; giá trị chưa biết hiển thị chờ cập nhật hoặc dấu gạch ngang.

ID lô hàng mới được suy ra ổn định từ ID báo giá, không dựa trên thời điểm bấm nút hoặc số lô hàng nhìn thấy trong team. Hai máy cùng tạo từ một báo giá dùng cùng địa chỉ document; revision/create rules từ chối bản tạo cạnh tranh. Lô đã tồn tại giữ nguyên ID và mã công việc cũ. Báo giá đã có `convertedShipmentId`, hoặc có bản ghi lô hàng lưu trữ đã được xác nhận, không được tự tạo lại và ghi đè lịch sử.

## 3. Hóa đơn và thanh toán

Hóa đơn toàn bộ từ lô hàng có ID ổn định theo **lô hàng + AR/AP**. Thao tác lặp trả hóa đơn hiện hữu, giữ nguyên mã, số tiền và lịch sử thanh toán; không tự phát hành thêm một hóa đơn toàn bộ. Cũng chặn tạo lại khi metadata cloud đã xác nhận hóa đơn tương ứng đang được lưu trữ. Mô hình đối tác AP hiện hữu không thay đổi.

Thanh toán mới phải là số USD dương, tối đa hai chữ số thập phân và không vượt số dư. Cùng một giá trị cent được ghi vào `paidUsd` và `payments[]`; không còn cắt tổng đã trả nhưng giữ số tiền lớn hơn trong sổ chi tiết. Số dư còn **0,01 USD** vẫn là `PARTIAL` và có thể thanh toán nốt.

Mỗi lần mở form có ID thanh toán nội bộ riêng. Retry cùng ID và nội dung không thêm bút toán; dùng lại ID với nội dung khác bị từ chối. Số tham chiếu ngân hàng để trống nếu chưa được nhập, không tự sinh mã `TX` thay cho chứng từ thật.

Hệ thống từ chối ghi tiếp nếu số dư lỗi, ledger trùng ID, tổng ledger vượt `paidUsd` hoặc dữ liệu không đúng kiểu. Opening balance đã nhập trước đây có thể lớn hơn phần lịch sử chi tiết đang lưu; phần thiếu không được tự tạo thành giao dịch giả. Hai thao tác tài chính từ sự kiện UI xác nhận kết quả sau khi state cục bộ đã áp dụng để không báo thành công khi một thao tác cạnh tranh bị từ chối. Trong phiên cloud, thông báo nêu rõ **đang chờ đồng bộ**; đây không phải xác nhận Firestore đã lưu.

## 4. Biểu đồ và đối soát dữ liệu cũ

Dòng tiền theo tháng chỉ cộng `payments[].amountUsd` vào tháng của ngày thanh toán, tách AR thu và AP chi. Khung mặc định gồm sáu tháng tính theo múi giờ Việt Nam. Không còn cộng số mẫu vào dữ liệu thật và không suy ngày giao dịch từ `paidUsd` hoặc ngày xuất hóa đơn. Invoice có nguyên tệ khác USD vẫn dùng số USD đã ghi trong payment, không quy đổi lần thứ hai.

Trước phát hành trên dữ liệu thật, cần đối soát riêng những lô/hóa đơn đã tạo bằng luồng cũ, đặc biệt lô có chiết khấu, overhead, nhiều hóa đơn toàn bộ cùng loại hoặc lịch sử thanh toán lệch tổng. Candidate không tự sửa, xóa hay hợp nhất các bản ghi này.

## 5. Kiểm tra

Regression tests nằm trong `logisticsEngine.test.ts`, `financeLedger.test.ts`, `workspaceCloudSync.test.ts`, nhóm PDF, UI vận hành/tài chính và `tests/firestore.emulator.test.ts`. Có ca nhiều tiền tệ, làm tròn, chiết khấu, overhead, nguồn dữ liệu vận hành, container chờ, 45HC, invoice/payment retry, overpayment, cent cuối, opening balance và tạo document cạnh tranh.

Chạy `npm run lint`, `npm test`, `npm run build`, `npx eslint firestore.rules` và `npm run test:rules` trước phát hành. Kết quả kiểm tra tổng hợp và giới hạn môi trường nằm trong tài liệu QA hiện hành; kiểm thử cục bộ không thay cho backup, đối soát dữ liệu và xác minh quyền production.
