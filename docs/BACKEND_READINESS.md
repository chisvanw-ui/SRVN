# Backend — cấu hình, hợp đồng API và phạm vi kiểm chứng

Mốc bàn giao: 29/12/2026. Tài liệu mô tả mã nguồn ứng viên trong repository; chưa triển khai dịch vụ thật, gửi email thật hoặc thay đổi Firebase production.

## Cập nhật hiện hành — private files và rà soát độ tin cậy, 29/12/2026

Candidate tiếp nối remote `b91834d44ed40c31ffc99193dfea47f313deaf77`, version `0.0.0`. **Lưu original bytes đã được triển khai; Windows/provider/production chưa được nghiệm thu.** Finding và gate mới ở [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md); lịch sử lưu tệp ở [PRIVATE_FILES_VERIFICATION.md](PRIVATE_FILES_VERIFICATION.md), hợp đồng và backup ở [PRIVATE_FILES_STORAGE.md](PRIVATE_FILES_STORAGE.md). Những kết quả kiểm chứng cũ cuối tài liệu không thay thế gate của candidate này.

`SRVN_FILES_DIR` bắt buộc ở production: đường dẫn tuyệt đối, tồn tại, ngoài source/release/public/dist. Cấu hình PC dùng `C:\ProgramData\SunriseBusinessOS\files`; chỉ kho này cấp LOCAL SERVICE Modify, secrets ở vùng riêng chỉ đọc. ZIP ứng dụng không chứa originals. Server phục vụ bytes qua route có auth, không expose thư mục static hoặc URL public.

| File API | Hợp đồng hiện hành |
| --- | --- |
| `POST /api/files/chat` | Raw binary, metadata header; receipt chỉ trả sau lưu bytes và metadata. Tệp upload trước khi message được publish. |
| `POST /api/files/documents` | Tạo document hoặc thêm version với expectedRevision; trả canonical document/revision/receipt. Scoped snapshot là nguồn ghi projection phía client. |
| `POST /api/files/vault-copy` | JSON source thread/message/attachment, operationId và `confirmShare: true`; người dùng chọn phạm vi của bản sao độc lập. |
| `POST /api/files/legacy-chat-import` | Khôi phục exact inline bytes còn trên Firestore sau user click, có kiểm tra quyền và chống trùng ID; chỉ bỏ bytes cũ sau commit thành công. |
| `GET /api/files/documents/:id/versions/:version` | Tải đúng bản gốc theo quyền hiện tại của document/version. |
| `GET /api/files/chat/:threadId/messages/:messageId/attachments/:attachmentId` | Tải bằng context message thật; từ chối message đã xóa, sai binding hoặc mất quyền thread. |

Mọi route nhận Firebase ID token và kiểm tra ACTIVE membership/quyền hiện tại. Upload dùng `Content-Type: application/octet-stream` và `X-Sunrise-File-Metadata` (JSON UTF-8 base64url, tối đa 8192 ký tự). Giới hạn 10 MiB/tệp, 4 receipt/tin; retry cùng operationId và nội dung trả cùng kết quả, nội dung khác trả conflict. Retry xác minh và flush object đã publish trước ACK; lỗi flush không được đổi thành thành công. Có 2 upload/6 download slots; deadline download 90 giây đóng response chậm, slot giữ đến khi cả backend work và response đã kết thúc. Download private/no-store, attachment disposition, nosniff và kiểm tra byte size/SHA-256; thiếu hoặc hỏng original là lỗi.

Firestore `private_files` là server-only; `workspace_records` giữ metadata, scopes và revision. Browser không được tạo document/version trực tiếp hoặc sửa attachment đã publish; text/reactions/pinned/important/soft-delete giữ attachment metadata. Compatibility Connect RAM không nhận original upload mới ở production; QA yêu cầu bytes thật được cung cấp, không tạo file từ preview. Không purge originals tự động. Tệp chỉ còn metadata phải được tải lại từ bản gốc; cache legacy vẫn được bảo toàn tại key cũ.

Nguồn: [privateFileStore.ts](../server/privateFileStore.ts), [privateFilesService.ts](../server/privateFilesService.ts), [privateFilesRoutes.ts](../server/privateFilesRoutes.ts), [privateFilesApi.ts](../src/lib/privateFilesApi.ts), [firestore.rules](../firestore.rules).

### Tài khoản, cấu hình và shutdown sau rà soát

Admin profile/marker được cập nhật trong một transaction, giữ provenance của marker hiện hữu. Directory Manager dùng một OR query để giữ Sale trực thuộc bị khóa trong owner scope; chỉ mở public profile đúng team, không mở PENDING/PII. Deploy index `users(managerId, role, status)` và Rules cùng client. CRUD nhân sự local không chạy ở cloud; phòng ban cloud chỉ đọc đến khi có shared catalog và inventory thật.

Gán Manager và lưu company settings chỉ báo thành công/audit sau ACK; state cloud nhận từ snapshot xác nhận. Company settings dùng patch từng field, merge và kiểm tra số hữu hạn theo giới hạn Rules, không tự thêm tỷ giá mẫu. Không thay schema `settings/company` hoặc ghi cấu hình tự động khi đăng nhập.

[httpLifecycle.ts](../server/httpLifecycle.ts) ngừng nhận request mới và trả 503/no-store cho request mới còn lọt vào socket đang drain, cleanup SSE rồi chờ HTTP tối đa 20 giây. Supervisor dùng IPC shutdown, force-stop sau thêm 5 giây; POSIX signal vẫn có handler. Không cam kết hoàn thành background work sau khi client đóng kết nối, Task Scheduler hard-stop hoặc reboot Windows.

## 1. Runtime và cấu hình

`npm run dev` dùng `tsx server.ts`; `npm start` chạy preflight rồi `node server.ts` trên Node.js 24. `createApp()` được export để kiểm thử HTTP cục bộ mà không tự mở server. Docker phục vụ frontend đã build trong `dist/`; giữ nguyên các asset PWA và asset được copy bởi Vite.

| Biến | Hành vi hiện tại |
| --- | --- |
| `NODE_ENV`, `PORT` | Production tắt Vite middleware và QA. Cổng mặc định của server là 3000; Docker đặt 8080. |
| `SRVN_FILES_DIR` | Bắt buộc production; kho original bytes đã tồn tại ngoài source/release/webroot. PC dùng thư mục `files` trong ConfigDirectory; không đưa vào ZIP. |
| `APP_URL` | Origin HTTPS công khai ở production; dùng tạo link lời mời. Preflight từ chối URL có credentials, path, query hoặc fragment. |
| `FIREBASE_PROJECT_ID` | Ưu tiên trước `GOOGLE_CLOUD_PROJECT`, sau đó `firebase-applet-config.json.projectId`. |
| `FIRESTORE_DATABASE_ID` | Ưu tiên trước `firebase-applet-config.json.firestoreDatabaseId`. Production yêu cầu database ID được xác định trong env hoặc config. Phải khớp database frontend đang dùng. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Tùy chọn đường dẫn tới credential được mount ngoài repository/image trên VPS. Trên môi trường có service identity, dùng Application Default Credentials (ADC). |
| `GEMINI_API_KEY` | Khóa chỉ đọc phía server. Thiếu khóa: các tính năng AI báo chưa sẵn sàng; lịch tàu có thể trả dữ liệu tham khảo được gắn nhãn. |
| `GEMINI_MODEL` | Mặc định `gemini-3.5-flash-lite`. Khả năng sử dụng model phải được kiểm tra với project/key thật. |
| `GEMINI_SEARCH_FALLBACK_MODEL` | Mặc định `gemini-helium`, dành cho grounded search. |
| `AI_SEARCH_TOTAL_TIMEOUT_MS` | Mặc định 24000; nhận số nguyên trong khoảng 5000–60000. |
| `AI_SEARCH_PRIMARY_TIMEOUT_MS` | Mặc định 14000; khoảng 2000–45000. |
| `AI_SEARCH_FALLBACK_TIMEOUT_MS` | Mặc định 10000; khoảng 2000–30000. Giá trị ngoài khoảng dùng mặc định. |
| `SESSION_SECRET` | Production preflight yêu cầu giá trị riêng, tối thiểu 32 ký tự. Token QA cũ dùng biến này; Firebase ID token không dùng nó. |
| `ENABLE_QA_LOGIN`, `QA_DEMO_PASSWORD` | QA chỉ hoạt động ngoài production khi flag là `true` và có mật khẩu. Production preflight từ chối cấu hình QA. Không có mật khẩu mặc định. |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | Cả ba cần có để SMTP được coi là đã cấu hình. Mail service hiện dùng SMTP có xác thực; chưa hỗ trợ relay không có tài khoản. |
| `SMTP_FROM`, `SMTP_PORT` | Sender lấy từ `SMTP_FROM`, nếu thiếu thì `SMTP_USER`; production preflight yêu cầu sender email hợp lệ. Cổng mặc định 587. |
| `SMTP_SECURE`, `SMTP_REQUIRE_TLS` | Port 465 hoặc `SMTP_SECURE=true` dùng TLS trực tiếp. Production bắt buộc STARTTLS khi không dùng TLS trực tiếp. |

Không đưa secrets vào `VITE_*`, client bundle, Git hoặc Docker build arguments. `firebase-applet-config.json` chứa định danh công khai; quyền server đến từ ADC/IAM. Preflight chỉ kiểm tra cấu trúc cấu hình, chưa xác minh credentials, IAM, model, SMTP hoặc index đã sẵn sàng. `/api/health` là health check tiến trình; trường `geminiConfigured` chỉ cho biết có biến khóa.

Nguồn triển khai: [firebaseAdmin.ts](../server/firebaseAdmin.ts), [check-production-env.mjs](../scripts/check-production-env.mjs), [.env.example](../.env.example), [Dockerfile](../Dockerfile).

## 2. Xác thực và các nhóm API

API bảo vệ nhận `Authorization: Bearer <Firebase ID token>`. Mỗi request xác minh token với kiểm tra thu hồi/khóa tài khoản, email đã xác minh, hạn token, hồ sơ `users/{uid}` đang `ACTIVE` và role hợp lệ. Role lấy từ hồ sơ hiện tại. `super_admin` cần thêm `admins/{uid}.uid === uid`. Token không hợp lệ trả 401; thiếu quyền trả 403; dịch vụ xác minh không sẵn sàng trả lỗi và không cho request đi tiếp.

| Endpoint / nhóm | Quyền và tác dụng |
| --- | --- |
| `GET /api/health` | Public, không gọi AI/SMTP và không xác minh Firebase readiness. |
| `/api/auth/login`, `/api/auth/preview-token` | QA development có cấu hình rõ; trả 403 trong production. |
| `/api/ai/assist`, `/api/ai/parse-pricing-message`, `/api/ai/parse-quote-file` | Firebase + quyền `ai:use`. |
| `/api/schedules/status`, `/api/schedules/search` | Firebase + `pricing:view` hoặc `shipment:view`. |
| `/api/tracking/vessel`, `/api/tracking/cargo` | Firebase + `shipment:view`. |
| `/api/email/status`, `/api/email/send`, `/api/email/deliveries/:key` | Firebase + một trong `crm:view`, `pricing:view`, `finance:view`. Truy vấn delivery chỉ đọc ledger của UID gọi. |
| `POST /api/invites/:inviteId/send` | Firebase + Admin đã xác minh. Đọc lời mời thật từ Firestore trước khi gửi. |
| `/api/connect/*` | Firebase hoặc phiên QA development đã bật; áp dụng policy thread/message của Connect. |

Các nhóm `/api/ai`, `/api/schedules`, `/api/tracking` và `/api/connect/ai` dùng chung limiter 30 request/phút/UID/instance; gửi email 10/phút; gửi lời mời 5/phút. Status email và lookup ledger không tiêu hao limiter gửi. QA login có giới hạn riêng 10/phút theo IP; Connect AI bằng phiên QA dùng IP cho limiter AI. API không tồn tại trả JSON 404 trước SPA fallback. API thường dùng `Cache-Control: no-store`; SSE dùng `no-cache, no-transform` theo hợp đồng stream.

Cloud `POST /api/connect/ai` đọc `settings/workspace_sync` và chỉ nhận schema v2 đã hoàn tất migration. Server kiểm tra quyền thread trước khi đọc tối đa 40 message gần nhất, linked record theo owner/team/finance/document và tối đa 20 task được tham chiếu. Dữ liệu linked record từ client được thay bằng dữ liệu Firestore đã kiểm quyền. Xem [cloudChatContext.ts](../server/cloudChatContext.ts) và [kế hoạch Firestore v2](FIRESTORE_V2_ROLLOUT.md).

SSE Firebase kiểm tra lại identity mỗi 60 giây và đóng khi token hết hạn. Cloud UI tiếp tục lưu chat trên Firestore. `connectStore` dùng RAM cho đường Connect tương thích; dữ liệu này mất khi restart và không chia sẻ giữa các instance. Production khởi tạo store rỗng, không nạp seed hoặc đồng bộ seed lên Firestore.

### CRM bổ sung sau candidate 108840c

Nhóm `/api/crm/*` được mount sau Firebase Auth, `crm:view` và rate limiter theo actor; service kiểm tra lại quyền ghi, hồ sơ ACTIVE/Admin marker, team và revision trong transaction. Có tạo/sửa MST/chuyển trực tiếp khách hàng, exact-tax lookup, scoped summary, request TRANSFER/SWAP, đồng thuận và duyệt độc lập. Chỉ trả minimal DTO khi hồ sơ nằm ngoài scope, không phát tán contact/tài chính. Giao dịch swap cập nhật cả hai customer/claim/request/audit nguyên tử và không sửa owner báo giá/lô hàng.

API yêu cầu đồng thời workspace-v2 marker và `settings/customer_identity` schema v1. Registry/request/command ledger server-only, không có fallback ghi trực tiếp. Pending list phân trang 30 bằng index, có filter riêng để tránh tải lịch sử theo chu kỳ. Hợp đồng chi tiết và rollout: [CRM_IDENTITY_ROLLOUT.md](CRM_IDENTITY_ROLLOUT.md).

Số liệu lịch sử của đợt CRM này: **14 CRM + 23 rules + 2 ledger = 39 ca emulator PASS**, **27 auth gate cases PASS** trong tổng unit. Kết quả kiểm chứng source hiện hành nằm trong [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md); không dùng số liệu lịch sử này làm tổng kiểm thử bản bàn giao mới.

## 3. Ngân sách AI và lịch tàu

- Grounded search dùng ngân sách mặc định 24 giây: primary tối đa 14 giây, fallback tối đa phần còn lại và không quá 10 giây. SDK không tự retry (`maxRetries: 0`); mỗi lần gọi nhận `AbortSignal` và timeout thật.
- Ngắt kết nối hủy yêu cầu đang chờ. Với lịch tàu được gộp, provider chỉ bị hủy khi toàn bộ caller đã rời đi; một người đóng tab không làm hỏng kết quả của những người còn chờ.
- Cache lịch tàu sống 20 phút, tối đa 200 khóa; tối đa 24 truy vấn khác nhau đang chạy. Khóa gồm POL/POD đã chuẩn hóa, hãng, service type, khoảng ngày và ngôn ngữ. Request trùng đang chạy dùng chung kết quả. `forceRefresh` bỏ qua cache nhưng vẫn gộp request đang chạy.
- Quota 429 kích hoạt cooldown 10 phút trong instance; refresh không bỏ qua cooldown. Lỗi không được lưu thành kết quả thành công trong cache.
- Response phân biệt `LIVE_SEARCH`, `CACHE`, `CARRIER_REF`, kèm `modelUsed`/`searchedAt`/sources khi có. `CARRIER_REF` là dữ liệu tham khảo hiện hữu, không phải lịch booking hoặc vị trí vận chuyển đã được nhà vận tải xác nhận. Không ghi fallback thành dữ liệu thật trên Firestore.
- Assist/Connect AI có outer timeout 45 giây. Parse pricing/file có outer timeout 60 giây, SDK retry tối đa một lần trong ngân sách outer này. Tracking dùng grounded search có hủy và fallback model; không có cache lịch tàu dùng chung cho tracking.

Các ngân sách trên áp dụng phần AI, không phải SLA HTTP đầu cuối. Xác minh token, membership và Admin marker có timeout chờ riêng tối đa 8 giây mỗi bước. Đọc context Firestore xảy ra trước phần AI; chưa có cơ chế hủy chung các RPC Firestore theo client disconnect. Timeout của reverse proxy/Cloud Run cần tính cả thời gian xác thực và đọc dữ liệu.

Cache, cooldown và rate limit nằm trong tiến trình, mất khi restart và không điều phối nhiều instance. Chưa đo latency, quota hoặc chi phí thực tế với 15 người dùng đồng thời. Các thử nghiệm gộp 15 request dùng provider stub.

Nguồn: [groundedSearch.ts](../server/groundedSearch.ts), [requestControl.ts](../server/requestControl.ts), [server.ts](../server.ts).

## 4. SMTP, PDF và chống gửi lặp

`POST /api/email/send` nhận `to`, `cc`, `bcc`, `replyTo`, `subject`, `body`, `confirmed: true`, tùy chọn `attachments`, cùng header `Idempotency-Key` dài 16–128 ký tự thuộc `[A-Za-z0-9_-]`. Server từ chối bất kỳ người nhận sai định dạng; tối đa 20 địa chỉ sau khử trùng. Reply-to phải là email đã xác minh của người gửi. Tiêu đề tối đa 220 ký tự, nội dung tối đa 40000 ký tự.

PDF truyền trực tiếp theo `{ filename, contentBase64, contentType: 'application/pdf' }`, tối đa 5 file và tổng 8 MiB sau giải mã. Server kiểm tra tên file, base64, magic bytes `%PDF-`; chặn URL/path và tắt Nodemailer file/URL access. Đây là kiểm tra định dạng; chưa có quét mã độc hoặc phân tích nội dung PDF. Express giới hạn JSON 15 MiB.

Ledger server-only nằm trong `email_deliveries`. Khóa document gắn với UID và idempotency key; fingerprint chứa loại gửi, người nhận, nội dung và PDF. Transaction tạo reservation `PENDING` trước SMTP. Không ghi nội dung email/PDF vào ledger. Client không có quyền đọc/ghi trực tiếp collection này.

| Trạng thái | Cách xử lý |
| --- | --- |
| `SENT` | SMTP đã nhận ít nhất một người nhận và receipt đã lưu. Retry cùng key/nội dung trả receipt cũ, không gửi lần nữa. Không khẳng định thư đã vào inbox. |
| `PENDING` | Có reservation đang xử lý; request trùng trả 409. |
| `FAILED` | Xác định thất bại trước khi SMTP nhận thư; có thể thử lại cùng key/nội dung. |
| `UNKNOWN` | Không chắc kết quả SMTP, hoặc SMTP đã nhận nhưng lưu receipt thất bại. Không tự gửi lại. Reservation `PENDING` quá 120 giây cũng được trình bày là `UNKNOWN`. |

Đổi nội dung khi dùng lại key trả `KEY_CONFLICT`. Mất kết nối phải giữ key và dùng `GET /api/email/deliveries/:key` để kiểm tra. Không tạo key mới chỉ vì timeout. `UNKNOWN` cần đối chiếu SMTP log/hộp thư và xử lý có chủ đích; chưa có route tự động giải quyết trạng thái này. Cơ chế này giảm gửi trùng, không bảo đảm exactly-once khi SMTP và Firestore là hai hệ thống riêng.

Receipt có `accepted[]` và `rejected[]`. Nếu SMTP nhận một phần, ledger vẫn là `SENT` để ngăn gửi lại cho các địa chỉ đã nhận; UI cảnh báo người bị từ chối. Chỉ tạo lần gửi mới cho địa chỉ bị từ chối sau khi kiểm tra, không retry toàn bộ danh sách.

Gửi lời mời nhận body `{ lang: 'vi' | 'en' }` và cùng header idempotency. Server lấy email, role, code, hạn dùng từ `invites/{inviteId}`, yêu cầu `PENDING`, chưa hết hạn và role không phải Admin. Email chứa link `APP_URL?invite=...`; người nhận vẫn phải đăng nhập đúng email đã xác minh. Không gửi tự động khi tạo/renew lời mời. SMTP có connect/greeting timeout 10 giây, socket timeout 20 giây; các thời gian này không phải một deadline chung cho toàn bộ phiên gửi.

Nguồn: [mailService.ts](../server/mailService.ts). Ledger chưa có quy trình TTL/xóa tự động; cần chính sách lưu giữ trước khi vận hành dài hạn, không xóa receipt đang cần để xử lý retry/UNKNOWN.

## 5. Lịch sử kiểm chứng backend và phần chưa kiểm tra

Bảng này lưu mốc backend cũ. Gate của source sau rà soát nằm trong [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md); không dùng tổng 39 emulator dưới đây làm tổng hiện hành.

| Kiểm tra đã thực hiện | Kết quả và giới hạn |
| --- | --- |
| `npm run lint` ở mốc backend | Đạt. Chạy lại sau khi gộp toàn bộ thay đổi. |
| `npx vitest run server/__tests__ src/domain/__tests__/sunriseConnect.test.ts` | Được chạy trong bộ unit tổng; xem [QA_CANDIDATE.md](QA_CANDIDATE.md) cho tổng số cuối. Các ca ledger/CRM được skip khi chưa có emulator. Phạm vi gồm auth/membership, API gates, timeout/hủy/gộp/cache, email idempotency/UNKNOWN/PDF, cloud context ACL, QA seed và quản lý trong lời mời. |
| API gates + request control sau khi gắn limiter cho Connect AI | 24/24 ca đạt; không gọi provider thật. Đây là tập con của bộ backend trên. |
| Firestore Emulator với Java 25 | **39/39 đạt**: 23 rules, 14 CRM, 2 ledger; exit 0. CRM dùng project riêng `demo-srvn-crm`; ledger dùng `demo-srvn-ledger`, kiểm tra 15 reservation đồng thời, receipt sau tạo adapter mới, key conflict, UNKNOWN và cách ly UID. Không gọi SMTP. |
| Review Docker tĩnh | Các import runtime được bao phủ bởi `server.ts`, `server/*`, `src/domain/*`, config Firebase và dependencies production. Chưa build/chạy image Docker thật trong phần kiểm tra backend này. |

Các test ledger chỉ chạy với emulator loopback; không có `FIRESTORE_EMULATOR_HOST` sẽ skip. Kết quả emulator không chứng minh ADC/IAM, named database Enterprise, indexes, Firebase sign-in/thu hồi token thật, SMTP/TLS/deliverability, model Gemini hoặc grounding đã hoạt động trên môi trường triển khai. Production HTTP/PWA/browser smoke và kết quả tổng được ghi trong tài liệu bàn giao của đợt phát hành.

Chạy các lệnh tổng trước khi chốt artifact:

```bash
npm run lint
npm test
npm run build
npx eslint firestore.rules
npm run test:rules
npm run test:production
```

Triển khai, migration dữ liệu, cấu hình credentials và gửi email thử thật chưa được thực hiện trong đợt sửa mã này.
