# Lưu bản gốc chat và chứng từ — candidate 29/12/2026

Tiếp nối remote `b91834d44ed40c31ffc99193dfea47f313deaf77`, repository `chisvanw-ui/SRVN`, giữ version `0.0.0` và Firebase hiện tại. Đây là source triển khai trên PC Windows chạy liên tục. Chưa cài lên PC, chạy migration production, thay DNS hoặc bật tunnel.

## Hành vi đã triển khai

- Kho chứng từ yêu cầu chọn tệp thật; máy chủ lưu bytes rồi mới trả thành công. Phiên bản mới cần tệp mới và revision hiện tại. Có thể tải đúng từng phiên bản với tên tệp, MIME, kích thước và SHA-256 của bản gốc.
- Sunrise Connect và khung chat nhanh dùng cùng cơ chế: tối đa 4 tệp/tin, 10 MiB/tệp; File nằm trong RAM của composer, không trong business state hay recovery cache. Khi request lỗi, giữ File và mã thao tác để thử lại trong cùng phiên.
- Upload tệp và gửi tin nhắn là hai bước được xác nhận riêng. Nhận receipt upload không đồng nghĩa tin nhắn đã được Firestore xác nhận. Tin nhắn cloud giữ trạng thái SENDING đến khi có ACK/snapshot.
- Sau khi gửi, client không được thay, xóa hoặc đổi thứ tự danh sách attachment. Sửa nội dung, reaction, pin, trạng thái đã đọc và xóa mềm vẫn giữ nguyên metadata tệp; tin đã xóa mềm ẩn thao tác tệp và bị backend từ chối tải. Chỉ backend được chuyển bytes inline cũ sang receipt trong giao dịch khôi phục.
- Lưu tệp chat vào Vault mở popup chọn phạm vi chia sẻ và xác nhận. Đây là bản sao độc lập theo quyền chứng từ đã chọn; người xác nhận phải đang đọc được tệp nguồn. Không tự tạo chứng từ PUBLIC_TEAM từ DM/private chat.
- Không tạo bản `.txt` tóm tắt thay cho tệp gốc, không sinh checksum giả. Thiếu/hỏng tệp phải trả lỗi, không trả HTTP 200 hoặc toast thành công.

## Nơi lưu và quyền

`SRVN_FILES_DIR` là đường dẫn tuyệt đối đã tồn tại ngoài source, release, public và dist. PC dùng `C:\ProgramData\SunriseBusinessOS\files`; bộ cài xác nhận NTFS và cấp LOCAL SERVICE Modify riêng thư mục này. Runtime config, ADC và tunnel token vẫn ở vùng riêng chỉ đọc đối với dịch vụ.

Mỗi object có tên `fil_<64 hex>.blob`. Tên do người dùng nhập không bao giờ được dùng làm đường dẫn trên ổ đĩa. Backend từ chối symlink/junction, kiểm tra dung lượng trống dự phòng 1 GiB, ghi tệp tạm và fsync, công bố object hoàn chỉnh bằng hard link không ghi đè rồi kiểm tra hash. Mọi lần `put()` thành công, kể cả retry thấy object đã tồn tại, đều phải tự hoàn tất flush file đích; không dựa vào writer khác đang chạy. Triển khai này fsync cả thư mục trên POSIX; trên Windows chỉ fsync tệp. Cần nghiệm thu NTFS, reboot và khôi phục trên PC thật; kiểm thử Linux không chứng minh khả năng chống mất điện của phần cứng.

Firestore chỉ lưu metadata mới:

| Vị trí | Nội dung / quyền |
| --- | --- |
| `private_files/{fileId}` | Receipt, SHA-256, kích thước, uploader, department, binding chat/document, fingerprint chống trùng; chỉ backend Admin SDK đọc/ghi. Client kể cả Admin bị rules từ chối trực tiếp. |
| `workspace_records` / `document` | Metadata chứng từ và các phiên bản có fileId; tạo chứng từ và sửa versions/currentVersion chỉ qua backend. Metadata thông thường giữ quyền hiện có. |
| `workspace_records` / `chat_message` | Receipt của attachment; tối đa 4 tệp mới, không có bytes/base64 mới. |
| `audit_logs` | Upload, phiên bản, khôi phục bản cũ hoặc sao chép Vault; ghi cùng transaction với metadata. |

Mọi endpoint kiểm tra Firebase ID token, ACTIVE membership và Admin marker khi áp dụng. Transaction tải lên kiểm tra lại hồ sơ/quyền và readiness marker sau khi ghi bytes. Tải xuống dùng document/version hoặc thread/message/attachment thật, không dùng fileId như bằng chứng quyền. DM chỉ hai người tham gia, kể cả Admin cũng không được tải tệp nếu ngoài cuộc trò chuyện. Phòng ban, finance và confidential giữ scope hiện có. Chặn tệp bị tombstone, message đã xóa và tham chiếu không thuộc nguồn.

## API

Upload binary dùng `Content-Type: application/octet-stream`, header `X-Sunrise-File-Metadata` là JSON UTF-8 mã hóa base64url không padding, tối đa 8192 ký tự. Metadata chứa operationId UUID ổn định, tên tệp, MIME và context. Chỉ retry cùng ID khi cùng nội dung/thông tin. Một ID dùng cho nội dung khác trả `409 OPERATION_CONFLICT`.

| Endpoint | Mục đích |
| --- | --- |
| `POST /api/files/chat` | Lưu bytes trước khi gửi message; trả file receipt và attachment. |
| `POST /api/files/documents` | Tạo chứng từ hoặc thêm phiên bản theo expectedRevision; trả document, revision và file receipt. |
| `POST /api/files/vault-copy` | JSON gồm nguồn, document metadata, operationId và `confirmShare: true`; copy bản gốc sau xác nhận phạm vi chia sẻ. |
| `POST /api/files/legacy-chat-import` | JSON nguồn threadId/messageId/attachmentId; khôi phục đúng bytes inline cũ còn tồn tại trên Firestore. Idempotent theo nguồn/nội dung. |
| `GET /api/files/documents/:id/versions/:version` | Tải bản gốc của đúng phiên bản còn được phép đọc. |
| `GET /api/files/chat/:threadId/messages/:messageId/attachments/:attachmentId` | Tải bản gốc của attachment trong message đã xác nhận. |

Download có `Content-Disposition: attachment`, `Cache-Control: private, no-store`, `Vary: Authorization`, `nosniff`, Content-Length và SHA-256 thực. Client kiểm tra kích thước/hash trước khi mở liên kết tải, đồng thời bỏ kết quả nếu account/phạm vi đã đổi. Không có URL public hoặc token trên query string. Backend giới hạn 2 upload và 6 download đang xử lý, kèm rate limit theo UID. Download có deadline 90 giây để kết nối treo không chiếm hết lượt tải vô hạn; slot chỉ được trả khi cả backend và response đã kết thúc/đóng.

Loại hỗ trợ: PDF, PNG, JPEG, WebP, XLS/XLSX, DOC/DOCX, TXT/CSV, gồm Unicode Text/CSV UTF-16 có BOM từ Excel trên Windows. Backend kiểm tra extension, MIME và signature cơ bản của ảnh/PDF/Office; đây không phải chứng nhận tệp đã được quét malware. Không tự chạy hoặc render inline nội dung người dùng tải lên.

## Bảo toàn dữ liệu cũ

Không thể tái tạo bản gốc từ tên file, kích thước, preview hoặc checksum giả. Những bản chỉ còn metadata phải được tải lại từ nguồn còn tồn tại, thành phiên bản mới; lịch sử metadata cũ được giữ nguyên.

Với chat còn exact base64 trên Firestore, thao tác khôi phục có chủ đích sẽ kiểm tra quyền, validate bytes và lưu vào ổ đĩa, sau đó transaction ghi receipt + audit và thay đúng attachment. Chỉ xóa trường inline cũ sau commit thành công. Nếu disk/transaction lỗi, bản gốc inline giữ nguyên; mã attachment trùng/không rõ ràng bị từ chối để bảo toàn cả hai bản. Các attachment khác trong cùng message không bị xóa. Generic client sync bị chặn khi còn legacy bytes; receipt giả không cho phép xóa bản cũ.

Cache trình duyệt cũ có bytes được bảo toàn tại key cũ, không tự ghi đè/xóa; business state và cache mới không chứa bytes. Bản xuất JSON workspace chỉ chứa dữ liệu/metadata, **không chứa kho originals hoặc bytes tại key cache cũ**. Trước khi xóa cache hoặc thay thiết bị, quản trị viên cần sao lưu riêng cache cũ trên đúng thiết bị và đối soát các tệp chỉ tồn tại cục bộ; chưa có công cụ import tự động cho cache chỉ tồn tại cục bộ. Chưa chạy import hoặc xóa cache trên bất kỳ thiết bị người dùng nào.

## Thứ tự triển khai và nâng cấp

1. Inventory/export dữ liệu thật và cache cũ; xác minh marker workspace v2, quyền Firebase Admin, backup metadata và originals. Không bật marker bằng dữ liệu giả.
2. Dừng mọi writer trong cửa sổ bảo trì, gồm client truy cập Firestore trực tiếp. Áp code, rules, blueprint và client tương thích cùng đợt; client cũ tạo chứng từ trực tiếp sẽ bị rules mới từ chối.
3. Tạo kho NTFS riêng, chạy Prepare/Register theo [hướng dẫn PC](PC_SELF_HOST.md). Production bắt buộc thư mục tồn tại; schema cài đặt Windows chuyển sang 2 theo quy trình nâng cấp offline, giữ secrets và originals.
4. Chạy lint/unit/rules emulator/build/browser/runtime; trên PC kiểm tra upload → tải lại → reboot → tải lại exact checksum, DM/department/finance, hết chỗ và khôi phục backup. Kiểm tra Firebase/SMTP/AI thật theo hồ sơ phát hành.
5. Chỉ mở tunnel khi CI đúng commit và các điều kiện vận hành còn thiếu đã được xác nhận. Chủ dự án đã cho phép phát hành; hiện thiếu kết nối và bằng chứng thực thi, không phải cần phê duyệt lại mục tiêu.

## Backup và khôi phục

Phải backup Firestore metadata và toàn bộ `files` tại cùng mốc đã ngừng ghi. Chỉ sao chép ZIP ứng dụng không phải backup chứng từ; chỉ export Firestore cũng không đủ. Tắt tunnel không tự ngừng các client Firestore đang mở, vì vậy cần kế hoạch ngừng toàn bộ writers và đợi request đang xử lý kết thúc trước snapshot.

Khôi phục vào thư mục/instance cô lập, giữ fileId và đường dẫn kho, rồi kiểm tra bytes, số lượng/hash, bindings và quyền trước khi chuyển người dùng. Giữ bản backup trước nâng cấp. Không tự dọn `.blob` hoặc `.part` theo tuổi: tệp không có metadata có thể là orphan sau crash/transaction thất bại; quản trị viên phải đối soát với ledger/backup trước khi quyết định xóa. API hiện không cung cấp purge originals.

## Bằng chứng kiểm thử

`privateFileStore.test.ts`: restart byte equality, concurrent writes, hash/corruption, missing bytes, path/symlink/free-space/filename/type/size.

`privateFilesService.emulator.test.ts`: giao dịch thật trên project demo loopback, retry/lost ACK, parallel versions, quyền hiện hành, DM, finance/department, giả tham chiếu, explicit Vault sharing, khôi phục legacy, trùng ID và lỗi disk/membership giữa các bước.

`privateFilesRoutes.test.ts` và `apiGates.test.ts`: HTTP binary/auth-before-body, private download headers, context routing, body caps và concurrency. Client/browser tests kiểm tra File draft, receipt, lỗi mạng, đổi phiên và tải xuống. Kết quả tích hợp cuối, commit và SHA-256 nằm trong handoff/verification của candidate; test fixtures không dùng dữ liệu production.
