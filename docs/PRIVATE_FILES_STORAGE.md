# Lưu bản gốc chat và chứng từ — cloud candidate 30/12/2026

Tiếp nối remote `df6ab69adb41668d930e4b13777f16492d4a8018`, repository `chisvanw-ui/SRVN`, giữ version `0.0.0` và Firebase hiện tại. Người dùng chọn chạy hoàn toàn online, không nối PC. Candidate thêm kho Supabase riêng tư; chưa tạo bucket, chuyển tệp thật hoặc phát hành candidate lên AI Studio. Xem [hướng triển khai cloud](CLOUD_ONLY_DEPLOYMENT.md).

## Hành vi đã triển khai

- Kho chứng từ yêu cầu chọn tệp thật; máy chủ lưu bytes rồi mới trả thành công. Phiên bản mới cần tệp mới và revision hiện tại. Có thể tải đúng từng phiên bản với tên tệp, MIME, kích thước và SHA-256 của bản gốc.
- Sunrise Connect và khung chat nhanh dùng cùng cơ chế: tối đa 4 tệp/tin, 10 MiB/tệp; File nằm trong RAM của composer, không trong business state hay recovery cache. Khi request lỗi, giữ File và mã thao tác để thử lại trong cùng phiên.
- Upload tệp và gửi tin nhắn là hai bước được xác nhận riêng. Nhận receipt upload không đồng nghĩa tin nhắn đã được Firestore xác nhận. Tin nhắn cloud giữ trạng thái SENDING đến khi có ACK/snapshot.
- Sau khi gửi, client không được thay, xóa hoặc đổi thứ tự danh sách attachment. Sửa nội dung, reaction, pin, trạng thái đã đọc và xóa mềm vẫn giữ nguyên metadata tệp; tin đã xóa mềm ẩn thao tác tệp và bị backend từ chối tải. Chỉ backend được chuyển bytes inline cũ sang receipt trong giao dịch khôi phục.
- Lưu tệp chat vào Vault mở popup chọn phạm vi chia sẻ và xác nhận. Đây là bản sao độc lập theo quyền chứng từ đã chọn; người xác nhận phải đang đọc được tệp nguồn. Không tự tạo chứng từ PUBLIC_TEAM từ DM/private chat.
- Không tạo bản `.txt` tóm tắt thay cho tệp gốc, không sinh checksum giả. Thiếu/hỏng tệp phải trả lỗi, không trả HTTP 200 hoặc toast thành công.

## Nơi lưu và quyền

### Cloud hiện hành

`SRVN_FILES_PROVIDER=supabase` dùng `SUPABASE_URL`, `SUPABASE_SECRET_KEY` và `SRVN_FILES_BUCKET` trong môi trường server. Không yêu cầu `SRVN_FILES_DIR`. URL phải là origin HTTPS chuẩn của hosted project; secret key mới `sb_secret_...` chỉ gửi ở header `apikey`, không đưa vào trình duyệt, bearer JWT hoặc URL. Không tự đổi sang disk khi cloud lỗi.

Adapter xác minh bucket có `public:false` trước mỗi thao tác. Object dùng key cố định `private-files/v1/fil_<64 hex>.blob`, `POST` với `x-upsert:false`; không có đường overwrite/delete. Upload thành công hoặc báo trùng đều phải đọc lại bytes và đối chiếu kích thước/SHA-256 trước ACK. Nếu mất ACK, giữ nguyên operationId để retry; một object khác nội dung không được ghi đè. Đây là bất biến do ứng dụng thực thi, không phải WORM: quản trị viên nhà cung cấp vẫn có thể sửa/xóa dữ liệu.

Mỗi thao tác kho có deadline 25 giây cho toàn bộ kiểm tra bucket, HTTP upload/download và đối chiếu. `AbortController` hủy request thật; không dùng Promise.race để bỏ lại I/O đang chiếm slot. Response metadata bị chặn ở 16 KiB; original bị chặn ở kích thước receipt, tối đa 10 MiB. Không chấp nhận redirect hoặc response nén; không lấy checksum metadata thay cho hash bytes. Hạn mức Supabase Free, pause và backup riêng cho bytes được ghi trong hướng dẫn cloud. Lưu bản mới dùng fileId mới như hợp đồng hiện hành.

### Disk giữ tương thích cho bản cũ

Chỉ `SRVN_FILES_PROVIDER=disk` mới yêu cầu `SRVN_FILES_DIR` là đường dẫn tuyệt đối đã tồn tại ngoài source, release, public và dist. PC cũ dùng `C:\ProgramData\SunriseBusinessOS\files`; mã cài Windows được giữ để tương thích, không phải hướng triển khai hiện hành. Production phát hiện Cloud Run/Render/Heroku sẽ từ chối dùng disk.

Mỗi object có tên `fil_<64 hex>.blob`. Tên do người dùng nhập không bao giờ được dùng làm đường dẫn trên ổ đĩa. Backend từ chối symlink/junction, kiểm tra dung lượng trống dự phòng 1 GiB, ghi tệp tạm và fsync, công bố object hoàn chỉnh bằng hard link không ghi đè rồi kiểm tra hash. Mọi lần `put()` thành công, kể cả retry thấy object đã tồn tại, đều phải tự hoàn tất flush file đích; không dựa vào writer khác đang chạy. Triển khai này fsync cả thư mục trên POSIX; trên Windows chỉ fsync tệp. Cần nghiệm thu NTFS, reboot và khôi phục trên PC thật; kiểm thử Linux không chứng minh khả năng chống mất điện của phần cứng.

Firestore chỉ lưu metadata mới:

| Vị trí | Nội dung / quyền |
| --- | --- |
| `private_files/{fileId}` | Receipt, SHA-256, kích thước, uploader, department, binding chat/document, fingerprint chống trùng; chỉ backend Admin SDK đọc/ghi. Client kể cả Admin bị rules từ chối trực tiếp. |
| `workspace_records` / `document` | Metadata chứng từ và các phiên bản có fileId; tạo chứng từ và sửa versions/currentVersion chỉ qua backend. Metadata thông thường giữ quyền hiện có. |
| `workspace_records` / `chat_message` | Receipt của attachment; tối đa 4 tệp mới, không có bytes/base64 mới. |
| `audit_logs` | Upload, phiên bản, khôi phục bản cũ hoặc sao chép Vault; ghi cùng transaction với metadata. |

Mọi endpoint kiểm tra Firebase ID token, ACTIVE membership và Admin marker khi áp dụng. Transaction tải lên kiểm tra lại hồ sơ/quyền và readiness marker sau khi ghi bytes. Tải xuống dùng document/version hoặc thread/message/attachment thật, không dùng fileId như bằng chứng quyền; sau đọc bytes, transaction kiểm lại quyền và binding trước khi trả kết quả. DM chỉ hai người tham gia, kể cả Admin cũng không được tải tệp nếu ngoài cuộc trò chuyện. Phòng ban, finance và confidential giữ scope hiện có. Chặn tệp bị tombstone, message đã xóa và tham chiếu không thuộc nguồn.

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

Với chat còn exact base64 trên Firestore, thao tác khôi phục có chủ đích sẽ kiểm tra quyền, validate bytes và lưu vào kho đã cấu hình, sau đó transaction ghi receipt + audit và thay đúng attachment. Chỉ xóa trường inline cũ sau commit thành công. Nếu storage/transaction lỗi, bản gốc inline giữ nguyên; mã attachment trùng/không rõ ràng bị từ chối để bảo toàn cả hai bản. Các attachment khác trong cùng message không bị xóa. Generic client sync bị chặn khi còn legacy bytes; receipt giả không cho phép xóa bản cũ.

Cache trình duyệt cũ có bytes được bảo toàn tại key cũ, không tự ghi đè/xóa; business state và cache mới không chứa bytes. Bản xuất JSON workspace chỉ chứa dữ liệu/metadata, **không chứa kho originals hoặc bytes tại key cache cũ**. Trước khi xóa cache hoặc thay thiết bị, quản trị viên cần sao lưu riêng cache cũ trên đúng thiết bị và đối soát các tệp chỉ tồn tại cục bộ; chưa có công cụ import tự động cho cache chỉ tồn tại cục bộ. Chưa chạy import hoặc xóa cache trên bất kỳ thiết bị người dùng nào.

## Thứ tự triển khai và nâng cấp

1. Inventory/export dữ liệu thật và cache cũ; xác minh marker workspace v2, quyền Firebase Admin, backup metadata và originals. Không bật marker bằng dữ liệu giả.
2. Dừng mọi writer trong cửa sổ bảo trì, gồm client truy cập Firestore trực tiếp. Áp code, rules, blueprint và client tương thích cùng đợt; client cũ tạo chứng từ trực tiếp sẽ bị rules mới từ chối.
3. Chuẩn bị bucket riêng tư và secrets theo [hướng dẫn cloud](CLOUD_ONLY_DEPLOYMENT.md). Nếu có originals trên disk cũ, copy đúng key/fileId, kích thước và SHA-256 trước khi đổi provider; kiểm tra toàn bộ receipt. Đổi biến môi trường không tự chuyển dữ liệu.
4. Chạy lint/unit/rules emulator/build/browser/runtime; trên cloud kiểm tra upload → tải lại → restart/redeploy → tải lại exact checksum, DM/department/finance, quota và khôi phục backup. Kiểm tra Firebase/SMTP/AI thật theo hồ sơ phát hành.
5. Publish đúng source candidate sau khi các gate và điều kiện vận hành đạt. Bản AI Studio đang online nối nhánh main cũ; không bấm Republish rồi coi như đã phát hành nhánh phát triển.

## Backup và khôi phục

Phải backup Firestore metadata và toàn bộ original objects tại cùng mốc đã ngừng ghi. Chỉ sao chép ZIP ứng dụng không phải backup chứng từ; chỉ export Firestore hoặc backup database Supabase cũng không chứa object bytes. Ngừng Express không tự ngừng các client Firestore đang mở, vì vậy cần kế hoạch ngừng toàn bộ writers và đợi request đang xử lý kết thúc trước snapshot. Backup/restore cloud thực tế chưa được nghiệm thu.

Khôi phục vào thư mục/instance cô lập, giữ fileId và đường dẫn kho, rồi kiểm tra bytes, số lượng/hash, bindings và quyền trước khi chuyển người dùng. Giữ bản backup trước nâng cấp. Không tự dọn `.blob` hoặc `.part` theo tuổi: tệp không có metadata có thể là orphan sau crash/transaction thất bại; quản trị viên phải đối soát với ledger/backup trước khi quyết định xóa. API hiện không cung cấp purge originals.

## Bằng chứng kiểm thử

`privateFileStore.test.ts`: restart byte equality, concurrent writes, hash/corruption, missing bytes, path/symlink/free-space/filename/type/size.

`supabasePrivateFileStore.test.ts`: REST qua HTTP loopback thật với credentials giả dành cho test; concurrent create-only, retry sau mất ACK, nội dung khác cùng key, bucket public, response quá lớn/sai hash/truncated/nén, redirect, metadata hỏng, lỗi provider không lộ secret và hủy TCP khi treo trước headers/giữa body/upload. Đây là kiểm chứng transport/adapter, chưa phải nghiệm thu Supabase hosted thật.

`privateFilesService.emulator.test.ts`: giao dịch thật trên project demo loopback, retry/lost ACK, parallel versions, quyền hiện hành, DM, finance/department, giả tham chiếu, explicit Vault sharing, khôi phục legacy, trùng ID và lỗi disk/membership giữa các bước.

`privateFilesRoutes.test.ts` và `apiGates.test.ts`: HTTP binary/auth-before-body, private download headers, context routing, body caps và concurrency. Client/browser tests kiểm tra File draft, receipt, lỗi mạng, đổi phiên và tải xuống. Kết quả tích hợp cuối, commit và SHA-256 nằm trong handoff/verification của candidate; test fixtures không dùng dữ liệu production.
