# Thay đổi candidate — 29/12/2026

Baseline: `chisvanw-ui/SRVN` main `514678ccc0d6168ce115f73094d658e9d749a8fd`. Giữ phiên bản package `0.0.0`. Đây là thay đổi để review, chưa phải bản đã vận hành.

## 1. Mời thành viên

Admin tạo lời mời theo email, vai trò, bộ phận, quản lý và hạn dùng 1–30 ngày. Có sao chép liên kết, gửi SMTP chủ động, xem kết quả gửi, thu hồi và cấp lại mã. Lời mời gắn email đã xác minh; việc kích hoạt hồ sơ và tiêu thụ lời mời diễn ra trong cùng transaction. Không tự cấp Admin hoặc mở khóa tài khoản qua lời mời.

Trước khi gửi, client và server kiểm tra quản lý hiện tại còn ACTIVE và đúng cấp. Nếu quản lý không còn hợp lệ, Admin phải điều chỉnh lời mời; gửi email không tạo một lời mời không thể nhận. Các kết quả chậm của phiên đăng nhập cũ không được cập nhật sang phiên mới.

File chính: `CloudRbacPanel.tsx`, `AuthScreen.tsx`, `cloudStore.ts`, `FirebaseAuthContext.tsx`, `invitationPolicy.ts`, `inviteDelivery.ts`, `server/mailService.ts`.

## 2. API và AI

API nghiệp vụ xác minh Firebase ID token, email đã xác minh và hồ sơ ACTIVE từ server. Firebase Admin dùng ADC; secrets đọc từ môi trường. QA login mặc định tắt và luôn bị chặn ở production. Frontend gọi API bằng Firebase token và kiểm tra tài khoản sau các bước bất đồng bộ.

Tra lịch tàu có ngân sách gọi provider, hủy request, fallback, cache có giới hạn, gộp yêu cầu trùng và cooldown khi hết quota. Ngân sách mặc định 24 giây chỉ tính phần tìm kiếm provider, không phải cam kết thời gian toàn request. AI chat cloud lấy nội dung được phép từ Firestore; không tin snapshot do client đưa lên.

File chính: `server.ts`, `server/firebaseAdmin.ts`, `server/firebaseAuth.ts`, `server/groundedSearch.ts`, `server/requestControl.ts`, `server/cloudChatContext.ts`, `apiClient.ts` và các panel gọi API.

## 3. RBAC và dữ liệu

Workspace v2 dùng map payload để rules kiểm tra chủ sở hữu, phạm vi team, người tham gia chat và trường được phép sửa. Thêm revision chống ghi đè dữ liệu từ phiên cũ, giữ Maker-Checker và bắt buộc duyệt lại khi tiền thay đổi. Query theo phạm vi được cấp; không dùng giới hạn 800 bản ghi làm mất dữ liệu BI.

Đồng bộ chỉ xác nhận ghi thành công sau ACK, bỏ projection cũ khi đổi tài khoản/team/quyền và giữ draft chưa ghi trong recovery theo UID. Cache cũ không tự upload để thay dữ liệu thật. Marker v2 chưa sẵn sàng sẽ dừng đồng bộ với thông báo rõ.

File chính: `firestore.rules`, `firebase-blueprint.json`, `firestore.indexes.json`, `workspaceAccess.ts`, `workspaceProjection.ts`, `workspaceCloudSync.ts`, `OsContext.tsx`, `cloudRecovery.ts`.

**Thay đổi không tương thích với workspace payload chuỗi đang lưu:** áp dụng theo [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), gồm backup, maintenance và kế hoạch chuyển đổi. Script đi kèm chỉ lập kế hoạch offline, không thực hiện ghi migration.

## 4. Báo giá PDF và email

PDF dài được chia trang, giữ lề/letterhead, tránh cắt dòng phí và không đưa giá mua vào sheet xuất. Kiểm thử browser dùng báo giá tổng hợp 70 dòng riêng biệt. Email hỗ trợ PDF tối đa 8 MiB, kiểm tra loại file và giữ attachment theo đúng quotation.

SMTP dùng delivery ledger trên Firestore và idempotency key. Timeout hoặc mất receipt không dẫn tới gửi lại tự động. Trạng thái SENT thể hiện máy chủ SMTP chấp nhận, không khẳng định người nhận đã đọc hoặc thư vào inbox. Khi SMTP chỉ chấp nhận một phần địa chỉ, giao diện báo rõ và giữ key để không gửi lại cho người đã được chấp nhận. Mở ứng dụng Mail ngoài không tự ghi nhận đã gửi.

File chính: `quotePdfExport.ts`, `pdfPagination.ts`, `QuotePdfTemplateModal.tsx`, `QuoteEmailModal.tsx`, `EmailModule.tsx`, `server/mailService.ts`.

## 5. Đóng gói và vận hành

Có npm lockfile, Node 24, Dockerfile nhiều stage, preflight môi trường, CI lint/unit/rules/emulator/browser/build/HTTP và job build container. ZIP bàn giao được tạo từ source hiện tại trước build trong Docker/CI; loại secret, credential, output kiểm thử và symlink. Runbook bao gồm Cloud Run, VPS, custom domain, PWA và rollback tương thích schema.

Giữ Trucking trong Quotations và switch dọn dòng tự động; Dashboard không thêm Trucking. Giữ VI/EN, bốn mùa, default, thời tiết, trung tâm PWA và plugin `copy-unbundled-src-assets`.

## Giới hạn cần kiểm chứng ở môi trường được duyệt

- Firebase Enterprise thật, IAM/indexes, Google Sign-In/domain và migration dữ liệu thật.
- Model Gemini/quota/tốc độ thực tế, SMTP sender và kết quả gửi tới hộp thư thật.
- Tải 15 người đồng thời, cơ chế rate limit/cache theo instance và vận hành nhiều instance.
- Bộ cài PWA trên các thiết bị thực; Tauri `.exe` chưa được build/ký.
- Docker/CI được ghi nhận riêng trong hồ sơ QA; build frontend không thay thế kiểm thử container.

Kết quả đã chạy nằm trong [QA_CANDIDATE.md](QA_CANDIDATE.md).
