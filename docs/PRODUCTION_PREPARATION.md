# Chuẩn bị triển khai Sunrise Business OS

**Hướng phát hành hiện tại, cập nhật 30/12/2026: chỉ online, lưu trữ đám mây, không dùng PC làm máy chủ.** Ưu tiên ứng dụng AI Studio hiện hữu tại [sunrise-business-os.ai.studio](https://sunrise-business-os.ai.studio), giữ Firebase project `named-howl-6km2h`, database `ai-studio-sunrisebusinesso-5a9401b5-4acd-4f3d-8f92-be132c253b1f`; bổ sung bucket Supabase private cho bản gốc chứng từ/đính kèm. Xem [CLOUD_ONLY_DEPLOYMENT.md](CLOUD_ONLY_DEPLOYMENT.md). Phiên bản giữ nguyên `0.0.0`.

**Candidate mới chưa được triển khai, chưa chạy migration thật.** AI Studio hiển thị bản đã publish ngày 22/12/2026 và đang đồng bộ GitHub `main`; bản đó chưa phải nhánh candidate đang phát triển. Không publish lại nguồn cũ để báo hoàn tất. Chưa cấu hình/xác minh bucket, secrets, inventory/backup và quyền runtime thật trong đợt chuyển cloud này. CI phải đạt trên commit phát hành; kết quả local không thay thế gate đó. Không merge hoặc áp dụng rules mới độc lập với kế hoạch chuyển đổi dữ liệu. Tài liệu PC/Tunnel được giữ làm lịch sử, không còn là bước cần người dùng thực hiện. Tên miền `sunrisevnlog.com` chưa được đổi DNS hay gắn vào ứng dụng trong đợt này.

## 1. Các thành phần đã chuẩn bị

- Dockerfile nhiều stage, Node.js 24, chạy bằng user `node`, build frontend và giữ plugin copy-unbundled-src-assets/PWA.
- package-lock.json cho `npm ci`; cấu hình TypeScript, unit tests, kiểm tra rules, Firestore Emulator và HTTP smoke trong CI.
- `.env.example` có cấu hình Firebase Admin ADC, named database, Gemini, SMTP, QA, session secret và lựa chọn kho bản gốc `disk`/`supabase`.
- `npm run check:production` kiểm tra cấu trúc môi trường khi NODE_ENV=production; `npm start` và chạy trực tiếp `node server.ts` đều chặn khởi động khi cấu hình không hợp lệ. Project/database thực dùng ở backend phải khớp public config của frontend.
- Preflight chỉ yêu cầu thư mục `SRVN_FILES_DIR` khi provider là `disk`. Trên runtime nhận diện qua `K_SERVICE`, `RENDER` hoặc `DYNO`, production từ chối disk; provider Supabase phải có URL dự án, server secret và tên bucket hợp lệ. Kiểm tra cấu trúc không chứng minh bucket private, dung lượng còn trống hoặc quyền truy cập provider thật.
- `npm run check:production:data` mặc định chỉ hiện hướng dẫn; thêm `-- --live` mới kiểm tra mẫu dữ liệu thật theo chế độ chỉ đọc, bằng ADC đã cấp cho runtime.
- `firebase.release.json` và `firebase.maintenance.json` chỉ rõ named database hiện hữu, tránh áp dụng nhầm vào `(default)`. Chưa chạy deploy từ các cấu hình này.
- Firestore schema v2, indexes, rules bảo trì và công cụ **offline** lập kế hoạch chuyển đổi, theo [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md).

## 2. Các lệnh kiểm tra

```bash
npm ci
npm run lint
npm test
npm run lint:rules
npm run test:rules
npx playwright install --with-deps chromium
npm run test:browser
npm run test:store-browser
npm run test:private-files-browser
npm run test:private-files-store-browser
python3 scripts/package-handoff.py
npm run build
npm run test:production
npm run test:runtime
docker build --tag sunrise-os:ci .
```

Đây là 15 shell gates hiện hữu trong `.github/workflows/quality.yml`; không bỏ gate vì đổi hosting hoặc GitHub Actions hết quota. Repo chưa có pipeline Cloud Build đã được kiểm chứng; `Publish`/Docker build thành công không thay thế toàn bộ các bước này.

Firebase CLI trong lockfile yêu cầu Java 25. Emulator chỉ dùng project `demo-*` và localhost; không thay project ID bằng project thật khi chạy test. `npm test` thông thường bỏ qua các test cần Emulator; phải chạy riêng `npm run test:rules`.

Browser regression chạy trên fixture cô lập, chặn request ra ngoài máy kiểm tra.

Script tự mở Vite trên loopback trong cùng process và đóng khi hoàn tất; không cần server hay terminal riêng. Có thể đặt SRVN_CHROMIUM_PATH trỏ tới bản Chromium đã cài. `test-results/` chỉ chứa dữ liệu kiểm thử và không được commit hoặc đưa vào image/ZIP. Fixture PDF kiểm tra báo giá dài, đính kèm vào email, bỏ attachment cũ và tên file dài trên mobile. Fixture mời thành viên kiểm tra 15 người, lỗi một phần/retry, clipboard, VI/EN và đổi tài khoản. Fixture vận hành kiểm tra popup lưu, xung đột, phiên và mobile. `test:store-browser` dùng React StrictMode và OsProvider thật với dữ liệu QA cô lập để kiểm tra thanh toán, tạo hóa đơn và cập nhật vận hành đồng thời; không đăng nhập Firebase hoặc ghi dữ liệu production.

`test:runtime` cần ZIP và `dist` đã tạo ở các bước trước. Script tự cài production dependencies vào thư mục tạm ngoài repository; không dùng node_modules của workspace, credential hoặc provider thật. Chi tiết phạm vi và giới hạn nằm trong [RUNTIME_VERIFICATION.md](RUNTIME_VERIFICATION.md). Máy không có Docker vẫn chạy được bước này; kết quả Docker image build/run phải ghi riêng.

## 3. Firebase và secrets

Frontend dùng public config trong `firebase-applet-config.json`. Backend dùng Application Default Credentials; không dùng apiKey của Web SDK làm credential server. FIREBASE_PROJECT_ID và FIRESTORE_DATABASE_ID phải khớp dự án/database đã được duyệt.

Cloud Run dùng service account gắn vào service. VPS dùng credential được mount ngoài repository, cấu hình GOOGLE_APPLICATION_CREDENTIALS. Cấp quyền tối thiểu cần thiết cho đọc người dùng Firebase Auth, xác minh trạng thái thu hồi và thao tác Firestore nghiệp vụ/ledger. Xác minh IAM trên môi trường triển khai; unit tests không chứng minh IAM thật đã đúng.

APP_URL là origin HTTPS công khai, không có path/query. Đăng ký domain đó trong Firebase Authentication Authorized domains và cấu hình Google provider. SESSION_SECRET lấy từ secret manager, ít nhất 32 ký tự. ENABLE_QA_LOGIN=false và không đặt QA_DEMO_PASSWORD trong production.

Nếu Cloud Run nằm ở project khác với Firebase, đặt `FIREBASE_PROJECT_ID` bằng project trong `firebase-applet-config.json`; không để `GOOGLE_CLOUD_PROJECT` của host ngầm chuyển backend sang database khác. Khi đổi đích Firebase có chủ đích, cập nhật public config, hai file deploy JSON, biến môi trường và build frontend cùng một lần.

GEMINI_API_KEY chỉ ở server. Model mặc định giữ theo dự án; phải xác minh tài khoản thực có quyền sử dụng các model đã chọn. SMTP dùng sender công ty; reply-to là email đã xác minh của người gửi. Không cấu hình khóa, mật khẩu hoặc service-account JSON trong Git, Docker image hay biến VITE_*.

Với kho cloud, đặt `SRVN_FILES_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` và `SRVN_FILES_BUCKET` qua giao diện cấu hình/secrets của host. Bucket phải private. Không dùng publishable/anon key, không đưa secret vào chat hoặc frontend; mọi đọc/ghi tệp tiếp tục đi qua Express và phân quyền Firebase. Không đặt `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `STORAGE_EMULATOR_HOST` hoặc `FIREBASE_STORAGE_EMULATOR_HOST` ở production. Xem giới hạn Free và bước kiểm tra kho thật trong [hướng dẫn cloud](CLOUD_ONLY_DEPLOYMENT.md).

### Probe chỉ đọc trước rollout

```bash
# Chỉ in hướng dẫn; không khởi tạo Firebase hoặc đọc credential.
npm run check:production:data

# Chạy trong runtime đã có APP_URL, SESSION_SECRET và ADC hợp lệ.
NODE_ENV=production npm run check:production:data -- --live
```

Probe đọc hai marker, tối đa 20 Admin marker/profile và Auth tương ứng, cùng một registry claim/customer. Deadline 20 giây, cleanup tối đa thêm một giây. Báo cáo chỉ có trạng thái, số lượng, mã lỗi cố định và project/database công khai; không in UID, MST, tên khách hàng, email, token hay thông báo provider thô. Không có đường ghi DB, gửi mail, gọi AI hoặc tự bật marker.

Exit `0` của lượt `--live` chỉ xác nhận **mẫu vừa đọc** đạt; báo cáo luôn có `sampleOnly: true`, `certifiesFullRegistry: false`, `certifiesWriteIam: false`. Exit `2` cho biết chưa xác minh được mẫu, cấu hình sai hoặc truy cập thất bại. Registry trống được báo riêng, không suy ra dữ liệu cả công ty lỗi hoặc hợp lệ. Phải đối soát toàn inventory/backup, rules/indexes và quyền ghi IAM trước mở sử dụng. Không gọi `GET /api/crm/requests` để làm probe chỉ đọc vì API đó có thể đánh dấu request lỗi thời và ghi audit.

Hai file JSON deploy dùng named database trong public config. Chỉ chạy lệnh sau khi đã hoàn tất trình tự backup/migration ở runbook; đây không phải lệnh khởi tạo hoặc migrate dữ liệu:

```bash
npx firebase deploy --project named-howl-6km2h --config firebase.release.json --only firestore:rules,firestore:indexes
```

Cấu hình maintenance chỉ trỏ tới deny rules hiện hữu, dùng trong cửa sổ bảo trì đã được lên kế hoạch. Firebase CLI cho phép tách rules/indexes theo từng named database; xem [cấu hình nhiều database](https://firebase.google.com/docs/cli#configuration_for_multiple_cloud_firestore_databases).

## 4. AI Studio và Cloud Run

AI Studio hiện hữu là điểm phát hành ưu tiên; phải đồng bộ đúng commit candidate đã qua kiểm tra trước khi publish. Cloud Run do chủ dự án quản lý trực tiếp là phương án thay thế khi có quyền và điều kiện dịch vụ phù hợp. Console HTTP 403 từng ghi nhận chưa được coi là đã giải quyết; không tự bật billing hay tạo project/service account để vượt giới hạn tài khoản.

**Kho bản gốc trên cloud:** cấu hình provider `supabase` với bucket private đã xác minh. Không đặt `SRVN_FILES_DIR=/tmp/...` hoặc thư mục trong container để vượt preflight. Các bản cài disk cũ vẫn cần ổ bền vững ngoài cây ứng dụng; dữ liệu từ disk không tự xuất hiện trong bucket khi đổi provider. Phải đối soát và chuyển bản gốc có kiểm tra size/checksum trước khi đổi một hệ thống đã có tệp thật. Xem [PRIVATE_FILES_STORAGE.md](PRIVATE_FILES_STORAGE.md) và [CLOUD_ONLY_DEPLOYMENT.md](CLOUD_ONLY_DEPLOYMENT.md).

Build image từ commit đã được duyệt, ghi lại image digest và commit SHA. Container nhận PORT từ Cloud Run và lắng nghe 0.0.0.0. Dùng `/api/health` làm kiểm tra HTTP; endpoint này không chứng minh ADC, Firestore, SMTP hoặc Gemini đã hoạt động.

Gắn service account, secret bindings và APP_URL trước khi chuyển lưu lượng. Frontend có trang đăng nhập công khai; các API nghiệp vụ vẫn kiểm tra Firebase token và hồ sơ ACTIVE. Chính sách cho phép truy cập service ở lớp Cloud Run cần được chủ hệ thống duyệt phù hợp cách truy cập này.

Với service hiện hữu, đưa revision mới lên trước mà chưa nhận lưu lượng chính, kiểm tra qua revision tag rồi chuyển lưu lượng sau khi dữ liệu/schema đã tương thích. Ghi rõ revision trước để rollback; không chuyển lại image cũ nếu image đó không đọc được schema hiện tại. [Hướng dẫn rollout và rollback Cloud Run](https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration).

Chat cloud dùng Firestore: `OsContext` không mở SSE Connect khi `cloudAuthActive=true`. SSE Connect lưu RAM là nhánh tương thích và không phù hợp cho chat cần bền vững giữa restart hoặc nhiều instance. Cache AI và rate limit theo instance; đánh giá concurrency/max instances bằng dữ liệu thử và ngân sách API thực trước pilot. Ledger SMTP dùng Firestore để điều phối nhiều instance.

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

`/downloads/*` được bảo vệ bằng Firebase Bearer token và quyền ACTIVE Admin ở production, gồm HEAD/Range/conditional requests. UI tải source qua fetch có token; PWA chỉ precache tài nguyên công khai. Bộ cài ưu tiên current HTTPS origin hợp lệ để không đưa nhân viên sang bản host cũ. Dev/preview server không phải production server; không công bố Vite development hoặc `npm run preview` lên Internet vì chúng không chạy qua Express auth.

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

- [AI Studio: xuất bản ứng dụng và giới hạn tài khoản đủ điều kiện](https://developers.googleblog.com/publish-more-apps-google-ai-studio/)
- [Google Cloud Starter Tier](https://docs.cloud.google.com/docs/starter-tier)
- [Supabase Pricing](https://supabase.com/pricing)
- [Supabase Free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Cloud Run container contract](https://docs.cloud.google.com/run/docs/container-contract)
- [Firebase Admin setup / ADC](https://firebase.google.com/docs/admin/setup)
- [Verify Firebase ID tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firestore rules và query](https://firebase.google.com/docs/firestore/security/rules-query)
- [Firestore rules unit tests](https://firebase.google.com/docs/rules/unit-tests)
- [Node.js TypeScript support](https://nodejs.org/api/typescript.html)

Các giới hạn thực thi và kết quả mới nhất nằm trong hồ sơ QA của candidate; Docker build, IAM, provider thật và production rollout phải được đánh dấu riêng, không suy ra từ `npm run build`.
