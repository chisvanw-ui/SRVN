# Chuẩn bị triển khai Sunrise Business OS

**Trạng thái: candidate để review; chưa triển khai Production, chưa chạy migration thật.** Giữ phiên bản ứng dụng trong package.json. Không merge hoặc áp dụng rules mới độc lập với kế hoạch chuyển đổi dữ liệu.

## 1. Các thành phần đã chuẩn bị

- Dockerfile nhiều stage, Node.js 24, chạy bằng user `node`, build frontend và giữ plugin copy-unbundled-src-assets/PWA.
- package-lock.json cho `npm ci`; cấu hình TypeScript, unit tests, kiểm tra rules, Firestore Emulator và HTTP smoke trong CI.
- `.env.example` có cấu hình Firebase Admin ADC, named database, Gemini, SMTP, QA và session secret.
- `npm run check:production` kiểm tra cấu trúc môi trường khi NODE_ENV=production; `npm start` chạy preflight trước server.
- Firestore schema v2, indexes, rules bảo trì và công cụ **offline** lập kế hoạch chuyển đổi, theo [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md).

## 2. Các lệnh kiểm tra

```bash
npm ci
npm run lint
npm test
npm run lint:rules
npm run test:rules
python3 scripts/package-handoff.py
npm run build
npm run test:production
npm run test:runtime
```

Firebase CLI trong lockfile yêu cầu Java 25. Emulator chỉ dùng project `demo-*` và localhost; không thay project ID bằng project thật khi chạy test. `npm test` thông thường bỏ qua các test cần Emulator; phải chạy riêng `npm run test:rules`.

Browser regression chạy trên fixture cô lập, chặn request ra ngoài máy kiểm tra:

```bash
npx playwright install chromium
npm run test:browser
```

Script tự mở Vite trên loopback trong cùng process và đóng khi hoàn tất; không cần server hay terminal riêng. Có thể đặt SRVN_CHROMIUM_PATH trỏ tới bản Chromium đã cài. `test-results/` chỉ chứa dữ liệu kiểm thử và không được commit hoặc đưa vào image/ZIP. Fixture PDF kiểm tra báo giá dài, đính kèm vào email, bỏ attachment cũ và tên file dài trên mobile. Fixture mời thành viên kiểm tra 15 người, lỗi một phần/retry, clipboard, VI/EN và đổi tài khoản.

`test:runtime` cần ZIP và `dist` đã tạo ở các bước trước. Script tự cài production dependencies vào thư mục tạm ngoài repository; không dùng node_modules của workspace, credential hoặc provider thật. Chi tiết phạm vi và giới hạn nằm trong [RUNTIME_VERIFICATION.md](RUNTIME_VERIFICATION.md). Máy không có Docker vẫn chạy được bước này; kết quả Docker image build/run phải ghi riêng.

## 3. Firebase và secrets

Frontend dùng public config trong `firebase-applet-config.json`. Backend dùng Application Default Credentials; không dùng apiKey của Web SDK làm credential server. FIREBASE_PROJECT_ID và FIRESTORE_DATABASE_ID phải khớp dự án/database đã được duyệt.

Cloud Run dùng service account gắn vào service. VPS dùng credential được mount ngoài repository, cấu hình GOOGLE_APPLICATION_CREDENTIALS. Cấp quyền tối thiểu cần thiết cho đọc người dùng Firebase Auth, xác minh trạng thái thu hồi và thao tác Firestore nghiệp vụ/ledger. Xác minh IAM trên môi trường triển khai; unit tests không chứng minh IAM thật đã đúng.

APP_URL là origin HTTPS công khai, không có path/query. Đăng ký domain đó trong Firebase Authentication Authorized domains và cấu hình Google provider. SESSION_SECRET lấy từ secret manager, ít nhất 32 ký tự. ENABLE_QA_LOGIN=false và không đặt QA_DEMO_PASSWORD trong production.

GEMINI_API_KEY chỉ ở server. Model mặc định giữ theo dự án; phải xác minh tài khoản thực có quyền sử dụng các model đã chọn. SMTP dùng sender công ty; reply-to là email đã xác minh của người gửi. Không cấu hình khóa, mật khẩu hoặc service-account JSON trong Git, Docker image hay biến VITE_*.

## 4. Cloud Run

Build image từ commit đã được duyệt, ghi lại image digest và commit SHA. Container nhận PORT từ Cloud Run và lắng nghe 0.0.0.0. Dùng `/api/health` làm kiểm tra HTTP; endpoint này không chứng minh ADC, Firestore, SMTP hoặc Gemini đã hoạt động.

Gắn service account, secret bindings và APP_URL trước khi chuyển lưu lượng. Frontend có trang đăng nhập công khai; các API nghiệp vụ vẫn kiểm tra Firebase token và hồ sơ ACTIVE. Chính sách cho phép truy cập service ở lớp Cloud Run cần được chủ hệ thống duyệt phù hợp cách truy cập này.

Chat cloud dùng Firestore. SSE Connect lưu RAM là nhánh tương thích và không phù hợp cho chat cần bền vững giữa restart hoặc nhiều instance. Cache AI và rate limit theo instance; đánh giá concurrency/max instances bằng dữ liệu thử và ngân sách API thực trước pilot. Ledger SMTP dùng Firestore để điều phối nhiều instance.

## 5. VPS và custom domain

Chạy image đã kiểm tra hoặc `NODE_ENV=production npm start` với Node 24. Reverse proxy HTTPS chuyển tới cổng ứng dụng, giữ Authorization, cho request JSON tới 15 MB và timeout đủ cho AI. Với SSE, tắt proxy buffering và giữ kết nối lâu hơn heartbeat 25 giây. Chặn truy cập trực tiếp cổng ứng dụng từ Internet khi chỉ dùng reverse proxy.

DNS/domain, chứng chỉ TLS, SMTP sender/SPF/DKIM/DMARC và Firebase Authorized domains phải được xác minh bằng tên miền thật. Theo dõi HTTP 401/403/429/503, lỗi sync/revision, trạng thái email UNKNOWN và quota Gemini. Không ghi token, mật khẩu hay nội dung PDF vào log chẩn đoán.

## 6. Triển khai, rollback và bộ cài

1. Chốt commit, kết quả kiểm tra và phương án backup Firestore/Auth/Storage liên quan.
2. Thực hiện quy trình bảo trì và chuyển đổi v2 đã được phê duyệt; chưa chạy bước này trong phiên phát triển.
3. Xác minh rules/indexes/readiness marker với dữ liệu đại diện và từng vai trò.
4. Kiểm tra đăng nhập thật, một lời mời thật do Admin cho phép, một email SMTP và một lượt AI có nguồn; không tự chạy các thao tác trả phí hoặc gửi người thật trong test.
5. Kiểm tra PWA update, Windows/macOS installer, điện thoại và rollback image trước khi mở pilot.

Rollback ứng dụng và rules phải tương thích schema v2. Không khôi phục rules v1 cho phép đọc rộng chỉ để làm màn hình hoạt động. Khi có lỗi quyền/sync, dùng maintenance rules, giữ backup và recovery drafts; xử lý theo runbook v2.

Trung tâm PWA hiện hữu vẫn được giữ. Tauri `.exe` là hạng mục đóng gói riêng, chưa được build/ký trong candidate này: cần xử lý Google Sign-In qua browser hệ thống, cập nhật ứng dụng, code signing và kiểm tra Windows. Không coi file `.bat`/`.url` PWA là một bản Tauri `.exe`.

### Gói source tải từ trung tâm bộ cài

Docker build chạy `npm ci` theo lockfile, kiểm tra TypeScript, tạo lại ZIP bằng Python rồi mới chạy Vite. Hai ZIP trong `dist/downloads` vì vậy lấy từ source đã COPY vào lần build đó, không dùng ZIP baseline còn trong `public/downloads`. Python 3 chỉ được cài trong build stage; runtime vẫn là Node.js 24.

Giữ nguyên các URL hiện hữu:

- `/downloads/sunrise-business-os-code-only.zip`: mã, cấu hình, `package-lock.json`, schema/rules, tài liệu và logo; bỏ ảnh giao diện lớn như trước.
- `/downloads/sunrise-business-os-full-source.zip`: thêm ảnh giao diện và các asset Aistudio đang được tham chiếu.
- `/downloads/CHATGPT_HANDOFF.md`: bản mới nhất từ root repository.

Khi build ngoài Docker, sau khi chốt tài liệu và source, chạy:

```bash
python3 scripts/package-handoff.py
npm run build
```

Script yêu cầu `package.json`, `package-lock.json` và handoff là file thật. Nó bỏ build/dependencies, `.git`, test-results, playwright-report, `.firebase`, cache, downloads cũ, env thật, các file/tên thư mục credentials và private keys; giữ `.env.example` cùng public Firebase config. Nó cũng nhận diện JSON credential và dấu hiệu private-key trong file đổi tên. Không đi theo symlink của file/thư mục, từ chối output directory/file là symlink và thay từng output bằng file tạm đã ghi xong. Bộ lọc không thay cho việc rà source tránh hardcode secret.

Bộ lọc đóng gói đã được kiểm tra bằng fixture tạm. Trước mỗi lần phát hành, tạo lại hai ZIP sau cập nhật tài liệu cuối, kiểm tra `package-lock.json` và mã mới có trong archive, rồi build/smoke frontend. Không đổi app version, PWA hay hợp đồng API để tạo các gói này.

## Tài liệu chính thức

- [Cloud Run container contract](https://docs.cloud.google.com/run/docs/container-contract)
- [Firebase Admin setup / ADC](https://firebase.google.com/docs/admin/setup)
- [Verify Firebase ID tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firestore rules và query](https://firebase.google.com/docs/firestore/security/rules-query)
- [Firestore rules unit tests](https://firebase.google.com/docs/rules/unit-tests)
- [Node.js TypeScript support](https://nodejs.org/api/typescript.html)

Các giới hạn thực thi và kết quả mới nhất nằm trong hồ sơ QA của candidate; Docker build, IAM, provider thật và production rollout phải được đánh dấu riêng, không suy ra từ `npm run build`.
