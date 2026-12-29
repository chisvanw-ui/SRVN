# Sunrise trên PC Windows — os.sunrisevnlog.com

Ngày chuẩn bị: **29/12/2026**. Chủ dự án xác nhận PC Windows 10/11 chạy liên tục và tên miền `sunrisevnlog.com`. Hướng triển khai hiện tại là **Node.js 24 trên PC + named Cloudflare Tunnel + Firebase hiện hữu**. `https://os.sunrisevnlog.com` là hostname đề xuất; **chưa tạo DNS, cài lên PC, khởi động tunnel hoặc xác nhận dịch vụ online**.

Đây là bộ chuẩn bị triển khai, không phải chứng nhận phát hành production. Người dùng đã yêu cầu phát hành online; các việc còn thiếu là kết nối máy, cấu hình provider thật, các gate kiểm tra và chuyển đổi dữ liệu, không phải xin lại quyền phát hành.

## 1. Cách chạy

| Thành phần | Nơi chạy / vai trò |
| --- | --- |
| Sunrise React + Express | Node 24 trên Windows, chỉ nghe `127.0.0.1:8080`. |
| Supervisor | Kiểm tra cấu hình, chạy Node, xoay log, kiểm tra health nội bộ; trả mã lỗi để Task Scheduler phục hồi. |
| Windows Task Scheduler | Khởi động ứng dụng lúc máy bật, tài khoản `LOCAL SERVICE`, không đòi đăng nhập desktop; bỏ giới hạn tác vụ 72 giờ. |
| cloudflared | Windows service, token trong file riêng. Published application route tới `http://127.0.0.1:8080`. |
| Firebase | Giữ project `named-howl-6km2h` và database `ai-studio-sunrisebusinesso-5a9401b5-4acd-4f3d-8f92-be132c253b1f`. |
| Nhân viên | Truy cập hostname HTTPS hoặc bộ cài PWA hiện hữu, đăng nhập Google và nhận đúng quyền trong Sunrise. |

Node chạy trực tiếp để không phụ thuộc việc Docker Desktop đã khởi động sau đăng nhập Windows. Không thay bộ cài PWA bằng một bản `.exe` giả. Việc đăng ký task/service và phục hồi sau reboot vẫn phải thử trên PC thật.

Cloudflare Tunnel là kết nối đi ra từ PC. Không cần mở cổng 8080 trên modem hoặc công bố địa chỉ IP của PC. Tường lửa phải cho phép kết nối hợp lệ đến Cloudflare, Firebase và các provider đã cấu hình; không tắt Windows Firewall. Xem [prerequisites và published routes](https://developers.cloudflare.com/tunnel/get-started/).

## 2. Chi phí và điều kiện

PC và tên miền đã có giúp tránh thuê VPS. Cloudflare Zero Trust có gói Free cho tối đa 50 người; tài liệu onboarding hiện yêu cầu payment details kể cả Free. Đây không phải cam kết mọi thành phần đều miễn phí: điện, Internet, gia hạn domain, Firebase, Gemini và SMTP có chi phí/quota riêng. Không tự đăng ký gói trả phí.

Dùng **named tunnel** có hostname ổn định. Quick Tunnel không hỗ trợ SSE, nên không phù hợp với API Connect hiện hữu. Giữ header `Content-Type: text/event-stream`, heartbeat và reconnect; kiểm tra thực tế sau khi nối qua Cloudflare.

Nguồn: [Cloudflare Free](https://www.cloudflare.com/plans/zero-trust-services/), [điều kiện onboarding](https://developers.cloudflare.com/cloudflare-one/setup/), [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), [SSE qua Tunnel](https://developers.cloudflare.com/tunnel/troubleshooting/).

## 3. Thư mục và secrets

Đường dẫn khuyến nghị, chưa phải đường dẫn đã tạo trên PC:

| Đường dẫn | Nội dung |
| --- | --- |
| `C:\SunriseBusinessOS\releases\<release-id>` | Source hoặc gói runtime đã build, Node đọc được; không để dưới Downloads, OneDrive hoặc thư mục user khác không cho service truy cập. |
| `C:\ProgramData\SunriseBusinessOS\runtime.env` | `APP_URL`, session secret và cấu hình provider; ngoài source. |
| `C:\ProgramData\SunriseBusinessOS\firebase-admin-credentials.json` | ADC của backend, ngoài Git và ngoài webroot. |
| `C:\ProgramData\SunriseBusinessOS\cloudflared.token` | Token của đúng named tunnel. |
| `C:\ProgramData\SunriseBusinessOS\logs` | Log riêng, được giới hạn kích thước. |

Prepare tạo `SESSION_SECRET` bằng bộ sinh số ngẫu nhiên của hệ điều hành, không in giá trị và không tự xoay khóa khi chạy lại. Secret chỉ được Administrators/SYSTEM quản lý và LOCAL SERVICE đọc; LOCAL SERVICE được ghi thư mục log. Không dùng API key của Firebase Web SDK thay cho service-account credential. Không đưa JSON, mật khẩu SMTP hoặc token tunnel vào chat, dòng lệnh, repo hay file ZIP.

Script từ chối symlink/junction/reparse path, dữ liệu nhạy cảm bên trong AppDirectory và credential trỏ sai Firebase project. Những kiểm tra này không chứng minh IAM thật đã đúng. Runtime còn từ chối custom `NODE_OPTIONS`/`NODE_PATH`, cấu hình development và listener không phải loopback.

## 4. Chuẩn bị Windows và build

Cần Windows còn được hỗ trợ/cập nhật, Node.js **24.x**, npm **11+**, cloudflared chính thức có hỗ trợ `--token-file` (**2025.4.0 trở lên**). Chọn phiên bản cloudflared đã kiểm tra; tại ngày lập tài liệu đã xác minh release chính thức **2026.12.2**. Không tự cập nhật binary giữa ca làm việc. Lấy bộ cài từ [Node.js](https://nodejs.org/en/download) và [Cloudflare downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

Từ source đã được đối chiếu commit/patch, kiểm tra và build:

```powershell
npm ci
npm run lint
npm test
npm run build
```

Để tạo lại ZIP tải source trong trung tâm bộ cài, chạy `python scripts/package-handoff.py` trước build, với Python 3 đã cài. Source ZIP không chứa `node_modules`/`dist`/secrets; phải build trước khi đăng ký runtime. Gói runtime Windows do bên phát triển build sẵn thì chỉ cần cài dependencies theo lockfile bằng `npm ci --omit=dev --ignore-scripts` và thực hiện preflight, không cần build lại bằng tài khoản service.

Rules chưa đổi trong đợt cấu hình host; khi sửa rules/schema vẫn chạy `npx eslint firestore.rules`, emulator và đúng runbook migration. Các gate đầy đủ nằm trong [PRODUCTION_PREPARATION.md](PRODUCTION_PREPARATION.md) và [QA_CANDIDATE.md](QA_CANDIDATE.md).

### Bước A — tạo cấu hình cục bộ

Chạy PowerShell với quyền quản trị trên PC đã chọn, dùng đường dẫn thật của bản build và các file đã cấp. Không truyền giá trị secret làm tham số:

```powershell
& 'C:\SunriseBusinessOS\releases\<release-id>\deploy\pc\windows\Prepare-Sunrise.ps1' `
  -AppDirectory 'C:\SunriseBusinessOS\releases\<release-id>' `
  -NodePath 'C:\Program Files\nodejs\node.exe' `
  -CloudflaredPath 'C:\Program Files\cloudflared\cloudflared.exe' `
  -ConfigDirectory 'C:\ProgramData\SunriseBusinessOS' `
  -PublicUrl 'https://os.sunrisevnlog.com' `
  -FirebaseCredentialFile 'C:\private-input\firebase-admin-credentials.json' `
  -TunnelTokenFile 'C:\private-input\cloudflared.token'
```

Nếu chưa có credential/token, có thể bỏ hai tham số file để chuẩn bị trước. Không tự phát sinh credential Firebase hoặc token giả. Script giữ runtime.env hiện hữu; kiểm tra lại cấu hình trước khi thay hostname/provider. Nếu execution policy của công ty chặn script, dùng quy trình ký/cho phép của IT; không thay chính sách toàn máy bằng script triển khai.

Điền Gemini/SMTP bằng trình soạn thảo trên PC hoặc kênh nhập secret của connector. Giữ giá trị nhạy cảm trong file riêng; chưa có Gemini/SMTP thì các chức năng tương ứng chưa thể xác minh. Không thử gửi thư tới nhân viên khi chưa có danh sách người nhận được ủy quyền.

### Bước B — đăng ký ứng dụng và kiểm tra nội bộ

```powershell
& 'C:\SunriseBusinessOS\releases\<release-id>\deploy\pc\windows\Register-Sunrise.ps1' `
  -ConfigDirectory 'C:\ProgramData\SunriseBusinessOS'
```

Register từ chối ghi đè task/service đã tồn tại; không ngầm thay một tunnel đang phục vụ hệ thống khác. Nó đăng ký ứng dụng tự chạy lúc boot, giữ tunnel ở chế độ Manual và chưa khởi động. Sau khi đọc kết quả, khởi động task để kiểm tra local:

```powershell
Start-ScheduledTask -TaskName 'SunriseBusinessOS'
Invoke-RestMethod 'http://127.0.0.1:8080/api/health'
Get-ScheduledTaskInfo -TaskName 'SunriseBusinessOS'
```

Health chỉ xác nhận process. Kiểm tra biến môi trường và probe dữ liệu, dưới cùng credential đã cấp:

```powershell
Set-Location 'C:\SunriseBusinessOS\releases\<release-id>'
& 'C:\Program Files\nodejs\node.exe' --env-file='C:\ProgramData\SunriseBusinessOS\runtime.env' scripts/check-production-env.mjs
& 'C:\Program Files\nodejs\node.exe' --env-file='C:\ProgramData\SunriseBusinessOS\runtime.env' scripts/check-production-data.ts --live
```

Probe `--live` chỉ đọc mẫu có deadline. Dù exit 0, nó không chứng nhận toàn bộ registry, backup, quyền ghi IAM hoặc tự cho phép bật marker. Thực hiện [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md) và [CRM_IDENTITY_ROLLOUT.md](CRM_IDENTITY_ROLLOUT.md) với inventory thật; không deploy rules mới độc lập lên schema cũ.

## 5. DNS, Google đăng nhập và mở truy cập

1. Kiểm tra ai quản lý DNS của `sunrisevnlog.com`, xuất bản sao DNS hiện tại. Chưa xác minh nameservers từ phiên phát triển này. Nếu domain chưa ở Cloudflare, phải đối chiếu đầy đủ A/AAAA/CNAME/MX/TXT/CAA/DNSSEC trước mọi thay đổi nameserver; không thay chỉ dựa vào việc có tên miền.
2. Tạo named tunnel trong tài khoản của công ty. Published application: hostname `os.sunrisevnlog.com`, Service URL **`http://127.0.0.1:8080`**. Cấp đúng token vào file riêng trên PC. Không dùng `localhost` của một máy khác hoặc hostname app làm upstream gây vòng lặp.
3. Thêm `os.sunrisevnlog.com` vào Firebase Authentication Authorized domains. Giữ Google provider và RBAC trong Firebase hiện hữu. Đặt `APP_URL=https://os.sunrisevnlog.com` trong runtime.env.
4. Bypass cache cho `/api/*` và `/downloads/*`; không đặt “Cache Everything” cho dữ liệu đăng nhập. Các gói source/handoff phải yêu cầu Admin, kể cả khi biết URL trực tiếp. Nếu hostname từng phục vụ file công khai, xóa cache cũ trên CDN trước khi sử dụng.
5. Khi CI, dữ liệu, quyền và kiểm tra local đã đạt, bật service tunnel. Hướng dẫn chính xác tên service/lệnh trong [README của bộ Windows](../deploy/pc/windows/README.md). Việc bật route và service là bước công bố thật; chưa thực hiện trong phiên chuẩn bị.
6. Dùng một trình duyệt/điện thoại ngoài mạng LAN để kiểm tra HTTPS, Google login, từng vai trò, CRM MST/transfer/swap, SSE reconnect, mời thành viên, email/AI đã cấp quyền và PWA.

Cloudflare Access là lớp bổ sung có thể cấu hình sau; không coi việc chưa cấu hình Access là bỏ qua Firebase Auth. Không lưu Authorization/token trong query string hoặc link bộ cài.

## 6. Khởi động lại, cập nhật và giới hạn thực tế

Đặt Windows không sleep khi cắm điện; màn hình có thể tắt. Kiểm tra reboot thực tế khi **không đăng nhập desktop**, sau đó truy cập từ ngoài LAN. Có điện/mạng nhưng task/service chưa chạy không được coi là đạt. Cần ghi kết quả kiểm tra việc dừng task, tiến trình con, recovery sau crash và reconnect sau mất Internet.

Supervisor kiểm tra `/api/health` sau thời gian khởi động, dừng tiến trình nếu thất bại liên tiếp; Task Scheduler chịu trách nhiệm khởi động lại. Log stdout/stderr mỗi file tối đa 2 MiB với 3 bản xoay; log supervisor tối đa 1 MiB với 2 bản xoay. Healthcheck không đánh giá dữ liệu hay provider. Restart trên Windows chưa có bảo đảm hoàn tất mọi HTTP request đang chạy; không quảng bá cập nhật không gián đoạn.

Trước cập nhật, giữ nguyên bản build cũ và ghi commit/checksum, dừng tunnel trong cửa sổ bảo trì, dừng task rồi mới thay runtime. Không ghi đè thư mục source khi Node còn đọc mã. Giữ secrets ngoài release folder. Chỉ rollback về code tương thích schema hiện tại; không hạ rules để mở quyền đọc rộng. Backup Firebase/Storage theo runbook riêng, không coi source ZIP là backup dữ liệu doanh nghiệp.

**Các giới hạn nghiệp vụ phát hiện cần xử lý trước khi công bố hoàn chỉnh:**

- Chat cloud chính dùng Firestore; nhánh API Connect cũ còn giữ tin nhắn/tệp trong RAM và mất khi Node restart. Không dùng nhánh RAM làm kho lưu trữ chính.
- Tệp chat cloud lớn hiện có đường đồng bộ loại bỏ `localDataBase64`; chưa xác minh được kho object storage bền vững. Kho Chứng Từ hiện lưu metadata và nút download tạo bản tóm tắt, chưa lưu bản gốc. Không thông báo rằng tệp gốc đã được lưu an toàn hoặc đã hoàn tất chức năng này.
- Chuyển sang hostname mới không tự chuyển localStorage, recovery drafts và mẫu chỉ lưu trong trình duyệt. Xuất recovery của người dùng trước khi đổi origin.
- SMTP có ledger chống gửi trùng; nếu PC dừng giữa gửi và xác nhận, thư có thể có trạng thái không chắc chắn. Đối soát SMTP thay vì tự gửi lại.

Đây là các giới hạn đã đọc từ mã hiện tại, không phải kết quả thử dữ liệu thật. Chúng còn nằm trong danh sách cần xử lý/kiểm chứng cho phát hành chính thức.

## 7. Bằng chứng và kết nối PC

Kiểm tra Node/supervisor có thể chạy trên máy phát triển, nhưng không thay thế Windows acceptance. Kết quả mới được ghi trong [PC_HOST_VERIFICATION.md](PC_HOST_VERIFICATION.md). Hiện chưa truy cập PC, chưa chạy scripts bằng Windows Task Scheduler/SCM, chưa kiểm tra reboot, tên miền, Google login hoặc provider thật.

Để triển khai trực tiếp qua ChatGPT, có thể kết nối **SentinelX** và đăng ký đúng PC. Trang chính thức hiện ghi Free cho 1 host, không cần thẻ. Connector trong ChatGPT và agent trên PC là hai bước khác nhau; chỉ kết nối tài khoản chưa làm máy tự xuất hiện. Tài liệu [SentinelX](https://sentinelx.app/) nêu Windows cần Python 3.12+ và Git cho agent. Giới hạn lệnh/thư mục theo policy của máy; không tự chuyển agent sang unrestricted.

Nếu chưa kết nối, bộ cài và patch vẫn dùng độc lập bởi người quản trị Windows. Không chia sẻ password, private key hoặc token qua chat.

## Nguồn kỹ thuật

- [Node — --env-file](https://nodejs.org/api/cli.html#--env-filefile)
- [Microsoft — Task principal](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtaskprincipal)
- [Microsoft — startup trigger](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtasktrigger)
- [Microsoft — ExecutionTimeLimit](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-executiontimelimit)
- [Cloudflare — token-file, services và run parameters](https://developers.cloudflare.com/tunnel/reference/run-parameters/)
- [Cloudflare — release 2026.12.2](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2)
- [Docker Desktop — startup khi đăng nhập](https://docs.docker.com/desktop/settings-and-maintenance/settings/)
- [Firebase Admin — ADC](https://firebase.google.com/docs/admin/setup)
