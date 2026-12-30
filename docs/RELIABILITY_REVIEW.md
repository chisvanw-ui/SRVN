# Rà soát độ tin cậy và bằng chứng sửa lỗi — cập nhật 30/12/2026

## Đợt 30/12: tài nguyên công khai và kiểm chứng không phụ thuộc hosted CI

Tiếp nối remote `69b15837df5ff14bbcbadfc6e6071d54d0d5c9ea`, version `0.0.0`. Đã đối chiếu toàn bộ 315 blob của baseline, gồm media/binary; source không được phục hồi từ fixture. SHA candidate mới và checksum artifact cuối lấy trong `HANDOFF_STATUS_20261230.json`/`SHA256SUMS_20261230.txt` đi kèm gói.

**Lỗi mới đã tái hiện và sửa:** Vite mặc định sao chép toàn bộ `public`, backend đưa media đó vào manifest public và runtime packager giữ tất cả `dist`. Hai file PDF/PNG tổng hợp đã tải được không cần Authorization. Có 19 media nhập tham khảo trong source, nhưng chỉ hai file được UI tham chiếu tĩnh. Không mở nội dung 17 file còn lại và không kết luận chúng đã bị lộ trên Internet.

Một allowlist JSON dùng chung hiện kiểm soát build/PWA, backend và Python packagers. Hai URL logo/nền mẫu báo giá được giữ; file khác bị loại khỏi output và không phục vụ dù còn nằm trong `dist` cũ. Backend chặn cả `/public/...`, `/@fs/...` của Vite thật và alias đường dẫn Windows; packager từ chối output còn media ngoài allowlist. 19 file nguồn giữ nguyên trong Git. Cần inventory Firestore trước rollout để đối soát custom template/record lịch sử có tham chiếu tới những URL bị chặn; chưa tự đổi dữ liệu thật.

**Phản biện và kiểm chứng lại:** review độc lập bắt được URL Vite và alias thư mục `aistudio.` còn lọt. Regression đã chuyển sang Vite thật, bổ sung đường encoded/raw/Range/HEAD và đồng bộ phân loại namespace giữa TypeScript/Python. Kiểm tra lại: hai UI asset trả 200; các đường bị chặn trả 404; runtime packager từ chối alias và không tạo ZIP.

| Gate chạy lại ngày 30/12 | Kết quả / giới hạn |
| --- | --- |
| `npm run lint` / `npm run lint:rules` | PASS; rules/schema không đổi trong đợt này. |
| `npm test` | **602 PASS / 71 SKIP**, 49 file PASS / 4 file emulator SKIP. Không tính skip là đạt. |
| Frontend file/policy suite | **67/67 PASS**, là tập con của 602; HTTP thật và Vite thật với dữ liệu tổng hợp. |
| `npm run test:quality-local` | **15/15 PASS**, bộ Node test riêng cho runner, không cộng vào Vitest hoặc gọi là GitHub CI. |
| Python packaging | **11/11 PASS**, gồm media ngoài allowlist, alias, private originals và secrets. |
| Build / HTTP runtime / ZIP cuối | Ghi riêng theo artifact cụ thể trong `HANDOFF_STATUS_20261230.json` và gói bằng chứng đi kèm. Không lấy số liệu build lịch sử bên dưới làm kết quả mới. |

`npm run quality:local` kiểm đúng 15 shell gate và SHA-256 toàn workflow, tạo checkout/HOME riêng và một checkout thứ hai cho Docker. Có report/log/exit code, từ chối source dirty/cấu hình production; thiếu công cụ hoặc skip không thành PASS. Bộ runner được test cả timeout, repeated signal, cleanup và detached descendant giữ pipe. Đây là quản lý process group cho source đã review, không phải OS sandbox. Pipeline đầy đủ chưa chạy trong phiên này vì thiếu Java 25/Chromium hoạt động/Docker; các gate đã chạy riêng được liệt kê rõ ở trên và artifact status.

**CI:** đã đọc Billing trong phiên owner: included compute đã dùng hết 100%, ngân sách Actions chặn usage trả phí. Giữ nguyên ngân sách/workflow; không đổi mã để che lỗi cấp runner. Xem [CI_RECOVERY.md](CI_RECOVERY.md). PC Windows, provider, DNS/tunnel, migration/backup và online acceptance vẫn chưa được thực thi.

## Hồ sơ lịch sử của đợt 29/12/2026

Các kết quả bên dưới thuộc mã ứng dụng ở `767ddc73` (được giữ trong `69b15837`, vốn chỉ chốt đóng gói/tài liệu). Chúng không phải lượt emulator/browser mới ngày 30/12 và không được cộng vào các tổng mới ở trên.

**Source đã được sửa theo các lỗi có thể tái hiện; các gate cục bộ cuối đã đạt. Chưa triển khai online hoặc nghiệm thu Windows thật.** Repository `chisvanw-ui/SRVN`, version `0.0.0`, baseline remote `b91834d44ed40c31ffc99193dfea47f313deaf77`. Baseline không phải SHA của bản sửa mới; SHA phát hành và checksum phải lấy từ `HANDOFF_STATUS.json`/`SHA256SUMS.txt` đi kèm artifact, không suy ra từ gate cục bộ.

## Finding → tái hiện → sửa → bằng chứng

| Finding | Cách tái hiện trong môi trường cô lập | Sửa trong candidate | Bằng chứng và giới hạn |
| --- | --- | --- | --- |
| Sáu download chậm có thể giữ hết slot vô thời hạn | Mở sáu TCP download rồi ngừng đọc; request thứ bảy bị chặn. Trước sửa, **0/6** kết nối được đóng theo deadline trong regression. | Deadline download **90 giây** đóng response bị treo; slot chỉ được trả khi cả backend work và response đã kết thúc. | Routes **8/8 PASS** sau sửa; regression dùng deadline ngắn được truyền vào fixture. Không chứng minh tốc độ mạng PC hoặc tải đồng thời của 15 nhân viên. |
| Retry upload có thể ACK trước khi bản đã publish được flush | Tạm dừng publisher sau khi object xuất hiện; retry cùng nội dung hoặc làm flush của retry thất bại. | Retry xác minh bytes và flush object đã publish trước ACK; lỗi flush vẫn là lỗi, không có receipt thành công giả. | Store **16/16 PASS**; **2 regression RED→GREEN**. Process/file tests chạy Linux; Windows/NTFS và mất điện chưa được kiểm chứng. |
| Chỉnh Admin lưu profile rồi lỗi marker | Chỉnh title/name của Admin đã có marker: profile được ghi trước, marker bị Rules từ chối vì đổi `createdAt`. | Một transaction cho profile/marker; marker hiện hữu giữ `createdAt` và `grantedBy`; nâng/hạ quyền và retry không ghi dở dang. | SDK thật + Rules emulator: cập nhật, retry/nâng/hạ quyền và thao tác bị từ chối đều đã qua. Không thay quyền nghiệp vụ hoặc schema. |
| Khóa Sale làm Manager mất owner trong read-plan | Sale trực thuộc chuyển `ACTIVE → SUSPENDED`; Rules vẫn cho Manager đọc CRM/báo giá/lô hàng nhưng directory ACTIVE-only loại owner. | Một query OR giữ ACTIVE và đúng `sales_executive/SUSPENDED` có `managerId` của Manager. Rules và index tương ứng được cập nhật. | SDK + Rules xác nhận không rơi owner khi khóa, loại owner khi chuyển team; PENDING, inactive team khác và private info vẫn bị chặn. Cần triển khai index/rules cùng client. |
| CRUD tài khoản/phòng ban chỉ local nhưng báo thành công trong cloud | Gọi thêm/sửa/xóa nhân sự hoặc sửa phòng ban; state trình duyệt đổi nhưng không có hồ sơ/cấu hình chung tương ứng. | Guard trong OsContext và giao diện chỉ đọc cho luồng local ở cloud. Nhân sự dùng Cloud RBAC/lời mời/khóa tài khoản thật. Phòng ban cloud chỉ đọc vì chưa có shared catalog và inventory production được xác minh. | Regression dùng OsProvider thật; Firebase và HTTP là controlled fixtures. Không được mô tả guard này là đã triển khai cloud department CRUD. |
| Gán Manager báo thành công/audit trước ACK | Giữ pending hoặc từ chối lệnh gán; kiểm tra directory, audit, thông báo và lệnh trùng. Đổi phiên trước khi trả ACK. | Pending theo target, chỉ success/audit sau ACK; directory snapshot là nguồn cập nhật. Bỏ ACK muộn từ phiên cũ. | Provider harness **18/18 PASS** gồm pending, reject, ACK, lệnh trùng và thay phiên cùng UID. Không phải Google Sign-In hay Firestore production. |
| Lưu cấu hình công ty trong setState, tỷ giá sai bị thay mẫu, máy khác giữ cấu hình cũ | Giữ pending/từ chối save; nhập 0/NaN/vượt trần; chỉ đổi EUR; phát snapshot mới hoặc đổi phiên khi request đang chạy. | Save ngoài setState; chỉ xác nhận sau ACK. Patch từng field + merge; strict validation theo Rules; subscription chỉ nhận snapshot không pending và không từ cache. Một form chỉnh cấu hình. | Company unit **11 PASS**, invitation hồi quy **17 PASS**, SDK + Rules company **1 PASS**; thêm **5 ca company trong provider harness 18/18 PASS**. Không thêm collection/migration hoặc tự ghi tỷ giá khi login. |
| Native Windows SIGTERM không bảo đảm child drain | Stop/recycle supervisor trong lúc HTTP đang gửi; kiểm tra response, SSE và child còn treo. | Parent gửi IPC shutdown; child ngừng nhận mới, cleanup SSE và drain HTTP có hạn **20 giây**. Parent force-stop sau hạn drain cộng **5 giây**; lệnh lặp không gia hạn. | Lifecycle/supervisor/API gates **57/57 PASS** (5 + 15 + 37), process/HTTP fixtures Linux. Intentional stop trả 0; health recycle trả 1 sau khi response hoàn tất. Best effort cho HTTP còn kết nối, không cam kết background work hoặc Task Scheduler hard-stop/reboot an toàn. |

Nguồn triển khai và regression: [file routes](../server/privateFilesRoutes.ts), [file store](../server/privateFileStore.ts), [routes tests](../server/__tests__/privateFilesRoutes.test.ts), [store tests](../server/__tests__/privateFileStore.test.ts), [cloudStore](../src/lib/cloudStore.ts), [Rules/SDK tests](../tests/firestore.emulator.test.ts), [company tests](../src/lib/__tests__/companySettingsCloud.test.ts), [OsContext](../src/store/OsContext.tsx), [provider browser harness](../scripts/private-files-store-browser-smoke.mjs), [HTTP lifecycle](../server/httpLifecycle.ts), [Windows supervisor](../deploy/pc/windows-supervisor.mjs).

## Gate lịch sử của source sau rà soát 29/12

Các lượt `557 PASS / 65 SKIP` và `65/65 emulator` trong hồ sơ lưu tệp là lịch sử trước đợt này; không dùng chúng để chứng nhận source hiện tại. Bảng dưới chỉ ghi kết quả đã thực thi trên source sau rà soát. Các số tập con ở bảng finding không cộng dồn thành tổng unit.

| Gate cuối | Trạng thái |
| --- | --- |
| TypeScript — `npm run lint` | **PASS**. |
| Rules lint — `npx eslint firestore.rules` | **PASS**. |
| Full unit — `npm test` | **578 PASS, 71 SKIP**; **52 file: 48 PASS / 4 SKIP**. Ca emulator bị skip trong unit được chạy riêng bên dưới, không tính skip là PASS. |
| Full Firestore emulator — `npm run test:rules` | **71/71 PASS, 4 suites, 20.67 giây**; Rules SDK, CRM, SMTP ledger và private-file transactions, project demo loopback. |
| Provider harness mở rộng | **18/18 PASS**; phạm vi thật/giả và report ghi bên dưới. |
| Browser nghiệp vụ — `npm run test:browser` | **PASS toàn bộ, exit 0**: PDF 70 charges/email, 15 invitations, CRM tax/transfer/swap/consent/cancel/retry/session, operations editor và desktop/mobile VI/EN. |
| Store browser — `npm run test:store-browser` | **4/4 PASS**, OsProvider thật trong môi trường cô lập. |
| Private-file UI — `npm run test:private-files-browser` | **9/9 PASS**, ba màn hình thật và HTTP client thật, controlled transport; bộ này **realOsProvider:false**. |
| Build — `npm run build` | **PASS**, 3098 modules, `index-BuOWFxhY.js` **3340.37 kB / 950.70 kB gzip**; **21 PWA entries / 6256.09 KiB**. |
| Production smoke — `npm run test:production` | **32/32 HTTP/PWA checks PASS** trên dist cuối. |
| Runtime isolation — `npm run test:runtime` | **36 HTTP + 3 preflight + 5 guard PASS**; cài mới **846 packages**, nạp **942 module files / 916 dependency files**; **0 outbound, 0 module escape, 0 dev-only packages**. |
| Python packaging regressions | **8/8 PASS**, bảo vệ kho originals/secrets và đầy đủ runtime backend. |
| Đối chiếu ZIP, patch và SHA phát hành | Kết quả đóng gói/công bố ghi riêng trong `HANDOFF_STATUS.json` và `SHA256SUMS.txt`. Build hoặc packaging tests không tự chứng minh archive cuối đã mới. |

Provider harness đã ghi nhận **18/18 PASS**, exit 0, `checkedAt: 2026-12-29T16:05:28.817Z` (23:05:28 giờ Việt Nam) tại `test-results/private-files-store-browser-smoke.json`: **7 file HTTP**, 0 external provider attempts, 0 unexpected API/unhandled/unexpected console; có 1 console error cố ý cho lost-response. Chạy StrictMode với OsProvider, workspace sync/projection, privateFilesApi và các màn hình thật. Firebase identity, directory/settings/Firestore query+batch và HTTP vẫn là controlled fixtures. Không suy ra kết quả của các bộ khác từ harness này.

Runtime report: `test-results/runtime-smoke.json`, `checkedAt: 2026-12-29T16:06:31.071Z` (23:06:31 giờ Việt Nam), **18.919 giây**. Đây là Linux với production dependencies cài mới và provider outbound bị chặn, không phải Docker image/Windows/live Firebase. Reports trong `test-results` là bằng chứng cục bộ và không nằm trong ZIP; tổng gate không chứng nhận độ mới của ZIP hoặc CI remote.

## Giới hạn và rollout

- **Provider harness:** OsProvider, workspace sync/projection và HTTP client có thể là mã thật, nhưng Firebase identity, Firestore/query/batch và HTTP response được fixture điều khiển. Emulator là project demo với Rules thật; cả hai không chứng minh IAM/named database Enterprise, sign-in, token revocation hoặc provider production.
- **Windows:** chưa chạy PowerShell 5.1/7, NTFS/hard links/effective ACL, LOCAL SERVICE, Task Scheduler/SCM, reboot không đăng nhập, mất điện hoặc checksum sau reboot. Lifecycle mới không thay thế nghiệm thu này.
- **Dữ liệu và backup:** chưa thực hiện inventory/migration/readiness thật hoặc restore đồng bộ Firestore + originals. Giữ legacy bytes/cache, không tự bật marker, purge hoặc tạo dữ liệu giả để vượt gate. Department cloud vẫn chỉ đọc đến khi có catalog dùng chung và rollout dữ liệu được xác minh.
- **Triển khai:** giữ Firebase hiện hữu; query directory mới cần `users(managerId, role, status)` và Rules cùng đợt client. Không tăng schema/version hoặc chạy migration cho thay đổi company/ACK. CI của SHA mới, DNS/HTTPS/tunnel, SMTP/Gemini, PC và providers còn chờ kết nối/bằng chứng. [CI_RECOVERY.md](CI_RECOVERY.md) giữ hồ sơ CI; local PASS không phải GitHub CI PASS.

Đọc cùng [PRIVATE_FILES_STORAGE.md](PRIVATE_FILES_STORAGE.md), [PRIVATE_FILES_VERIFICATION.md](PRIVATE_FILES_VERIFICATION.md), [PC_HOST_VERIFICATION.md](PC_HOST_VERIFICATION.md) và [BACKEND_READINESS.md](BACKEND_READINESS.md). Chủ dự án đã ủy quyền phát hành; các mục còn chờ là điều kiện kỹ thuật chưa được chứng minh, không phải yêu cầu phê duyệt lại mục tiêu.
