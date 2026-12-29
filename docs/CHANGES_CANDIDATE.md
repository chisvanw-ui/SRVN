# Thay đổi candidate — 29/12/2026

Baseline: `chisvanw-ui/SRVN` main `514678ccc0d6168ce115f73094d658e9d749a8fd`. Giữ phiên bản package `0.0.0`. Đây là thay đổi để review, chưa phải bản đã vận hành.

## 1. Mời thành viên

Admin tạo lời mời theo email, vai trò, bộ phận, quản lý và hạn dùng 1–30 ngày. Có sao chép liên kết, gửi SMTP chủ động, xem kết quả gửi, thu hồi và cấp lại mã. Lời mời gắn email đã xác minh; việc kích hoạt hồ sơ và tiêu thụ lời mời diễn ra trong cùng transaction. Không tự cấp Admin hoặc mở khóa tài khoản qua lời mời.

Trước khi gửi, client và server kiểm tra quản lý hiện tại còn ACTIVE và đúng cấp. Nếu quản lý không còn hợp lệ, Admin phải điều chỉnh lời mời; gửi email không tạo một lời mời không thể nhận. Các kết quả chậm của phiên đăng nhập cũ không được cập nhật sang phiên mới.

File chính: `CloudRbacPanel.tsx`, `AuthScreen.tsx`, `cloudStore.ts`, `FirebaseAuthContext.tsx`, `invitationPolicy.ts`, `inviteDelivery.ts`, `server/mailService.ts`.

Vòng tiếp theo bổ sung `BulkInvitePanel.tsx` và `bulkInvitations.ts`: dán tối đa 30 người, xem trước email trùng/sai/đã có, tạo tuần tự và thử lại riêng dòng lỗi. Bulk dùng transaction với `rejectExisting: true`, không cấp lại hoặc ghi đè lời mời cũ. Kết quả và nội dung copy bị xóa khi đổi tài khoản; có fallback sao chép thủ công. Tạo lời mời không tự gửi email. Xem [hướng dẫn nhập danh sách](TEAM_ONBOARDING.md).

## 2. API và AI

API nghiệp vụ xác minh Firebase ID token, email đã xác minh và hồ sơ ACTIVE từ server. Firebase Admin dùng ADC; secrets đọc từ môi trường. QA login mặc định tắt và luôn bị chặn ở production. Frontend gọi API bằng Firebase token và kiểm tra tài khoản sau các bước bất đồng bộ.

Tra lịch tàu có ngân sách gọi provider, hủy request, fallback, cache có giới hạn, gộp yêu cầu trùng và cooldown khi hết quota. Ngân sách mặc định 24 giây chỉ tính phần tìm kiếm provider, không phải cam kết thời gian toàn request. AI chat cloud lấy nội dung được phép từ Firestore; không tin snapshot do client đưa lên.

File chính: `server.ts`, `server/firebaseAdmin.ts`, `server/firebaseAuth.ts`, `server/groundedSearch.ts`, `server/requestControl.ts`, `server/cloudChatContext.ts`, `apiClient.ts` và các panel gọi API.

## 3. RBAC và dữ liệu

Workspace v2 dùng map payload để rules kiểm tra chủ sở hữu, phạm vi team, người tham gia chat và trường được phép sửa. Thêm revision chống ghi đè dữ liệu từ phiên cũ, giữ Maker-Checker và bắt buộc duyệt lại khi tiền thay đổi. Query theo phạm vi được cấp; không dùng giới hạn 800 bản ghi làm mất dữ liệu BI.

Đồng bộ chỉ xác nhận ghi thành công sau ACK, bỏ projection cũ khi đổi tài khoản/team/quyền và giữ draft chưa ghi trong recovery theo UID. Cache cũ không tự upload để thay dữ liệu thật. Marker v2 chưa sẵn sàng sẽ dừng đồng bộ với thông báo rõ.

File chính: `firestore.rules`, `firebase-blueprint.json`, `firestore.indexes.json`, `workspaceAccess.ts`, `workspaceProjection.ts`, `workspaceCloudSync.ts`, `OsContext.tsx`, `cloudRecovery.ts`.

Vòng tiếp theo bỏ probe `test/connection` tự chạy khi import Firebase client; khởi tạo SDK không còn đọc một document kiểm tra ngoài nghiệp vụ. Không thêm collection hoặc thay schema ở vòng này.

**Thay đổi không tương thích với workspace payload chuỗi đang lưu:** áp dụng theo [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), gồm backup, maintenance và kế hoạch chuyển đổi. Script đi kèm chỉ lập kế hoạch offline, không thực hiện ghi migration.

## 4. Báo giá PDF và email

PDF dài được chia trang, giữ lề/letterhead, tránh cắt dòng phí và không đưa giá mua vào sheet xuất. Kiểm thử browser dùng báo giá tổng hợp 70 dòng riêng biệt. Email hỗ trợ PDF tối đa 8 MiB, kiểm tra loại file và giữ attachment theo đúng quotation.

SMTP dùng delivery ledger trên Firestore và idempotency key. Timeout hoặc mất receipt không dẫn tới gửi lại tự động. Trạng thái SENT thể hiện máy chủ SMTP chấp nhận, không khẳng định người nhận đã đọc hoặc thư vào inbox. Khi SMTP chỉ chấp nhận một phần địa chỉ, giao diện báo rõ và giữ key để không gửi lại cho người đã được chấp nhận. Mở ứng dụng Mail ngoài không tự ghi nhận đã gửi.

File chính: `quotePdfExport.ts`, `pdfPagination.ts`, `QuotePdfTemplateModal.tsx`, `QuoteEmailModal.tsx`, `EmailModule.tsx`, `server/mailService.ts`.

Vòng tiếp theo thêm nút **Đính kèm vào email** ngay trong PDF studio: giữ template/bố cục/ngôn ngữ/tùy chọn đang chọn, tạo PDF rồi mở màn hình soạn thư cho đúng báo giá. Attachment chỉ ở bộ nhớ, gắn tài khoản và nội dung công khai của báo giá/công ty; đổi nội dung, báo giá hoặc phiên sẽ bỏ kết quả cũ. Không gửi metadata nội bộ vào SMTP. Sửa tràn ngang do tên PDF dài trên mobile. Xem [quy trình PDF/email](QUOTATION_PDF_EMAIL.md).

Đối chiếu PDF thật phát hiện mẫu Classic ghi TOTAL ALL IN theo tổng trước chiết khấu. Đã sửa cả bảng tách phụ phí và bảng gộp: hiển thị tạm tính, chiết khấu và tổng USD sau chiết khấu bằng financial engine hiện hữu. Breakdown nguyên tệ được ghi rõ trước chiết khấu. Khi tách cước/phụ phí, giá cước là phần cước trước chiết khấu, được quy đổi USD đúng tỷ giá và ghi nhãn rõ; không phân bổ chiết khấu cố định ngầm vào từng phần. Không thay công thức tài chính nghiệp vụ.

## 5. Đóng gói và vận hành

Có npm lockfile, Node 24, Dockerfile nhiều stage, preflight môi trường, CI lint/unit/rules/emulator/browser/build/HTTP và job build container. ZIP bàn giao được tạo từ source hiện tại trước build trong Docker/CI; loại secret, credential, output kiểm thử và symlink. Runbook bao gồm Cloud Run, VPS, custom domain, PWA và rollback tương thích schema.

Thêm `npm run test:runtime`: đọc các COPY của runtime stage, cài mới production dependencies vào thư mục tạm ngoài repository, chạy preflight/`node server.ts` và HTTP/PWA smoke dưới guard chặn module ngoài vùng kiểm tra và kết nối provider. Đây là kiểm tra runtime cô lập, **không thay thế build/run Docker image**. CI giữ các gate cũ, bổ sung runtime gate, pin official Actions theo commit SHA và gộp concurrency theo nhánh để tránh chạy trùng push/PR. Không sửa branch protection hoặc quyền repository.

Giữ Trucking trong Quotations và switch dọn dòng tự động; Dashboard không thêm Trucking. Giữ VI/EN, bốn mùa, default, thời tiết, trung tâm PWA và plugin `copy-unbundled-src-assets`.

## 6. CRM theo mã số thuế và chuyển / hoán đổi khách hàng

Đợt này tiếp nối `108840c`, bổ sung schema sau vòng PDF/email được mô tả bên trên. Tạo/đổi MST và chuyển phụ trách chuyển sang `/api/crm/*`, có registry duy nhất theo quốc gia + MST chuẩn hóa, transaction, revision, idempotency và audit. Tra cứu ngoài scope chỉ trả thông tin tối thiểu; giữ số 0 đầu/mã chi nhánh; bỏ MST/email/phone mẫu ở form. Lead không có MST giữ trống và không được coi là đã chống trùng.

Có popup gửi yêu cầu `TRANSFER` hoặc `SWAP`, đủ đồng thuận của hai bên rồi người duyệt độc lập xác nhận. Manager chỉ trong team; khác team cần Giám đốc/Admin. Hoán đổi ghi cả hai customer, registry, request và audit nguyên tử; không chuyển owner báo giá/lô hàng lịch sử. Giữ quyền chuyển trực tiếp trong team của quản lý qua popup lý do/xác nhận. Request thay đổi dữ liệu/team/quyền thành `STALE`.

Inbox và popup chung dùng API riêng với `viewerIds` sealed, kiểm tra lại quyền hiện tại; pending được query riêng, phân trang 30, poll 60 giây khi tab hiển thị và refresh khi focus. Lịch sử tải chủ động. Không đưa yêu cầu riêng vào collection notification chung. Mọi callback bị ràng buộc phiên; cùng UID sau đăng xuất cũng không nhận dữ liệu cũ. Retry giữ digest nội dung đã chuẩn hóa thứ tự field và operation ID, chỉ xóa khi receipt hợp lệ. Contact ID ổn định trong cùng form tránh tạo lead lần hai khi mất phản hồi.

Các file chính: `server/crmService.ts`, `server/crmRoutes.ts`, `customerIdentity.ts`, `customerTransfers.ts`, `crmClient.ts`, `useCustomerWorkflow.ts`, `CrmModule.tsx`, `components/crm/*`, `OsContext.tsx`, `workspaceCloudSync.ts`. Đồng bộ `firestore.rules`, blueprint, indexes; chặn mọi client create/delete/MST/owner bypass, kể cả legacy `customers`. Stage/activity thông thường giữ cách đồng bộ hiện tại; HTTP command không tự chèn bản ghi vào queue Firestore.

Planner `scripts/plan-customer-identity.ts` chỉ đọc export offline và đề xuất claims/quarantine/duplicates. Không tự hợp nhất khách trùng, chọn Sales thắng hoặc ghi marker. Rollout cần workspace v2 và registry đã đối soát. Xem [hướng dẫn sử dụng CRM](CRM_FEATURE_GUIDE.md) và [kế hoạch rollout MST](CRM_IDENTITY_ROLLOUT.md).

## Giới hạn cần kiểm chứng ở môi trường được duyệt

- Firebase Enterprise thật, IAM/indexes, Google Sign-In/domain và migration dữ liệu thật.
- Model Gemini/quota/tốc độ thực tế, SMTP sender và kết quả gửi tới hộp thư thật.
- Tải 15 người đồng thời, cơ chế rate limit/cache theo instance và vận hành nhiều instance.
- Bộ cài PWA trên các thiết bị thực; Tauri `.exe` chưa được build/ký.
- Docker/CI được ghi nhận riêng trong hồ sơ QA; build frontend không thay thế kiểm thử container.

Kết quả đã chạy nằm trong [QA_CANDIDATE.md](QA_CANDIDATE.md).
