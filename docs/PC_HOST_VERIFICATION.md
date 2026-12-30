# Kiểm tra đợt chuẩn bị host Windows — 29/12/2026

Đợt host ban đầu tiếp nối remote candidate **`08709771c1e82294fd4a6fb322292b7e2a400ec0`**, repository `chisvanw-ui/SRVN`. Phần tích hợp kho tệp bên dưới tiếp nối baseline **`b91834d44ed40c31ffc99193dfea47f313deaf77`** và chưa được chứng nhận bằng CI trên remote. Phiên bản ứng dụng vẫn **`0.0.0`**. Hướng hiện tại: Windows PC + named Cloudflare Tunnel + Firebase hiện hữu; hostname đề xuất `os.sunrisevnlog.com`.

**Kết luận: đã chuẩn bị source/bộ đóng gói và kiểm tra cục bộ; chưa phát hành online.** Không có kết nối PC, không thay DNS, tạo tunnel, cài Windows service/task, triển khai rules hoặc sửa dữ liệu production trong đợt này. Kết nối SentinelX được đề xuất để truy cập PC; chưa xác nhận có host được đăng ký.

## Bổ sung ngày 30/12/2026 — tài nguyên công khai và CI

Candidate dùng `server/publicAssetAllowlist.json` cho backend, Vite và đóng gói. Chỉ hai media được UI tham chiếu tĩnh đi vào build; 17 media tham khảo còn lại giữ trong repository, không phát hành trong runtime. Bộ đóng gói từ chối `dist` còn media ngoài allowlist, gồm các alias thư mục trên Windows. Máy chủ cũng chặn URL `/public` và `/@fs` của Vite cùng namespace; source downloads vẫn yêu cầu Admin.

Trước rollout cần kiểm kê URL trong custom quote templates/record cũ trên Firestore: chưa đọc dữ liệu thật để loại trừ việc chúng tham chiếu một trong 17 media này. Không tự bật lại toàn namespace hoặc chuyển file nghiệp vụ thành public; nếu có tham chiếu, phải đối soát quyền và nguồn file trước chuyển tiếp. Giữ nguyên source để việc đối soát không làm mất tài liệu.

Hạn mức Actions miễn phí đã hết và ngân sách trả phí chặn usage được xác minh trực tiếp. `npm run quality:local` cung cấp đường kiểm chứng Linux riêng; chưa chạy toàn bộ pipeline trong phiên hiện tại do thiếu Java 25, Chromium hoạt động và Docker. Không xem runner này là nghiệm thu PC Windows. Kết quả cụ thể của gói cuối ở `HANDOFF_STATUS_20261230.json`/`SHA256SUMS_20261230.txt` đi kèm bản bàn giao.

## Điểm kiểm chứng hiện hành — rà soát độ tin cậy

[RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md) ghi finding, cách tái hiện, bản sửa và gate của source hiện tại. Đợt này bổ sung deadline download 90 giây, retry flush trước ACK, Admin/profile transaction, Manager giữ owner của Sale bị khóa, guard local CRUD/phòng ban, gán Manager và lưu cấu hình theo ACK/snapshot, cùng IPC shutdown có hạn. Không thay baseline/version hoặc tự triển khai online.

Supervisor gửi IPC đến child; HTTP drain tối đa 20 giây và parent force-stop sau thêm 5 giây. SSE được cleanup trong drain. Đây là best effort cho kết nối HTTP hiện hữu; `Stop-ScheduledTask`, reboot, background work và NTFS chưa được chứng nhận. **Gate tổng mới lấy ở report Reliability; các bảng bên dưới là lịch sử.**

## Lịch sử tích hợp lưu tệp trước đợt rà soát

**Phần triển khai persistence đã hoàn thành trong candidate.** Original bytes, API có auth, client/ba màn hình, server-only metadata, legacy recovery, attachment bất biến sau publish và cấu hình kho PC đã được nối. Điều kiện còn thiếu thuộc nghiệm thu PC/dữ liệu thật/CI và đóng gói đúng source cuối; không còn mô tả tính năng này là mới lưu metadata hoặc đang chờ nối API.

| Gate đã ghi nhận | Kết quả và giới hạn |
| --- | --- |
| TypeScript / rules lint | **PASS**, gồm TypeScript sau guard soft-delete. |
| Unit | **557 PASS, 65 SKIP**, 46 file PASS/4 SKIP ở mốc lưu tệp. 65 ca skip được chạy ở emulator riêng; không tính skip là PASS trong lượt unit. |
| Full rules/emulator | **65/65 PASS, 4 suites, 17.04 giây**, sau khi chốt strict receipts và browser không sửa attachment đã publish; project demo loopback. |
| Browser | Bộ lớn **PASS**; actual OsProvider store **4/4 PASS**; private-files UI **9/9 PASS**, 18 HTTP fixtures, 0 external/unhandled, **realOsProvider:false** ở bộ private-files. |
| Packaging | **8/8 Python tests PASS**, bảo vệ kho originals và runtime backend. |
| Build / production smoke | Build cuối **PASS**: **3330.82 kB / 947.52 kB gzip**, `index-BWOo0v6i.js`, 21 PWA entries/6246.55 KiB. Production smoke trên dist cuối **32/32 HTTP/PWA checks PASS**, exit 0. |
| Runtime isolation | **36 HTTP + 3 preflight + 5 guard PASS** trên dist cuối; 846 locked packages, 941 loaded module files, 916 dependency files, 0 dev-only/escape/outbound. |

Runtime evidence của mốc lưu tệp: `2026-12-29T15:46:14.059Z`, **16.276 giây**, report `test-results/runtime-smoke.json`. Đây là Linux isolated production dependencies, không phải Docker/Windows/NTFS hoặc live Firebase. Gate sau rà soát ở [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md); phạm vi lưu tệp và nguồn triển khai ở [PRIVATE_FILES_VERIFICATION.md](PRIVATE_FILES_VERIFICATION.md).

Các bảng host-only và lịch sử tiếp theo được giữ để đối chiếu; không cộng chúng vào tổng candidate mới. Hash/manifest/commit công bố phải lấy từ `HANDOFF_STATUS.json`/`SHA256SUMS.txt` đi kèm gói cuối, không suy ra từ build.

## Thay đổi

- `SRVN_LISTEN_HOST=127.0.0.1` cho PC; default `0.0.0.0` giữ tương thích container. Production preflight vẫn chạy cả khi gọi trực tiếp `node server.ts`.
- Supervisor đọc runtime.env riêng, từ chối development/listener công khai và đường dẫn secret/log trong source; chạy Node, theo dõi health loopback, giới hạn/luân chuyển log và trả lỗi cho Task Scheduler phục hồi. Stop/recycle hợp tác dùng IPC và HTTP drain có hạn; không coi `child.kill('SIGTERM')` là graceful shutdown native Windows.
- PowerShell Prepare tạo cấu hình/ACL và session secret một lần; Register đăng ký LOCAL SERVICE, AtStartup, không giới hạn 72 giờ, không chồng tiến trình. Tunnel được đăng ký Stopped + Manual, không tự công bố từ bước chuẩn bị.
- `/downloads/*` yêu cầu Firebase Bearer và ACTIVE Admin với marker hợp lệ ở production. Quyền được kiểm tra lại cho GET/HEAD/Range/conditional requests; không nhận token trên URL. Public files được tra trong manifest tại startup, tránh alias đường dẫn NTFS đi vòng qua middleware.
- UI dùng authenticated fetch, timeout 60 giây, hủy khi đóng/đổi phiên, không báo thành công trước khi nhận đủ Blob. Bộ cài ưu tiên HTTPS origin hiện tại; giữ Shared/Custom, VI/EN, PWA và `copy-unbundled-src-assets`.
- ZIP source bỏ token/private files. `scripts/package-pc.py` đóng gói dist và runtime cùng lockfile, scripts Windows, tài liệu và manifest hash; không đưa node_modules hay secrets vào gói.
- Production preflight bắt buộc `SRVN_FILES_DIR` là thư mục tuyệt đối đã tồn tại và ngoài cây ứng dụng. Supervisor chỉ nhận `ConfigDirectory\files`, không nhận inherited-only setting hoặc credential trong kho có quyền ghi; thay release vẫn dùng cùng kho.
- Prepare/Register schema 2 xác nhận ổ NTFS, tạo/restrict ACL kho riêng cho LOCAL SERVICE Modify, giữ runtime.env/ADC/token chỉ đọc. Bộ đóng gói chặn kho giao với source, filename blob/part của backend và bản sao installation.json riêng tư; runtime giữ toàn bộ backend qua input `server` đệ quy.

## Lịch sử kiểm tra tích hợp host và kho tệp

Các kết quả này chỉ thuộc phần host/config/packaging, không thay kết quả gate tích hợp API, client, Firestore rules/emulator hoặc browser của candidate mới:

| Kiểm tra đã chạy | Kết quả / phạm vi |
| --- | --- |
| `npm run lint` | **PASS**, TypeScript toàn repo tại thời điểm chạy. |
| `npx vitest run src/domain/__tests__/productionEnvironment.test.ts src/domain/__tests__/pcSupervisor.test.ts src/domain/__tests__/productionDataProbe.test.ts` | **50/50 PASS**, 3 file. Gồm thiếu/relative/missing/file path, source/webroot/ancestor/symlink, cùng kho qua hai release, secrets ngoài vùng ghi, loopback và process recovery fixture. |
| `python3 -m unittest discover -s tests -p 'test_private_files_packaging.py' -v` | **8/8 PASS**. Kho ngoài source không bị đưa vào ZIP; giữ component hợp lệ trong thư mục tên files; từ chối overlap/alias, blob/partial và installation metadata riêng tư. Gói runtime thu nhận module backend mới đệ quy và ghi rõ kho dữ liệu nằm ngoài gói. |
| `git diff --check` | **PASS**. |

Production/runtime smoke và production-data probe đã được thêm fixture `SRVN_FILES_DIR` ở thư mục tạm ngoài app. Không dùng dữ liệu/credential thật; các thay đổi fixture không làm giảm guard mạng/file của runtime test. Build, production smoke và runtime của mốc lưu tệp đã chốt ở bảng lịch sử phía trên; gate source hiện tại lấy ở [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md). Archive/patch/hash cần đối chiếu với đúng source và SHA công bố. Bảng lịch sử dưới đây không được cộng vào lượt kiểm tra này.

Chỉ rà soát tĩnh PowerShell: **chưa chạy PowerShell 5.1/7, Get-Volume, effective ACL, NTFS hard link, Task Scheduler hoặc SCM trên Windows**. Schema 1 không tự nâng cấp; quy trình offline giữ nguyên runtime secrets/files và cập nhật metadata/task được ghi trong [README Windows](../deploy/pc/windows/README.md). Backup/restore Firestore cùng originals tại một mốc ngừng ghi và thử reboot/tải lại checksum vẫn chưa được thực hiện trên PC.

## Kết quả lịch sử của đợt host trước khi thêm kho tệp

Bảng này giữ bằng chứng đợt trước để đối chiếu. Nó **không chứng nhận candidate lưu tệp mới**.

| Kiểm tra | Kết quả / phạm vi |
| --- | --- |
| `npm run lint` | **PASS**. |
| `npm test` | **480 PASS, 46 SKIP**; 42 file đạt, 3 file emulator được skip có chủ đích. |
| Source downloads/origin/UI/API regressions | **107/107 PASS**, là tập con của bộ unit ở trên. Auth dùng dependency fixture cô lập; không xác minh membership Firebase thật. |
| Supervisor | **9/9 PASS**, là tập con của unit. Chặn cấu hình unsafe/symlink, giữ private paths, log có giới hạn, child exit, intentional stop và health failure; chạy trên Linux với child process thật. |
| Validator Node nhúng trong PowerShell | **7/7 ca đạt kết quả mong đợi**: valid, public bind, dev, lệch project, NODE_OPTIONS, TLS override, SMTP thiếu. Chạy riêng phần Node, **không phải chạy PowerShell/SCM**. |
| `npx eslint firestore.rules` | **PASS**; rules/schema không đổi trong đợt host này. |
| `npm run build` | **PASS**. Entry bundle 3.300,97 kB / gzip 938,07 kB; PWA precache 21 entries, giữ asset copy. Còn cảnh báo bundle lớn và `__dirname` cho config loader Vite tương lai. |
| `npm run test:production` | **32/32 PASS**, gồm source downloads anonymous bị chặn, API gates, HTML/PWA và asset thật. |
| `npm run test:runtime` | **36 HTTP/PWA + 3 preflight + 5 guard checks PASS**; kiểm tra listener thật mặc định `0.0.0.0` và PC `127.0.0.1`. |
| Runtime dependencies | Cài mới **846 packages** theo lockfile; nạp **938 module files**, gồm **916 dependency files**. **0 dev-only packages, 0 module escape, 0 application outbound attempts**. |
| Bộ lọc source package | **7/7 PASS**, chặn cloudflared.token/runtime.env/ADC, giữ template. Python scripts compile được. |
| `git diff --check` | **PASS**. |

Runtime isolation hoàn tất lúc **22:03:15 ngày 29/12/2026, UTC+07:00** (`2026-12-29T15:03:15.412Z`), thời gian 16,7 giây. Report ở `test-results/runtime-smoke.json`, log riêng có prefix `pc-`; không đóng gói test-results vào bản phát hành. Runtime test dùng project demo trong bản sao cô lập và chặn kết nối provider. Đây **không phải** test Docker image, NTFS/SCM hoặc Windows đang chạy thật.

Trong đợt trước, source ZIP, runtime ZIP và patch được tạo sau khi chốt tài liệu. Hash, manifest, kiểm tra archive/patch và commit công bố trên nhánh được bàn giao riêng trong `HANDOFF_STATUS.json`/`SHA256SUMS.txt`; không suy ra độ mới của ZIP từ việc build đơn thuần. Candidate lưu tệp mới cần đóng gói và đối chiếu hash lại sau khi các gate tích hợp đạt.

## Những kiểm tra chưa chạy trong đợt này

- **PowerShell 5.1/7 trên Windows, NTFS/hard links, effective ACL và binary permissions của LOCAL SERVICE.** LOCAL SERVICE là tài khoản hệ thống dùng chung; các test Linux không chứng nhận cách ly giữa Windows services. Cần chứng minh dịch vụ ghi kho tệp được nhưng không sửa runtime.env/ADC/token.
- **Custom SCM service `SunriseCloudflared`**, nguồn event log `Cloudflared`, Task Scheduler recovery, reboot không đăng nhập, việc đóng tiến trình con/cổng khi Stop-ScheduledTask.
- Docker image build/run, Windows/ARM runtime, ký mã, tải 15 nhân viên đồng thời, đo mạng/CPU/RAM của PC.
- DNS/Cloudflare/HTTPS, Firebase Authorized domains, Google Sign-In và mọi provider/credential production.
- Toàn bộ inventory/backup/migration/registry, quyền ghi IAM và rollout rules/indexes Enterprise. Read-only probe vẫn chưa chạy thành công trên dữ liệu thật.
- Bộ emulator và browser có kết quả tích hợp riêng ở [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md); chúng không thuộc tập 50 test host/config lịch sử. Bằng chứng cũ ở [PRIVATE_FILES_VERIFICATION.md](PRIVATE_FILES_VERIFICATION.md) và [QA_CANDIDATE.md](QA_CANDIDATE.md) được giữ để đối chiếu, không cộng thành test mới.
- Backup/restore đồng bộ Firestore + byte riêng trên PC, thiếu byte, dung lượng thấp và đối chiếu checksum sau reboot Windows. Tệp cũ thiếu original phải kiểm kê/tải lại; không thể phục hồi chỉ từ metadata.

## Những điểm còn chặn việc gọi đây là bản chính thức hoàn chỉnh

1. **Dữ liệu và provider thật:** chưa có quyền/kết nối để xác minh trên PC và Firebase. Không được lấy `/api/health` làm bằng chứng data readiness hoặc tự bật marker.
2. **CI — cập nhật 30/12/2026:** đã đọc annotation của [run 52561613944](https://github.com/chisvanw-ui/SRVN/actions/runs/52561613944) tại `69b15837df5ff14bbcbadfc6e6071d54d0d5c9ea`: job chưa được cấp runner (`runner_id=0`, steps rỗng). Đọc Billing của owner cùng ngày xác nhận hạn mức Actions Compute miễn phí đã dùng hết 100% và ngân sách Actions trả phí đang `Usage blocked`; giữ nguyên cấu hình không phát sinh phí. Sau kỳ reset vẫn phải kiểm tra lại khả năng nhận job. Bằng chứng và cách kiểm chứng độc lập bằng `npm run quality:local` trong [CI_RECOVERY.md](CI_RECOVERY.md); không bỏ gate hoặc gọi local tests là GitHub CI đạt. Máy self-hosted không bảo đảm gỡ được hạn chế cấp tài khoản.
3. **Tệp nghiệp vụ:** phần code/API/client/rules đã triển khai và có gate cục bộ tại [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md). Blocker còn lại là nghiệm thu kho NTFS/effective ACL trên PC thật, dữ liệu legacy cần đối soát và backup/restore Firestore + originals; không phải thiếu persistence trong mã nguồn. Tệp chỉ có metadata cần bản gốc còn tồn tại để tải lại. Gate cuối và archive phải khớp SHA công bố.
4. **Vận hành:** API Connect cũ giữ state RAM. Shutdown mới drain HTTP còn kết nối trong hạn, không bảo đảm background work sau client disconnect hoặc Task Scheduler hard-stop. Giữ chat cloud chính, đối soát SMTP delivery không chắc chắn và kiểm tra phục hồi thực tế.

Ủy quyền phát hành đã có. Các blocker trên là thiếu kết nối và bằng chứng kỹ thuật; không phải yêu cầu chủ dự án phê duyệt lại việc phát hành. Hướng triển khai và lệnh đầy đủ ở [PC_SELF_HOST.md](PC_SELF_HOST.md).
