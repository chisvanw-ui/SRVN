# Firestore v2 — dữ liệu, phân quyền và kế hoạch chuyển đổi

## Trạng thái

Đây là **mã nguồn ứng viên**. Không có rules, index, readiness marker hoặc bản ghi nghiệp vụ nào được triển khai/ghi lên Firebase thật trong đợt này. Production vẫn cần chủ dự án cho phép riêng. Không dùng kết quả Emulator để khẳng định cấu hình Enterprise, IAM hoặc dữ liệu thật đã được kiểm thử.

## Hợp đồng v2

`workspace_records` giữ nguyên document ID được tính bởi `workspaceDocId(kind, entityId)` và 18 loại bản ghi. `payload` chuyển từ chuỗi JSON thành map để Rules đọc được trường sở hữu/trạng thái thực tế. Adapter trên frontend vẫn trả `payload: string` cho cơ chế so sánh state cũ.

| Trường | Quy tắc |
|---|---|
| `schemaVersion` | Luôn bằng `2` |
| `payload.id` hoặc `payload.code` cho cảng | Trùng `entityId` |
| `ownerId` | CRM trùng `payload.ownerId`; quotation/shipment trùng `payload.salesOwnerId` |
| `revision` | Tạo bằng 1, cập nhật tăng đúng 1; từ chối phiên ghi cũ |
| `deleted` | Xóa mềm giữ đầy đủ payload/owner, không dùng payload `{}` |
| `readerIds`, `visibility`, `departmentId` | Metadata được Rules đối chiếu với nội dung channel/document và quyền hiện tại |
| `channelId` | Document ID của thread cha, đối với `chat_message` |
| `financeOnly` | Đánh dấu channel phê duyệt Profit/document Finance để truy vấn cùng điều kiện |
| `updatedBy`, `updatedAt` | UID thực hiện và server timestamp |

Admin/Giám đốc/Pricing/Finance giữ phạm vi đọc nghiệp vụ tương ứng. Sales chỉ đọc/ghi bản ghi mình; Manager đọc team trực thuộc và chuyển CRM trong team. Quyền team được kiểm tra với profile người sở hữu hiện tại, không dựa vào một `teamManagerId` sao chép có thể cũ. Danh bạ realtime làm frontend thay truy vấn khi phân công thay đổi.

Invoice chỉ Finance/Admin ghi; Giám đốc đọc và duyệt Profit theo Maker-Checker. Thay chi phí/commission shipment phải đặt `profitApproved=false`. Thay giá báo giá phải xóa thông tin phê duyệt cũ và trở lại trạng thái chưa duyệt; người duyệt thực hiện một thao tác riêng.

DM chỉ hai người tham gia đọc, kể cả Admin không tham gia cũng bị chặn, giữ chính sách riêng tư hiện có của Connect. Private channel giữ phạm vi participants/Admin/Giám đốc/cùng phòng ban như `connectEngine`. Message kiểm tra thread cha hiện tại, nên việc gỡ thành viên không phụ thuộc bản sao ACL cũ trên message. Mẫu PDF và ngân hàng lịch tàu vẫn ở collection riêng.

## Truy vấn và đồng bộ cho khoảng 15 nhân sự

- Bỏ truy vấn global `limit(800)` có thể âm thầm bỏ sót bản ghi cũ. Listener lấy đầy đủ phạm vi đã được cấp, theo nhóm nghiệp vụ và owner; tối đa 5 owner hoặc thread ID trong mỗi nhóm.
- Firestore Rules không lọc kết quả thay client: query phải mang `schemaVersion`, `kind`, `ownerId`/`visibility`/`readerIds` phù hợp. Xem [tài liệu query chính thức](https://firebase.google.com/docs/firestore/security/rules-query).
- Batch ghi tối đa 5 bản ghi để có dư số lần Rules đọc profile/chính sách/thread. Một batch thất bại không bị tách thành các ghi riêng làm mất tính nguyên tử. [Giới hạn và kiểm tra atomic operations](https://firebase.google.com/docs/firestore/manage-data/transactions).
- Chỉ bản ghi đã được máy chủ xác nhận mới cập nhật baseline. Lỗi mạng có tối đa ba lần thử lại; stale revision/quyền bị từ chối không bị ghi đè mù.
- Snapshot nhận được bị thiếu do đổi phạm vi sẽ thay/prune projection. Không giữ cache của team cũ. Khi listener lỗi, dữ liệu hiển thị bị gỡ và upload dừng; chỉ phục hồi bằng subscription được máy chủ xác nhận.
- Khi đổi tài khoản, state nghiệp vụ bắt đầu rỗng; cache global hoặc cache tài khoản cũ không trở thành draft mới và không tự upload. Cache cloud dùng khóa theo Firebase UID. BroadcastChannel QA cục bộ không chạy trong cloud mode.
- Nếu có sửa cùng bản ghi trên hai máy, giá trị remote mới được hiển thị và draft cạnh tranh được đưa vào `recoveryDrafts` của bản sao lưu. Không tự chọn ai thắng bằng ghi đè.
- Recovery chỉ lưu draft chưa ACK (không lặp toàn bộ snapshot đã lưu); loại `sessionToken`, khử bản trùng và có bộ nhớ theo UID dự phòng. Khi localStorage hết quota/bị chặn, banner nói rõ draft chỉ còn trong phiên hiện tại và cần xuất bản sao lưu trước khi đóng trang.
- `firestore.indexes.json` chứa candidate composite indexes; payload lớn không được tự động index mọi trường. Index riêng `payload.timestamp` phục vụ tối đa 40 message gần nhất cho AI backend.

Các listener vẫn nạp toàn bộ bản ghi thuộc phạm vi được phép để giữ tổng hợp BI/Finance hiện tại chính xác. Chưa đo tải thực tế 15 trình duyệt đồng thời hoặc tập 10.000 shipment trên Firestore Enterprise. Khi dữ liệu tăng lớn cần phân trang theo module với yêu cầu nghiệp vụ rõ; không dùng giới hạn cắt dữ liệu âm thầm.

## Chuyển đổi offline, không ghi Firebase

Script không import SDK Firebase, không đọc credential và không có chế độ `--apply`:

```bash
node --import tsx scripts/plan-workspace-v2.ts --input reviewed-export.json
node --import tsx scripts/plan-workspace-v2.ts --input reviewed-export.json --output workspace-v2-review-plan.json
```

Lệnh đầu chỉ in số lượng. `--output` tạo file mới với chế độ exclusive, không ghi đè backup. Đầu vào JSON có:

```json
{
  "records": [
    {
      "docId": "customer__customer-real-id",
      "kind": "customer",
      "entityId": "customer-real-id",
      "payload": "{\"id\":\"customer-real-id\",\"ownerId\":\"firebase-uid\"}",
      "deleted": false,
      "updatedBy": "firebase-uid"
    }
  ],
  "users": []
}
```

Ví dụ chỉ minh họa format; không upload nó làm dữ liệu thật. `users` cần danh bạ được chủ dữ liệu xác minh theo `UserAccount` (id, role, managerId, departmentId, email và trạng thái); không dùng tài khoản mẫu. Firestore managed export dạng binary không phải đầu vào trực tiếp: quản trị viên cần chuẩn bị JSON từ backup được phép, bảo toàn document ID, payload và timestamp.

Output giữ cả `original` lẫn dữ liệu đề xuất, kèm SHA-256 của file đầu vào. Record không rõ owner, thiếu directory, JSON hỏng, email không khớp người sở hữu, legacy tombstone `{}` hoặc ID trùng được giữ nguyên trong `quarantined`; không đoán và không xóa. Exit code 2 báo cần xử lý các mục cách ly. `readyForReview=true` chỉ nghĩa script không còn mục cách ly, không phải phê duyệt triển khai.

## Trình tự rollout phải được phê duyệt riêng

1. Chốt backup Firestore và các draft còn trên máy nhân sự; ghi nhận số lượng, checksum, danh bạ/team và trạng thái phê duyệt. Chuẩn bị môi trường riêng có dữ liệu đã được phép.
2. Kiểm thử candidate rules/index/frontend/backend trên môi trường riêng, gồm các tài khoản đúng vai trò và Firebase database ID Enterprise thực tế. Chạy Emulator trước, sau đó kiểm tra query/index trên môi trường riêng.
3. Trong cửa sổ bảo trì được phép, dùng candidate `firestore.maintenance.rules` (deny client reads/writes) để ngừng client cũ. Trusted Admin SDK/IAM phục vụ backup/chuyển đổi có quy trình riêng; Rules không bảo vệ đường Admin SDK. Không mở quyền ghi rộng trong giai đoạn chuyển đổi.
4. Chạy script offline trên bản backup, giải quyết từng mục cách ly, kiểm tra round-trip mọi payload và mapping owner. Thao tác ghi migration thật phải được kiểm tra và cấp phép riêng; repository này không tự thực hiện.
5. Dùng quy trình quản trị đã được phép để ghi dữ liệu v2, index và code mới, rồi đối chiếu toàn bộ số lượng/giá trị/ACL. Đặt `settings/workspace_sync` với `schemaVersion:2`, `migrationCompleted:true`, `updatedBy` và server timestamp **chỉ sau khi hoàn tất kiểm tra**.
6. Áp dụng rules v2, mở lại truy cập, chạy kiểm tra theo từng vai trò (đọc khác team, chuyển CRM, Maker-Checker, DM, chứng từ riêng, lời mời) và xác nhận dữ liệu trên nhiều máy. Frontend gặp marker thiếu/false sẽ hiển thị `MIGRATION_REQUIRED` và không upload cache.
7. Nếu thất bại, quay lại maintenance deny. Khôi phục toàn bộ snapshot đã kiểm chứng với code tương thích trong trạng thái đóng. Không chỉ rollback frontend trong khi database/rules đang khác schema và không đưa rules cũ rộng quyền trở lại như cách khôi phục nhanh.

## Kiểm thử thực thi

```bash
npm run lint
npm test
npm run build
npx eslint firestore.rules
npm run test:rules
```

Emulator dùng `demo-srvn-rbac`/`demo-srvn-ledger` và localhost, không project thật; CLI hiện tại yêu cầu JDK 25 trở lên. Test rules được đánh dấu skip khi không có `FIRESTORE_EMULATOR_HOST`, vì vậy `npm test` đơn lẻ không thay thế `npm run test:rules`. [Hướng dẫn Emulator chính thức](https://firebase.google.com/docs/firestore/security/test-rules-emulator).

Các unit fixture/snapshot là dữ liệu tổng hợp trong bộ test riêng; không được dùng thay dữ liệu Firestore của doanh nghiệp. Không có SMTP/email thực tế nào được gửi bởi các kiểm thử này.
