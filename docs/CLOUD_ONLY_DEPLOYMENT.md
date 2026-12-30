# Phát hành hoàn toàn online

Cập nhật 30/12/2026. Yêu cầu hiện hành: dùng phần mềm và lưu dữ liệu trên đám mây; không cần PC công ty chạy liên tục, Task Scheduler hay Cloudflare Tunnel.

## 1. Kiến trúc và trạng thái

| Thành phần | Đích sử dụng | Trạng thái của candidate |
| --- | --- | --- |
| Web/PWA và Express API | Ứng dụng AI Studio hiện hữu tại [sunrise-business-os.ai.studio](https://sunrise-business-os.ai.studio) | AI Studio hiển thị đã publish ngày 22/12/2026; đang đồng bộ GitHub `main`, chưa phải candidate mới. |
| Đăng nhập và dữ liệu nghiệp vụ | Firebase Auth, Firestore project `named-howl-6km2h`; named database `ai-studio-sunrisebusinesso-5a9401b5-4acd-4f3d-8f92-be132c253b1f` | Giữ dự án/schema đích; migration v2 và quyền runtime phải được xác minh theo runbook. |
| Bản gốc chứng từ và đính kèm | Bucket **private** của Supabase Storage, provider `supabase` | Adapter/cấu hình thuộc candidate; chưa cấu hình hoặc xác minh kho thật, chưa chuyển tệp thật. |
| Gemini và SMTP | API server đọc secrets từ môi trường host | Chưa coi cấu hình mẫu hoặc unit test là bằng chứng provider đã hoạt động. |
| Tên miền công ty | `sunrisevnlog.com`; URL con `os.sunrisevnlog.com` mới là đề xuất | Chưa đổi DNS; trước mắt dùng URL publish được host cấp. |

Người dùng đã chọn project Supabase `sunrise-logistics-bi` (`vpiwyjcbgaalpayjfcdh`) cho bucket riêng tư `srvn-originals`; organization đang ở gói Free. Sau request Auth health hợp lệ, SQL đã hoạt động lại. Inventory xác nhận RLS đang bật và các policy hiện có chỉ cấp quyền cho bucket khác. Bucket SRVN chưa được tạo: automatic approval review từ chối tạo bằng SQL do rủi ro ghi trực tiếp metadata hệ thống. Tiếp tục bằng Storage API chính thức, không thử lại SQL hoặc triển khai gián tiếp để vượt quyết định này.

Supabase chỉ giữ byte tệp. Firebase tiếp tục quản lý người dùng, RBAC/team, bản ghi nghiệp vụ, chỉ mục tệp và audit. Nhân viên dùng tài khoản Firebase hiện tại; không cần thêm tài khoản Supabase. Express kiểm tra quyền trước khi đọc/ghi bucket; trình duyệt không nhận server secret.

Đợt thay đổi này chưa publish/redeploy ứng dụng, tạo tài nguyên trả phí, đổi gói hoặc sửa dữ liệu production. Không nhấn Publish khi AI Studio còn nguồn `main` cũ. Đối chiếu commit thực sự được nhập vào workspace với commit đã kiểm tra rồi mới phát hành.

## 2. Giới hạn miễn phí cần tính đúng

Theo [thông báo AI Studio ngày 15/12/2026](https://developers.googleblog.com/publish-more-apps-google-ai-studio/), tài khoản đủ điều kiện có thể publish tối đa 10 ứng dụng không cần billing account. [Starter Tier](https://docs.cloud.google.com/docs/starter-tier) có điều kiện tài khoản, quota và IAM do Google quản lý; không bảo đảm mọi tài khoản công ty đều dùng được. Custom domain cần nâng cấp theo tài liệu hiện hành; không tự nâng cấp chỉ để gắn `sunrisevnlog.com`.

[Supabase Free](https://supabase.com/pricing) hiện bao gồm 1 GB lưu tệp, 5 GB egress và 5 GB cached egress. Đường tải private qua backend cần tính ngân sách 5 GB egress; không cộng cached egress thành hạn mức chắc chắn dùng được cho đường tải này. Ứng dụng giữ giới hạn tệp 10 MiB, dù provider có thể cho phép lớn hơn.

Upload được đọc lại toàn bộ để kiểm chứng, nên mỗi lượt upload thành công cũng tiêu egress bằng kích thước tệp, ngoài những lần người dùng tải sau đó. GET metadata bucket thành công không chứng minh còn quota: provider có thể cho đọc metadata nhưng trả 402 cho upload/download. Khi ứng dụng báo kho không sẵn sàng, kiểm tra quota, trạng thái pause và quyền provider trước khi thử lại; không bật bucket public để xử lý lỗi.

Supabase có thể [pause project Free khi ít hoạt động trong 7 ngày](https://supabase.com/docs/guides/platform/free-project-pausing). Hoạt động trên Firestore không chứng minh Supabase project đủ hoạt động. Theo dõi cảnh báo của provider, dung lượng và egress; khi project bị pause hoặc vượt quota, không coi kho tệp đã sẵn sàng. Không tạo lưu lượng giả, không tự xóa chứng từ hoặc đổi sang bucket public để xử lý quota.

Đây là phương án phù hợp để đánh giá trong giới hạn Free, chưa phải cam kết miễn phí vô hạn hoặc hoạt động không gián đoạn cho 15 nhân sự. Gemini, SMTP, Firebase hiện hữu và backup có điều kiện riêng; cần đối chiếu tài khoản và mức sử dụng thực. Mọi quyết định trả phí phải được chủ dự án lựa chọn riêng.

## 3. Cấu hình qua giao diện host

Chỉ nhập giá trị thật trong mục môi trường/secrets của nền tảng triển khai. Không đưa secret vào chat, GitHub, file frontend, ZIP hay biến `VITE_*`. Không nhập password tài khoản hoặc service-account JSON vào mã nguồn.

| Biến server | Yêu cầu |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_URL` | Origin HTTPS đang dùng thực tế, không path/query; dùng URL AI Studio sau khi xác nhận URL phát hành cuối. |
| `SRVN_LISTEN_HOST` | `0.0.0.0`; `PORT` do host cung cấp. |
| `FIREBASE_PROJECT_ID` | `named-howl-6km2h`, phải khớp `firebase-applet-config.json`. |
| `FIRESTORE_DATABASE_ID` | `ai-studio-sunrisebusinesso-5a9401b5-4acd-4f3d-8f92-be132c253b1f`, không tự chuyển sang `(default)`. |
| `SRVN_FILES_PROVIDER` | `supabase` |
| `SUPABASE_URL` | HTTPS origin dạng `https://<project-ref>.supabase.co`; project-ref gồm 20 chữ thường/chữ số. Không path/query, custom host hoặc credential trong URL. |
| `SUPABASE_SECRET_KEY` | Server secret `sb_secret_...` của đúng project; không dùng publishable/anon key. |
| `SRVN_FILES_BUCKET` | Bucket đã tồn tại và **private**; tên dài 3–63 ký tự chữ thường/chữ số/gạch nối. |
| `SESSION_SECRET` | Giá trị riêng cho production, ít nhất 32 ký tự, giữ trong secrets. |
| `GEMINI_API_KEY`, các biến model | Giữ server-side và model hiện hữu; xác minh quyền sử dụng thực. |
| `SMTP_*` | SMTP sender được phép, xác thực và TLS theo `.env.example`. |
| `ENABLE_QA_LOGIN` | `false`; không đặt `QA_DEMO_PASSWORD`. |

Provider Supabase không cần `SRVN_FILES_DIR`. Provider mặc định `disk` chỉ để tương thích bản cài cũ; trên Cloud Run/Render/Heroku được nhận diện qua `K_SERVICE`/`RENDER`/`DYNO`, production sẽ từ chối disk, kể cả khi thư mục tạm tồn tại. Không đặt bất kỳ `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `STORAGE_EMULATOR_HOST` hoặc `FIREBASE_STORAGE_EMULATOR_HOST` ở production.

Supabase server secret có quyền cao trên project và bỏ qua RLS. Dùng một secret riêng cho backend SRVN, quản lý trong AI Studio Secrets; không chia sẻ lại key BI cũ cho trình duyệt hoặc đưa key vào chat. Việc tạo/chuyển khóa cần được thực hiện qua kênh cấp quyền an toàn; công cụ Supabase hiện chỉ trả publishable keys, không trả server secret.

Firebase Admin dùng Application Default Credentials. Xác minh runtime thực có quyền Firebase Auth/Firestore cần thiết và được phép đọc đúng named database. Không giả định Starter Tier cho phép tạo service account hoặc chỉnh IAM; nếu quyền hiện tại chưa đủ thì đó là blocker cần giải quyết bằng tính năng tài khoản được hỗ trợ. HTTP `/api/health` thành công không chứng minh ADC đã đúng.

Đăng ký hostname cuối trong Firebase Authentication Authorized domains trước kiểm tra Google Sign-In. Thay origin phải cập nhật `APP_URL`, Authorized domains và kiểm tra lại link mời/PWA; chưa cần đổi tên miền công ty để chạy thử URL của host.

## 4. Tạo bucket qua Storage API

Bucket đã được ủy quyền: `srvn-originals` trong project BI `vpiwyjcbgaalpayjfcdh`. Không thực hiện bằng SQL. Công cụ quản trị nằm trong source/ZIP, không tự chạy khi import/start và chưa được COPY vào image runtime. Chạy trong môi trường phát triển cloud đã đặt server secrets ở trên:

```bash
node scripts/provision-cloud-storage.mjs --check --project vpiwyjcbgaalpayjfcdh
node scripts/provision-cloud-storage.mjs --apply --project vpiwyjcbgaalpayjfcdh
```

Lệnh thứ nhất chỉ đọc. Lệnh thứ hai chỉ gửi `POST /storage/v1/bucket` khi provider xác nhận bucket chưa tồn tại, đặt `public:false`, giới hạn10485760bytes và MIME `application/octet-stream`. Bucket đã có không được sửa; sai cấu hình, sai project, 403 hoặc lỗi provider sẽ dừng. Sau tạo hoặc conflict phải đọc lại cấu hình. Nếu POST mất phản hồi, chạy lại lệnh chỉ đọc trước khi quyết định bước tiếp; không retry mù hoặc xóa/tạo lại.

Exit0/`READY` chỉ xác nhận metadata bucket, chưa xác minh upload/download/quota. Exit2/`MISSING` là chưa có bucket trong chế độ chỉ đọc; exit1 là lỗi. Khóa server chỉ đọc từ environment; không đặt khóa trong tham số lệnh, file source hoặc chat.

## 5. Kiểm tra và đưa đúng candidate online

1. Chốt commit candidate và ghi nguồn đang được AI Studio sử dụng. Không merge đè hoặc publish lại `main` cũ để bỏ qua nhánh chưa kiểm chứng.
2. Chạy đủ 15 shell gates của `.github/workflows/quality.yml`: dependency install, TypeScript, unit, rules lint, emulator, Chromium setup, bốn browser suites, source packaging, frontend build, production smoke, runtime smoke và container build. Xem lệnh đầy đủ tại [PRODUCTION_PREPARATION.md](PRODUCTION_PREPARATION.md). Giữ Node24/Java25 và project emulator `demo-srvn-rbac`; không dùng production secrets trong các bài kiểm tra.
3. GitHub Actions đang bị hạn mức tài khoản là blocker CI độc lập với hosting. Chuyển host không làm run cũ thành PASS. Repo chưa có Cloud Build pipeline được chứng nhận; Docker build hoặc nút Publish không chạy thay đủ gates. Nếu đổi nơi chạy CI, phải giữ đủ gates, source provenance và kết quả trên đúng commit.
4. Hoàn tất inventory, backup, kiểm tra marker và trình tự schema v2 trong [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md). Không đổi rules độc lập để làm ứng dụng đăng nhập được.
5. Xác minh bucket private, project/key/bucket khớp nhau và còn quota bằng runtime được cấp quyền. Kiểm tra thực sự với tệp pilot được phép: tải lên, tải lại sau restart/redeploy, đối chiếu size/checksum, kiểm tra người ngoài phạm vi bị từ chối. Tệp dùng để kiểm tra phải được quản lý như dữ liệu thật; unit tests chỉ dùng fixture cô lập.
6. Cấu hình server secrets qua UI, đối chiếu nguồn candidate trên AI Studio, xác nhận Node24 và production startup. Kiểm tra đăng nhập, lỗi quyền, `/api/health`, probe dữ liệu chỉ đọc và các luồng nghiệp vụ đã được phép trước mở rộng sử dụng.
7. Ghi commit/revision, URL thực tế, kết quả kiểm tra và phiên bản trước để rollback. Chỉ ghi **đã phát hành** sau khi quan sát ứng dụng mới hoạt động tại URL online. Không coi cập nhật repository là cập nhật deployment.

Hướng này không yêu cầu kết nối PC. Chat cloud vẫn dùng Firestore `onSnapshot`; frontend bỏ qua SSE Connect khi đăng nhập cloud. Các endpoint AI/email/CRM/files vẫn chạy trên Express và giữ xác thực Firebase hiện hữu.

## 6. Bản gốc cũ, backup và rollback

Đổi `SRVN_FILES_PROVIDER` chỉ đổi nơi server đọc/ghi byte; không tự di chuyển tệp. Nếu có chứng từ đã lưu ở disk hoặc bucket khác, cần inventory file ID, size và checksum đối chiếu với metadata Firestore, sao chép có kiểm chứng sang kho mới, rồi mới đổi cấu hình đang phục vụ người dùng. Hiện chưa thực hiện migration này.

Giữ metadata Firestore và byte tệp đồng bộ trong kế hoạch backup/restore. Một bản export Firestore không chứa bản gốc nằm trong Supabase Storage. Không coi việc đổi key/bucket, tải source ZIP hoặc app tự restart là backup. Chưa có tác vụ backup cloud tự động được triển khai trong đợt này.

Khi kho lỗi/quota/pause, giữ trạng thái lỗi và bản nháp cần phục hồi; không báo lưu thành công khi byte chưa được xác nhận. Không chuyển tạm sang disk của container hoặc bucket public. Rollback ứng dụng phải giữ đường đọc được các tệp đã tạo và schema hiện hữu; không quay về image chỉ hỗ trợ disk sau khi hệ thống đã ghi tệp vào Supabase. Tham khảo [PRIVATE_FILES_STORAGE.md](PRIVATE_FILES_STORAGE.md) về chỉ mục, byte bất biến và kiểm tra toàn vẹn.

## 7. Bằng chứng cần bổ sung trước bản chính thức

- CI đầy đủ trên commit phát hành, gồm container build; các kết quả mới được ghi riêng sau khi thật sự chạy.
- Quyền ADC/Firebase, rules/indexes/readiness và đối soát dữ liệu thực.
- Bucket private, quyền provider, thử upload/download và tồn tại qua redeploy.
- Secrets trong host, giới hạn miễn phí còn đủ và theo dõi cảnh báo của nhà cung cấp.
- URL/revision candidate đang online, đăng nhập Google, luồng mời và PWA đúng origin.

Mục tiêu tạo bucket riêng tư trong project BI đã được người dùng ủy quyền. Dùng Storage API qua script provisioning đã chuẩn bị; không cần xin lại quyền cho cùng mục tiêu. Không bật gói trả phí hoặc đổi project. Tài liệu này mô tả đích triển khai và các điều kiện còn phải kiểm chứng; không phải biên bản nghiệm thu production.
