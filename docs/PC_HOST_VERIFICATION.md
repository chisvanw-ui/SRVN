# Kiểm tra đợt chuẩn bị host Windows — 29/12/2026

Tiếp nối remote candidate **`08709771c1e82294fd4a6fb322292b7e2a400ec0`**, repository `chisvanw-ui/SRVN`. Phiên bản ứng dụng vẫn **`0.0.0`**. Hướng hiện tại: Windows PC + named Cloudflare Tunnel + Firebase hiện hữu; hostname đề xuất `os.sunrisevnlog.com`.

**Kết luận: đã chuẩn bị source/bộ đóng gói và kiểm tra cục bộ; chưa phát hành online.** Không có kết nối PC, không thay DNS, tạo tunnel, cài Windows service/task, triển khai rules hoặc sửa dữ liệu production trong đợt này. Kết nối SentinelX được đề xuất để truy cập PC; chưa xác nhận có host được đăng ký.

## Thay đổi

- `SRVN_LISTEN_HOST=127.0.0.1` cho PC; default `0.0.0.0` giữ tương thích container. Production preflight vẫn chạy cả khi gọi trực tiếp `node server.ts`.
- Supervisor đọc runtime.env riêng, từ chối development/listener công khai và đường dẫn secret/log trong source; chạy Node, theo dõi health loopback, giới hạn/luân chuyển log và trả lỗi cho Task Scheduler phục hồi.
- PowerShell Prepare tạo cấu hình/ACL và session secret một lần; Register đăng ký LOCAL SERVICE, AtStartup, không giới hạn 72 giờ, không chồng tiến trình. Tunnel được đăng ký Stopped + Manual, không tự công bố từ bước chuẩn bị.
- `/downloads/*` yêu cầu Firebase Bearer và ACTIVE Admin với marker hợp lệ ở production. Quyền được kiểm tra lại cho GET/HEAD/Range/conditional requests; không nhận token trên URL. Public files được tra trong manifest tại startup, tránh alias đường dẫn NTFS đi vòng qua middleware.
- UI dùng authenticated fetch, timeout 60 giây, hủy khi đóng/đổi phiên, không báo thành công trước khi nhận đủ Blob. Bộ cài ưu tiên HTTPS origin hiện tại; giữ Shared/Custom, VI/EN, PWA và `copy-unbundled-src-assets`.
- ZIP source bỏ token/private files. `scripts/package-pc.py` đóng gói dist và runtime cùng lockfile, scripts Windows, tài liệu và manifest hash; không đưa node_modules hay secrets vào gói.

## Kết quả đã thực thi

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

Source ZIP, runtime ZIP và patch được tạo sau khi chốt tài liệu. Hash, manifest, kiểm tra archive/patch và commit công bố trên nhánh được bàn giao riêng trong `HANDOFF_STATUS.json`/`SHA256SUMS.txt`; không suy ra độ mới của ZIP từ việc build đơn thuần. Lượt build lại sau khi cập nhật tài liệu chỉ đổi các file handoff trong downloads, không thay logic đã kiểm tra.

## Những kiểm tra chưa chạy trong đợt này

- **PowerShell 5.1/7 trên Windows, effective ACL và binary permissions của LOCAL SERVICE.** LOCAL SERVICE là tài khoản hệ thống dùng chung; các test Linux không chứng nhận cách ly giữa Windows services.
- **Custom SCM service `SunriseCloudflared`**, nguồn event log `Cloudflared`, Task Scheduler recovery, reboot không đăng nhập, việc đóng tiến trình con/cổng khi Stop-ScheduledTask.
- Docker image build/run, Windows/ARM runtime, ký mã, tải 15 nhân viên đồng thời, đo mạng/CPU/RAM của PC.
- DNS/Cloudflare/HTTPS, Firebase Authorized domains, Google Sign-In và mọi provider/credential production.
- Toàn bộ inventory/backup/migration/registry, quyền ghi IAM và rollout rules/indexes Enterprise. Read-only probe vẫn chưa chạy thành công trên dữ liệu thật.
- Emulator và hai bộ browser lớn không chạy lại trong đợt cấu hình host; kết quả gần nhất của code nghiệp vụ trước đó nằm trong [QA_CANDIDATE.md](QA_CANDIDATE.md). Không cộng kết quả cũ thành test mới.

## Những điểm còn chặn việc gọi đây là bản chính thức hoàn chỉnh

1. **Dữ liệu và provider thật:** chưa có quyền/kết nối để xác minh trên PC và Firebase. Không được lấy `/api/health` làm bằng chứng data readiness hoặc tự bật marker.
2. **CI:** tại HEAD trước `08709771`, [run 52540848443](https://github.com/chisvanw-ui/SRVN/actions/runs/52540848443) thất bại trước khi có runner (`runner_id=0`, không step/log). Nguyên nhân chưa xác định. Cần kiểm tra CI đúng HEAD mới; không bỏ gate hoặc gọi local tests là GitHub CI đạt.
3. **Tệp nghiệp vụ:** chat cloud hiện loại `localDataBase64` lớn trong serializer; chưa có uploader object storage được xác minh. Document Vault lưu metadata và tạo download dạng summary, chưa lưu bản gốc. Phải hoàn thiện/kiểm chứng persistence trước khi công bố đầy đủ chức năng lưu tệp.
4. **Vận hành:** API Connect cũ giữ state RAM; restart không bảo đảm drain mọi request. Giữ chat cloud chính, đối soát SMTP delivery không chắc chắn và kiểm tra phục hồi thực tế.

Ủy quyền phát hành đã có. Các blocker trên là thiếu kết nối và bằng chứng kỹ thuật; không phải yêu cầu chủ dự án phê duyệt lại việc phát hành. Hướng triển khai và lệnh đầy đủ ở [PC_SELF_HOST.md](PC_SELF_HOST.md).
