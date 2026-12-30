# Bàn giao hiện hành — chạy hoàn toàn cloud, 30/12/2026

**Người dùng đã bỏ hướng nối PC: web, backend và tệp phải ở đám mây.** Candidate tiếp nối remote **`df6ab69adb41668d930e4b13777f16492d4a8018`**, repository `chisvanw-ui/SRVN`, giữ version **`0.0.0`**. Đích chuẩn bị: AI Studio hiện hữu + Firebase Auth/Firestore hiện tại + Supabase Storage riêng tư. Trình duyệt đã xác minh ứng dụng tại `https://sunrise-business-os.ai.studio` được publish ngày22/12/2026 và AI Studio đang nối GitHub `main`; đây **chưa phải candidate mới**. Chưa tạo bucket, chuyển originals, merge main hoặc republish. SHA mới, source đầy đủ và kết quả kiểm chứng được bàn giao riêng trong hồ sơ cloud; không dùng bộ Windows cũ để triển khai hướng này.

## Đọc trước khi tiếp tục

- [Kiểm chứng cloud ngày 30/12/2026](docs/CLOUD_VERIFICATION_20261230.md): kết quả thực thi, runtime thay thế, trạng thái AI Studio/Supabase và các bước còn thiếu.
- [Rà soát và kiểm thử hiện hành](docs/RELIABILITY_REVIEW.md): bảng finding → tái hiện → sửa → bằng chứng; gate mới nhất và giới hạn của từng bộ test. Provider harness dùng OsProvider thật nhưng Firebase/HTTP controlled fixtures; không coi đó là nghiệm thu production.
- [Lưu tệp và hợp đồng API](docs/PRIVATE_FILES_STORAGE.md): original bytes ở kho private, Firestore giữ metadata/quyền; `/api/files/*` xử lý upload, phiên bản, Vault copy có xác nhận, legacy recovery và download có Firebase Auth. Attachment đã publish bất biến với browser; soft-delete giữ metadata nhưng chặn tải.
- [Lịch sử kiểm chứng lưu tệp](docs/PRIVATE_FILES_VERIFICATION.md): các mốc unit/emulator/browser/runtime trước đợt rà soát. Không lấy tổng 557/65 hoặc số liệu handbook cũ làm kết quả của source hiện hành.
- [Hướng dẫn cloud](docs/CLOUD_ONLY_DEPLOYMENT.md) và [chuẩn bị production](docs/PRODUCTION_PREPARATION.md): cấu hình kho private, secrets, điều kiện miễn phí, nhập đúng candidate và rollout code/rules/client. Các tài liệu PC giữ để đối chiếu lịch sử, không yêu cầu kết nối PC để tiếp tục.

Production cloud dùng **`SRVN_FILES_PROVIDER=supabase`**, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` và `SRVN_FILES_BUCKET`; không cần thư mục local. `PrivateFileStore` giữ cùng hợp đồng fileId/size/SHA-256; Supabase adapter tạo object không ghi đè, kiểm tra bucket private, đọc lại original trước ACK, có deadline25giây hủy HTTP thật. Provider disk giữ cho bản cũ; Cloud Run/Render/Heroku sẽ từ chối disk. Không tự fallback hoặc coi đổi provider là migration. Backup phải gồm cả Firestore metadata và originals; cache cũ chứa bytes phải được giữ để đối soát/import.

**Bổ sung ngày 30/12/2026:** một allowlist dùng chung giữ hai media đang được mã UI tham chiếu (logo và nền mẫu báo giá); build/PWA và các ZIP không phát hành 17 media nhập tham khảo còn lại. Backend chặn cả URL thường, alias Windows và URL nội bộ Vite `/public`/`/@fs`, kể cả khi `dist` cũ còn file. Tất cả 19 file nguồn vẫn giữ nguyên trong Git. Trước rollout phải đối soát custom template/record Firestore cũ có URL trỏ đến media bị chặn; chưa có inventory production để khẳng định chúng không được dữ liệu thật sử dụng. Bộ kiểm chứng local mới và 15 ca regression của chính runner được ghi trong [CI_RECOVERY.md](docs/CI_RECOVERY.md); không thay đổi workflow hoặc version.

**Các sửa cần giữ khi tiếp quản:** download có deadline HTTP90giây và transaction kiểm lại quyền/binding sau đọc bytes, trước khi trả tệp; người bị khóa hoặc mất quyền trong lúc cloud đọc phải bị từ chối. Thêm phiên bản mới không làm mất quyền tải phiên bản lịch sử hợp lệ. Admin profile/marker atomic, giữ marker cũ; Manager giữ owner của Sale bị khóa đúng team qua OR query và index mới; cloud chặn CRUD tài khoản local, phòng ban chỉ đọc vì chưa có shared catalog/inventory thật. Gán Manager và lưu cấu hình công ty chỉ success/audit sau ACK, cloud snapshot là nguồn state; company dùng strict partial merge, không giá mẫu hoặc tự ghi khi login. Các thay đổi giữ RBAC4cấp, tab Trucking trong Báo giá, VI/EN, themes, PWA và các API hiện hữu. Mã Windows/supervisor giữ tương thích lịch sử.

Dùng Node24 và lockfile: `npm ci`, các quality gates, rồi build/runtime theo runbook cloud. Production chạy Express, không dùng Vite preview. Secrets và Firebase ADC thuộc môi trường host; không chứa trong ZIP, Git hoặc bundle frontend. Đợt cloud không thêm package hoặc đổi lockfile/schema Firestore; blueprint chỉ sửa mô tả nơi lưu bytes. Các thay đổi schema của candidate cũ vẫn cần rollout đồng bộ.

**CI đã xác minh nguyên nhân quan sát được:** run `52561613944` tại commit `69b15837df5ff14bbcbadfc6e6071d54d0d5c9ea` bị chặn trước khi cấp runner. Ngày 30/12/2026, Billing của owner cho thấy hạn mức Actions Compute miễn phí đã dùng hết 100% và ngân sách Actions trả phí hiển thị `Usage blocked`. Giữ ngân sách không phát sinh phí; sau kỳ reset phải kiểm tra lại khả năng chạy, không suy ra mọi khóa tài khoản sẽ tự hết. Chưa thay đổi thanh toán, hạn mức hoặc workflow. `npm run quality:local -- --plan` mô tả các gate cục bộ; kết quả cục bộ được báo riêng, không thay cho GitHub CI. Xem [CI_RECOVERY.md](docs/CI_RECOVERY.md).

**Chưa được chứng minh:** runtime Firebase Admin/ADC trên AI Studio, project/bucket private thật, quota, backup/restore, rules/indexes/readiness dữ liệu thật và candidate mới đang online. Người dùng đã chọn project Supabase BI `vpiwyjcbgaalpayjfcdh` để tạo bucket riêng tư `srvn-originals`. SQL đã truy cập lại được sau health request; automatic approval review từ chối tạo bucket bằng SQL. Dùng Storage API chính thức, không thử lại SQL hoặc đường vòng; bucket chưa được tạo. Chủ dự án đã ủy quyền mục tiêu phát hành, nhưng không có nghĩa tự bật billing hoặc đổi quyền project khác. Đợt lưu tệp trước có `private_files` và thay đổi rules/schema cần rollout đồng bộ; query Manager cần index `users(managerId, role, status)` + Rules + client cùng đợt. Không migration dữ liệu thật cho các bản sửa ACK/company.

---

# Lịch sử bàn giao và handbook gốc — giữ nguyên để đối chiếu

Các khối và hướng dẫn bên dưới phản ánh từng đợt trước, gồm hướng Cloud Run, Connect RAM/QA và cấu hình cũ. Khi khác với phần hiện hành ở trên, dùng tài liệu hiện hành được liên kết; không diễn giải lịch sử là trạng thái đã deploy.

> **Hướng hosting mới — PC Windows, 29/12/2026, tiếp nối `08709771`:** Người dùng xác nhận PC Windows 10/11 chạy liên tục và domain `sunrisevnlog.com`. Đã chuẩn bị native Node 24 + Task Scheduler + named Cloudflare Tunnel cho hostname đề xuất `https://os.sunrisevnlog.com`, giữ Firebase hiện hữu. Bổ sung listener loopback, supervisor/log rotation và scripts tạo cấu hình/đăng ký Windows; source downloads yêu cầu ACTIVE Admin, không precache PWA; bộ cài ưu tiên HTTPS origin đang chạy. Xem [hướng dẫn PC](docs/PC_SELF_HOST.md) và [kiểm tra PC](docs/PC_HOST_VERIFICATION.md). **Chưa cài trên PC, chưa thay DNS/tạo tunnel hoặc phát hành online; chưa có credential/provider thật.** Các giới hạn lưu tệp Connect/Document Vault, data migration, CI và Windows acceptance vẫn phải xử lý trước bản chính thức. Không tăng version hoặc thay schema trong đợt host này. Các ghi chép Cloud Run bên dưới là lịch sử của hướng triển khai trước đó.

> **Đợt sửa logic để phát hành ngày 29/12/2026, tiếp nối `be51122`:** Chủ dự án đã chọn **Cloud Run + Firebase hiện tại** (`named-howl-6km2h`, named database giữ nguyên) và yêu cầu phát hành online. Đã sửa bảo toàn chiết khấu/overhead khi chuyển báo giá thành lô hàng, chống tạo trùng lô/hóa đơn, thanh toán theo cent và idempotency, biểu đồ dòng tiền từ ledger thật, editor vận hành và nhãn booking DRAFT khi chưa được xác nhận. CRM bổ sung bảo vệ retry/phiên và cấm người đề nghị tự duyệt. Production preflight áp dụng cả khi chạy trực tiếp `node server.ts`; có probe dữ liệu chỉ đọc với cờ `--live`. Xem [sửa nghiệp vụ](docs/SHIPMENT_FINANCE_CORRECTIONS.md), [QA](docs/QA_CANDIDATE.md) và [Cloud Run](docs/PRODUCTION_PREPARATION.md). **Chưa triển khai online:** chưa có quyền triển khai Google Cloud trong phiên làm việc; Console trả HTTP 403; CI cần kiểm tra trên commit cuối, inventory/backup/migration và provider thật chưa được xác minh. Không tự sửa dữ liệu lịch sử để khớp công thức mới.

> **Đợt CRM ngày 29/12/2026, tiếp nối `108840c`:** Đã thêm quản lý mã số thuế, cảnh báo trùng giữa Sales, chuyển một khách và hoán đổi hai khách với popup đồng thuận/duyệt. Tạo/đổi MST/chủ sở hữu dùng `/api/crm/*`; scoped Firestore snapshot vẫn là nguồn cập nhật state. Ba collection server-only mới và marker `settings/customer_identity` cần được đối soát trước sử dụng. Đọc [hướng dẫn CRM](docs/CRM_FEATURE_GUIDE.md), [rollout MST](docs/CRM_IDENTITY_ROLLOUT.md) và [QA hiện hành](docs/QA_CANDIDATE.md). **Chưa merge, deploy code/rules, chạy migration hoặc bật marker trên dữ liệu thật.**

> **Candidate nền ngày 29/12/2026:** Phần bàn giao gốc bên dưới mô tả baseline. Candidate đã bổ sung Firebase Admin API auth, lời mời atomic, dữ liệu workspace v2 có owner/team ACL, SMTP ledger, mời nhiều nhân sự từ danh sách, PDF → email trực tiếp và kiểm tra runtime với production dependencies cài mới. Đọc [Firestore rollout](docs/FIRESTORE_V2_ROLLOUT.md), [mời thành viên](docs/TEAM_ONBOARDING.md), [PDF/email](docs/QUOTATION_PDF_EMAIL.md), [backend](docs/BACKEND_READINESS.md), [production](docs/PRODUCTION_PREPARATION.md) và [runtime verification](docs/RUNTIME_VERIFICATION.md) trước khi áp dụng. Phạm vi sửa tại [thay đổi candidate](docs/CHANGES_CANDIDATE.md). `package-lock.json` là lockfile cho các lệnh npm trong candidate; dùng `npm ci`.

# Sunrise Business OS — Tài liệu bàn giao mã nguồn (ChatGPT / Developer Handoff)

Tài liệu này mô tả đầy đủ kiến trúc, cấu trúc mã nguồn, dữ liệu, phân quyền, API, biến môi trường và cách chạy **Sunrise Business OS** để tiếp tục phát triển trên **ChatGPT**, **Codex**, **VS Code** hoặc **Cursor**.

---

## 1. Tổng quan dự án

- **Tên ứng dụng:** Sunrise Business OS (`Sunrise OS`)
- **Lĩnh vực:** Hệ điều hành doanh nghiệp Logistics / Freight Forwarding (ERP, CRM, TMS, Pricing, Quotations, Finance, BI, Chat nội bộ, Lịch tàu & Tracking, AI Assistant).
- **Quy mô vận hành:** Thiết kế cho đội ngũ **~15 nhân sự** đồng bộ dữ liệu thời gian thực qua Firebase Firestore + Firebase Authentication.
- **Ngôn ngữ giao diện:** Song ngữ Việt / Anh (`src/domain/i18n.ts`).
- **Giao diện & Theme:** React 19 + Tailwind CSS v4 (`@custom-variant dark`), thiết kế hiện đại hỗ trợ 4 mùa (`spring`, `summer`, `autumn`, `winter`) + chế độ `default` + hiệu ứng thời tiết.
- **Cài đặt Desktop/Mobile (PWA):** `vite-plugin-pwa` + trình tạo file cài đặt Windows (`.bat`, `.url`), macOS (`.command`, `.webloc`), hướng dẫn iOS/Android tại `src/components/shell/AppInstallerModal.tsx`.

---

## 2. Công nghệ & Stack chính

| Tầng | Công nghệ |
|------|-----------|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS v4, TanStack Query v5, Recharts, Framer Motion, GSAP, Lucide Icons |
| PDF / Export | `jspdf`, `html-to-image`, `src/domain/excelUtils.ts`, `src/domain/pdfTemplateEngine.ts` |
| Backend | Node.js + Express (`server.ts`, chạy bằng `tsx server.ts` ở dev / `node server.ts` khi build) |
| Database & Auth | Firebase Authentication (Google Sign-In) + Cloud Firestore (Enterprise edition) |
| AI SDK | `@google/genai` (server-side qua `ai.interactions.create`, model chính `gemini-3.5-flash-lite`, fallback `gemini-helium` cho search grounding) |
| Realtime Chat nội bộ | Express SSE (`/api/connect/stream`) + `server/connectStore.ts` |
| Email gửi khách | `nodemailer` qua biến môi trường SMTP |
| Testing & Lint | `vitest`, `tsc --noEmit`, ESLint (`@firebase/eslint-plugin-security-rules` cho `firestore.rules`) |

---

## 3. Lệnh chạy & kiểm tra

```bash
# Cài dependencies
npm install

# Chạy môi trường phát triển (Express + Vite middleware trên cổng 3000)
npm run dev

# Build bản production (ra thư mục dist/)
npm run build

# Chạy bản production
NODE_ENV=production npm start

# Kiểm tra TypeScript
npm run lint

# Chạy Unit & Security test
npm test

# Kiểm tra quy tắc bảo mật Firestore
npx eslint firestore.rules
```

> Lưu ý: `vite.config.ts` có plugin `copy-unbundled-src-assets` tự copy `src/assets` sang `dist/src/assets` khi build để đảm bảo các đường dẫn `/src/assets/images/...` hoạt động ổn định trên production.

---

## 4. Biến môi trường (`.env`)

Sao chép `.env.example` thành `.env` (KHÔNG commit `.env` lên Git):

```env
# Bắt buộc nếu dùng tính năng AI (tra lịch tàu online, phân tích tin nhắn/file báo giá, trợ lý AI, AI Copilot chat)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"

# URL công khai của ứng dụng
APP_URL="http://localhost:3000"

# Khuyến nghị cho môi trường production (ký token phiên làm việc nội bộ)
SESSION_SECRET="RANDOM_LONG_SECRET"

# Mật khẩu demo cho tài khoản QA nội bộ (chỉ dùng nội bộ/dev)
QA_DEMO_PASSWORD="YOUR_STRONG_PASSWORD"

# Tùy chọn: Cấu hình SMTP để gửi email báo giá thật
SMTP_HOST=""
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER=""
SMTP_PASS=""
SMTP_FROM=""
```

### Cấu hình Firebase Client
File `firebase-applet-config.json` chứa cấu hình Web SDK công khai của project Firebase hiện tại (`projectId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, ...).
- Database ID đang dùng: `ai-studio-sunrisebusinesso-5a9401b5-4acd-4f3d-8f92-be132c253b1f`
- Nếu chuyển sang project Firebase riêng mới, cập nhật `firebase-applet-config.json`, cập nhật `BOOTSTRAPPED_ADMIN_EMAIL` trong `src/lib/firebase.ts` và deploy `firestore.rules` lên project mới.

---

## 5. Cấu trúc thư mục quan trọng

```text
.
├── server.ts                         # Express server: API auth, Connect SSE chat, AI Gemini, schedules, tracking, email
├── server/
│   └── connectStore.ts               # State/RBAC/audit store cho Sunrise Connect chat nội bộ
├── firestore.rules                   # Quy tắc bảo mật Firestore (đồng bộ 1:1 với firebase-blueprint.json)
├── firebase-blueprint.json           # JSON Schema định nghĩa các collection & giới hạn dữ liệu
├── firebase-applet-config.json       # Cấu hình Firebase Web SDK (client)
├── src/
│   ├── App.tsx                       # Root app, điều hướng module
│   ├── main.tsx                      # Entry point & PWA registration
│   ├── index.css                     # Tailwind CSS v4 + dark variant + theme tokens
│   ├── lib/
│   │   ├── firebase.ts               # Khởi tạo Firebase App/Auth/Firestore + handleFirestoreError
│   │   ├── cloudStore.ts             # CRUD users, invites, audit logs, assignUserManagerInCloud
│   │   └── workspaceCloudSync.ts     # Đồng bộ dữ liệu nghiệp vụ lên Firestore workspace_records
│   ├── store/
│   │   ├── FirebaseAuthContext.tsx   # Trạng thái đăng nhập Google & profile
│   │   ├── OsContext.tsx             # Store trung tâm (customers, rates, quotations, shipments, tasks, users...)
│   │   └── WeatherContext.tsx        # Thời tiết & hiệu ứng theo mùa
│   ├── domain/
│   │   ├── types.ts                  # Toàn bộ TypeScript interfaces/types
│   │   ├── rbac.ts                   # Phân quyền 4 cấp, helper quản lý team sales & Maker-Checker
│   │   ├── logisticsEngine.ts        # Logic tính cước, biên lợi nhuận, quy đổi tiền tệ
│   │   ├── truckingSurcharges.ts     # Bảng giá & phụ phí Trucking các tỉnh Việt Nam
│   │   ├── installerGenerator.ts     # Tạo file cài đặt Windows/macOS & hướng dẫn triển khai
│   │   ├── pdfTemplateEngine.ts      # Xuất mẫu báo giá PDF
│   │   ├── portNormalizer.ts         # Chuẩn hóa mã cảng UN/LOCODE
│   │   ├── sailingScheduleReference.ts # Dữ liệu tuyến tàu tham khảo dự phòng
│   │   └── __tests__/                # Vitest unit & security tests
│   ├── modules/
│   │   ├── DashboardModule.tsx       # Tổng quan KPI (đã gỡ nút Giá Trucking)
│   │   ├── CrmModule.tsx             # Khách hàng 360° (lọc theo team + đổi người phụ trách)
│   │   ├── PricingModule.tsx         # Kho giá cước & phụ phí + AI parse tin nhắn/file
│   │   ├── QuotationsModule.tsx      # Báo giá 4 bước + Tab Giá & Báo giá Trucking tích hợp
│   │   ├── ShipmentsModule.tsx       # Lô hàng & Vận tải (lọc theo team)
│   │   ├── ScheduleTrackingModule.tsx # Lịch tàu trực tuyến (AI) + Tracking tàu/container
│   │   ├── FinanceModule.tsx         # Công nợ & Duyệt lãi Maker-Checker
│   │   ├── BiModule.tsx              # Phân tích giá & thị trường
│   │   ├── TeamModule.tsx            # Quản lý nhóm + Tab Cơ cấu & Team Sales
│   │   ├── AdminModule.tsx           # Quản trị hệ thống + OrgStructureCard + CloudRbacPanel
│   │   ├── DocumentsModule.tsx       # Kho chứng từ
│   │   ├── EmailModule.tsx           # Email nội bộ & khách hàng
│   │   ├── AiAssistantModule.tsx     # Trợ lý AI đọc dữ liệu workspace (read-only)
│   │   └── ProfileModule.tsx         # Tài khoản cá nhân
│   └── components/
│       ├── admin/
│       │   ├── OrgStructureCard.tsx  # Sơ đồ tổ chức 4 cấp Admin → Giám đốc → Sale Manager → Sale
│       │   └── CloudRbacPanel.tsx    # Quản lý người dùng & lời mời trên Firestore
│       ├── quotations/
│       │   └── QuotationWizardModal.tsx # Wizard 4 bước, có công tắc Bật/Tắt mục Trucking
│       └── shell/
│           ├── AppShell.tsx          # Layout sidebar/header/mobile navigation
│           └── AppInstallerModal.tsx # Trung tâm tải bộ cài PWA & gói mã nguồn (.zip)
└── docs/                             # Tài liệu SQL tham khảo, bảo mật và bàn giao chat nội bộ
```

---

## 6. Cơ cấu quản lý & Phân quyền (4 cấp)

Định nghĩa tại `src/domain/rbac.ts`, `src/lib/cloudStore.ts` và bảo vệ phía server bằng `firestore.rules`:

1. **Admin (`super_admin`, Tier 5):** Toàn quyền hệ thống, quản lý vai trò, lời mời và gán `managerId`.
2. **Giám đốc (`executive_director`, Tier 4):** Xem toàn bộ dữ liệu công ty, duyệt Maker-Checker, được gán/đổi `managerId` cho `sales_executive` và `sales_manager` (không thể tự nâng quyền lên Admin hoặc đổi trạng thái khóa tài khoản).
3. **Sale Manager (`sales_manager`, Tier 3):** Chỉ quản lý nhân sự thuộc team mình (`u.managerId === manager.id`) trên CRM, Báo giá, Lô hàng; được chuyển quyền phụ trách khách hàng trong nội bộ team.
4. **Sale Executive (`sales_executive`, Tier 1):** Chỉ xem và thao tác trên dữ liệu mình phụ trách (`ownerId` / `salesOwnerId === user.id`).

---

## 7. Danh sách API Backend (`server.ts`)

- **Hệ thống & Auth:** `GET /api/health`, `POST /api/auth/login`, `POST /api/auth/preview-token` (tắt ở production)
- **Sunrise Connect (Chat nội bộ, yêu cầu Bearer token):**
  `GET /api/connect/state`, `GET /api/connect/stream`, `POST /api/connect/channels`, `PATCH /api/connect/channels/:threadId/members`, `POST /api/connect/messages`, `PATCH /api/connect/messages/:messageId`, `DELETE /api/connect/messages/:messageId`, `POST /api/connect/messages/:messageId/reactions`, `POST /api/connect/messages/:messageId/flag`, `POST /api/connect/typing`, `POST /api/connect/read`, `GET /api/connect/attachments/:attachmentId`, `POST /api/connect/retention/purge`, `GET /api/connect/audit`, `POST /api/connect/ai`
- **AI & Nghiệp vụ:**
  `POST /api/ai/assist`, `POST /api/ai/parse-pricing-message`, `POST /api/ai/parse-quote-file`, `GET /api/schedules/status`, `POST /api/schedules/search`, `POST /api/tracking/vessel`, `POST /api/tracking/cargo`
- **Email SMTP:** `GET /api/email/status`, `POST /api/email/send`

---

## 8. Những cập nhật gần nhất đã hoàn thành

1. **Chuyển dữ liệu tập trung sang Firebase Firestore:** `users`, `invites`, `workspace_records`, `sailing_schedules`, `quote_templates`, `settings/company`, `audit_logs` kèm `firestore.rules` đã deploy.
2. **Phân bố cơ cấu quản lý 4 cấp:** Thêm `managerId`, sơ đồ tổ chức `OrgStructureCard`, gán quản lý trực tiếp trong `AdminModule`/`CloudRbacPanel`, tab `Cơ cấu & Team Sales` trong `TeamModule`, và lọc dữ liệu theo team trong CRM / Báo giá / Lô hàng.
3. **Di chuyển báo giá Trucking từ Dashboard sang menu Báo giá:**
   - Gỡ nút `"Giá Trucking"` và các tham chiếu Trucking khỏi `DashboardModule`.
   - Thêm tab **Giá & Báo giá Trucking** trực tiếp trong `QuotationsModule` (lọc miền, tìm kiếm, `20DC`/`40HC`, tạo báo giá Trucking 1 click).
   - Thêm công tắc bật/tắt (`role="switch"`) phần **Trucking** ngay trong `QuotationWizardModal` (tắt sẽ tự dọn các dòng phụ phí Trucking tự động).
4. **Cập nhật AI model & xử lý timeout:** Dùng `gemini-3.5-flash-lite` cho các endpoint chính và có fallback `gemini-helium` + tuyến chuẩn tham khảo khi AI search timeout/hết quota.
5. **Trung tâm Bộ cài Phần mềm:** Tạo script Windows/macOS, PWA icons, và bổ sung tải gói mã nguồn `.zip` ngay trong `AppInstallerModal`.

---

## 9. Mẫu lưu ý & Prompt khởi đầu khi chuyển sang ChatGPT

Khi upload file `sunrise-business-os-code-only.zip` vào ChatGPT, bạn có thể dán prompt mẫu sau:

```text
Đây là mã nguồn dự án Sunrise Business OS (React 19, Vite, TypeScript, Tailwind CSS v4, Express server.ts, Firebase Firestore + Auth, Gemini @google/genai).
Hãy đọc file CHATGPT_HANDOFF.md, package.json, firestore.rules, src/domain/types.ts và src/domain/rbac.ts trước để nắm toàn bộ kiến trúc và quy ước.
Lưu ý:
- Giữ nguyên logic RBAC 4 cấp (Admin -> Giám đốc -> Sale Manager -> Sale Executive) và cơ chế đồng bộ Firestore.
- Không hardcode API key/secrets trong mã nguồn.
- Giữ nguyên chức năng bật/tắt Trucking trong menu Báo giá và Wizard 4 bước.
- Luôn phản hồi bằng tiếng Việt ngắn gọn, sửa đúng phạm vi được yêu cầu.

Yêu cầu tiếp theo của tôi là: [MÔ TẢ TÍNH NĂNG HOẶC LỖI BẠN MUỐN LÀM TIẾP]
```
