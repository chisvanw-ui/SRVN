# SUNRISE CONNECT — BÁO CÁO TRIỂN KHAI & BÀN GIAO (SUNRISE NEXT)

> Lưu ý tài liệu tham chiếu: Trong workspace biệt lập này không tồn tại `GEMINI.md` và `MODULE_PROGRESS.md`; tài liệu nền hiện có gồm `/PROGRESS.md`, `/ROADMAP.md`, `/CHANGELOG.md`, `/TEST_REPORT.md` và `/docs/`. Toàn bộ module **Sunrise Connect** được xây dựng mới 100%, không tái sử dụng mã nguồn cũ.

## 1. Kiến trúc đã triển khai (`IMPLEMENTED`)

- **Domain Engine & Security Policy (`/src/domain/connectEngine.ts`, `/src/domain/types.ts`)**:
  - Định nghĩa đầy đủ hệ thống hội thoại: DM 1-1, Group, Công ty (`COMPANY`), Phòng ban (`DEPARTMENT`), Dự án (`PROJECT`), và Hội thoại theo Hồ sơ (`CUSTOMER`, `RFQ`, `QUOTATION`, `BOOKING`, `SHIPMENT`, `PROFIT_APPROVAL`).
  - Kiểm soát quyền RBAC theo vai trò, phòng ban, phạm vi `PRIVATE/PUBLIC` và `companyId` (`canUserAccessThread`, `canUserManageThread`, `canUserAccessAttachment`).
  - Bảo vệ chống XSS / URI injection (`sanitizeChatText`), kiểm tra tệp tải lên (`validateAttachmentUpload`: allowlist MIME, giới hạn 10MB, chặn `.exe`, `.svg`, `.html`, `.js`, v.v.).
  - Trình đọc **Live Business Card Snapshot** (`buildBusinessCardSnapshot`) đọc trực tiếp trạng thái thực tế từ `BusinessOsState` cho 10 loại hồ sơ (`CUSTOMER`, `RFQ`, `RATE`, `QUOTATION`, `BOOKING`, `SHIPMENT`, `PROFIT_APPROVAL`, `TASK`, `DOCUMENT`, `INVOICE`) kèm ẩn/khóa theo RBAC.
  - Bộ tính **Tiến độ xử lý 8 giai đoạn** (`computeThreadWorkflowProgress`) và **Chốt chặn điều kiện nghiệp vụ** (`canCompleteTaskWithBusinessGuard`) ngăn đóng công việc hoặc chốt bàn giao khi Profit Maker-Checker, Booking, hoặc Chứng từ chưa hoàn tất.
- **Authoritative Server Store & API (`/server/connectStore.ts`, `/server.ts`)**:
  - Xác thực `Authorization: Bearer <HMAC-SHA256 Token>` qua `verifySessionToken` + `requireConnectAuth`. Endpoint `/api/auth/preview-token` chỉ hoạt động khi `NODE_ENV !== 'production'`.
  - Đồng bộ thời gian thực hai chiều qua **Express SSE (`GET /api/connect/stream`)** + REST mutations (`/api/connect/messages`, `/channels`, `/reactions`, `/flag`, `/typing`, `/read`) có lọc RBAC theo từng kết nối.
  - Chống trùng lặp khi retry bằng `clientMessageId`, rate limiting theo cửa sổ trượt (25 tin/10 giây → HTTP `429`), chỉnh sửa lưu lịch sử (`editHistory`), xóa mềm theo chính sách (`deletedAt`/`deletedBy`), lưu giữ/dọn dữ liệu (`POST /api/connect/retention/purge` — chỉ Admin), và Audit Log riêng (`GET /api/connect/audit`).
  - Phân phối tệp đính kèm riêng tư qua `GET /api/connect/attachments/:attachmentId` kiểm tra RBAC trước khi trả dữ liệu kèm header `X-Content-Type-Options: nosniff` và `Cache-Control: private, no-store` (không public URL).
  - **Gemini AI Connect Copilot (`POST /api/connect/ai`)**: Gọi `@google/genai` (`ai.interactions.create`, model `gemini-4-hydrogen`, `store: false`) với `canUserAccessThread` trước khi truy vấn dữ liệu; chỉ đọc ngữ cảnh kênh hợp lệ, không bao giờ tự gửi tin nhắn hay tự phê duyệt Profit/Booking.
- **State Store & UI (`/src/store/OsContext.tsx`, `/src/components/connect/SunriseConnectModule.tsx`, `/src/components/connect/BusinessEntityCard.tsx`, `/src/components/chat/WorkspaceChatPanel.tsx`)**:
  - Giao diện Glassmorphism 3 cột trên Desktop (`Directory` | `Timeline & Composer` | `Record & 8-Stage Progress / Thread / Tasks & Files / Gemini AI`) và Responsive trên Mobile với nút quay lại & composer dính đáy.
  - Hỗ trợ hàng đợi retry tự động khi mất kết nối, DND, tắt tiếng từng kênh, chế độ chỉ nhắc `@mention`, và ẩn/hiện trạng thái đã đọc.

## 2. Tình trạng kiểm thử & hạng mục chờ (`TESTED` / `NOT RUN` / `PENDING`)

- **IMPLEMENTED & TESTED (Automated)**:
  - Bộ unit & store integration tests mới tại `/src/domain/__tests__/sunriseConnect.test.ts` (kiểm thử RBAC kênh riêng tư/DM/đa công ty, XSS & file upload security, Business Card RBAC redaction, deduplication `clientMessageId`, edit history, policy delete `403`, private attachment `403`, rate limit `429`, và Workflow Progress / Task prerequisite guards).
  - Kiểm tra biên dịch TypeScript + Vite build (`compile_applet`), `lint_applet`, và smoke test REST endpoints trên Express server cổng 3000.
- **NOT RUN**:
  - Kiểm thử giao diện đa trình duyệt E2E (Playwright) giữa 2 phiên trình duyệt song song hoặc kiểm thử trên thiết bị di động thật.
  - Kiểm thử gọi Gemini Live API với `GEMINI_API_KEY` thật nếu biến môi trường chưa được cấu hình trong Secrets.
- **PENDING (Chờ cấu hình hạ tầng sản xuất ngoài container)**:
  - Kết nối持久化 lâu dài (PostgreSQL / Cloud SQL hoặc Firestore) thay cho in-memory store + `localStorage` của môi trường sandbox hiện tại.
  - Cấu hình `SESSION_SECRET` và `GEMINI_API_KEY` trên môi trường staging/production trước khi triển khai thực tế.
