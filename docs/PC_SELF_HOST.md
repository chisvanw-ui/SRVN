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
| Tệp gốc | Byte của tệp nằm trong thư mục riêng trên PC; metadata và tham chiếu quyền nằm trong Firestore. Cả hai phần phải được sao lưu đồng bộ. |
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
| `C:\ProgramData\SunriseBusinessOS\files` | Tệp gốc riêng tư trên ổ NTFS; `SRVN_FILES_DIR` trỏ cố định vào đây, độc lập với release. |
| `C:\ProgramData\SunriseBusinessOS\logs` | Log riêng, được giới hạn kích thước. |

Prepare tạo `SESSION_SECRET` bằng bộ sinh số ngẫu nhiên của hệ điều hành, không in giá trị và không tự xoay khóa khi chạy lại. Secret chỉ được Administrators/SYSTEM quản lý và LOCAL SERVICE đọc; LOCAL SERVICE được Modify trong `files` và `logs`. Thư mục cấu hình cha không cấp quyền ghi cho LOCAL SERVICE. Không dùng API key của Firebase Web SDK thay cho service-account credential. Không đưa JSON, mật khẩu SMTP hoặc token tunnel vào chat, dòng lệnh, repo hay file ZIP.

Script từ chối symlink/junction/reparse path, dữ liệu nhạy cảm bên trong AppDirectory và credential trỏ sai Firebase project. Những kiểm tra này không chứng minh IAM thật đã đúng. Runtime còn từ chối custom `NODE_OPTIONS`/`NODE_PATH`, cấu hình development và listener không phải loopback.

`SRVN_FILES_DIR` bắt buộc trong production và phải là thư mục tuyệt đối đã tồn tại, bên ngoài cây ứng dụng; backend không tự tạo thư mục hoặc dùng working directory thay thế. Supervisor Windows chỉ nhận đúng thư mục `files` cùng cấp với `runtime.env`, kiểm tra các ancestor và giữ đường dẫn này qua các lần thay release. Không đặt kho vào `public`, `dist`, `downloads`, OneDrive, network share hoặc source checkout. Source/runtime ZIP không phải bản sao dữ liệu: bộ đóng gói từ chối đường dẫn kho giao với source và các dấu vết tệp gốc riêng tư đã biết.

Ổ chứa `files` cần **NTFS cục bộ**: backend công bố tệp bằng hard link trong cùng thư mục để tránh ghi đè dữ liệu đã hoàn tất. Prepare/Register xác nhận filesystem nhưng vẫn phải thử quyền/hard link bằng tài khoản dịch vụ trên PC thật. Giới hạn backend là 10 MiB mỗi tệp, tối đa 2 upload đồng thời; trước ghi phải còn tối thiểu 1 GiB dự phòng cộng dung lượng bản ghi tạm. Giới hạn này không thay hệ thống theo dõi dung lượng hay backup. Tham khảo [Microsoft về hard link](https://learn.microsoft.com/en-us/windows/win32/fileio/hard-links-and-junctions) và [Get-Volume](https://learn.microsoft.com/en-us/powershell/module/storage/get-volume).

Mỗi lần ghi thành công phải kiểm tra byte/checksum và flush tệp đích, kể cả khi retry thấy `.blob` đã tồn tại. Retry không được phụ thuộc vào lần ghi trước còn sống để hoàn tất flush; lỗi flush phải báo thất bại trước khi tầng service commit receipt Firestore. Trên POSIX, backend còn flush directory entry. Node không cung cấp cách portable tương đương để flush thư mục Windows trong triển khai này; kiểm thử process Linux không thay thế thử mất điện/phục hồi NTFS và backup trên PC thật.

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

Candidate có thay đổi rules/schema cho lưu tệp gốc; phải chạy `npx eslint firestore.rules`, emulator và đúng runbook migration cùng phiên bản backend/client. Các gate đầy đủ nằm trong [PRODUCTION_PREPARATION.md](PRODUCTION_PREPARATION.md) và [QA_CANDIDATE.md](QA_CANDIDATE.md).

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

Nếu chưa có credential/token, có thể bỏ hai tham số file để chuẩn bị trước. Không tự phát sinh credential Firebase hoặc token giả. Script tạo `files` riêng cùng ACL, nhưng giữ runtime.env hiện hữu; kiểm tra lại cấu hình trước khi thay hostname/provider. Metadata cài đặt hiện là schema 2. Cấu hình schema 1 hoặc đổi AppDirectory không được tự ghi đè: làm theo mục nâng cấp offline trong [README Windows](../deploy/pc/windows/README.md), thêm `SRVN_FILES_DIR` và giữ nguyên kho đang có. Nếu execution policy của công ty chặn script, dùng quy trình ký/cho phép của IT; không thay chính sách toàn máy bằng script triển khai.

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

Supervisor kiểm tra `/api/health` sau thời gian khởi động; khi lỗi liên tiếp, nó yêu cầu Node dừng qua IPC giữa hai process rồi trả mã lỗi để Task Scheduler khởi động lại. Một yêu cầu dừng chủ động được supervisor xử lý trả mã 0. IPC này không mở thêm endpoint HTTP để dừng ứng dụng.

Khi nhận yêu cầu, Node ngừng nhận kết nối mới. Request mới còn lọt vào socket đã được chấp nhận nhận **503 `SERVER_SHUTTING_DOWN`**, `Cache-Control: no-store`, `Connection: close` và `Retry-After: 5`; health cũng không còn báo sẵn sàng trên đường này. SSE hiện hữu được kết thúc và dọn heartbeat/subscriber để không giữ quá trình dừng. HTTP đang xử lý có tối đa **20 giây** để trả response; socket vừa trở thành idle được đóng khi response hoàn tất. Yêu cầu shutdown lặp lại không gia hạn deadline.

Nếu hết 20 giây, Node đóng các kết nối còn lại và thoát với lỗi. Supervisor có deadline độc lập **20 + 5 giây** để cưỡng bức dừng child nếu event loop hoặc quá trình thoát bị treo. Gọi `child.kill('SIGTERM')` trên Windows không tạo thời gian drain, nên đây không phải cơ chế được dùng để yêu cầu child dừng nhẹ nhàng. Xem [Node 24 — child process signals](https://nodejs.org/download/release/latest-v24.x/docs/api/child_process.html#subprocesskillsignal) và [HTTP server shutdown](https://nodejs.org/download/release/latest-v24.x/docs/api/http.html#serverclosecallback).

Đây là cơ chế chờ **HTTP còn kết nối** trong thời hạn, không bảo đảm công việc nền đã tách khỏi request hoặc công việc tiếp tục sau khi client disconnect sẽ hoàn tất. `Stop-ScheduledTask`, kết thúc process cưỡng bức, reboot và mất điện không được coi là đường IPC đã xác minh. Hoàn tất hoặc đối soát các thao tác đang ghi trước khi dùng lệnh dừng task; không quảng bá cập nhật không gián đoạn. Các regression parent/child IPC, HTTP chậm, SSE và deadline chạy bằng Node 24 trên Linux; Windows/Task Scheduler vẫn phải thử thật.

Log stdout/stderr mỗi file tối đa 2 MiB với 3 bản xoay; log supervisor tối đa 1 MiB với 2 bản xoay. Healthcheck không đánh giá dữ liệu hay provider.

Trước cập nhật, giữ nguyên bản build cũ và ghi commit/checksum, dừng tunnel trong cửa sổ bảo trì, dừng task rồi mới thay runtime. Không ghi đè thư mục source khi Node còn đọc mã. Giữ secrets và `files` ngoài release folder; bản mới tiếp tục dùng cùng `SRVN_FILES_DIR`. Chỉ rollback về code tương thích schema hiện tại; không hạ rules để mở quyền đọc rộng. Quy trình đổi metadata/task nằm trong [README Windows](../deploy/pc/windows/README.md).

### Sao lưu và phục hồi tệp gốc

Một bản sao lưu dùng được phải chứa **Firestore metadata và byte trong `SRVN_FILES_DIR` tại cùng một mốc ngừng ghi**. `private_files` lưu metadata tệp; các bản ghi nghiệp vụ tham chiếu tệp cũng phải nằm trong snapshot Firestore. Chỉ export Firestore sẽ thiếu byte, còn chỉ chép `files` sẽ thiếu quyền, owner và liên kết phiên bản. Giữ mã release, cấu hình/schema tương ứng và manifest checksum cùng bản backup riêng tư; giữ secrets trong bản backup có quyền hạn phù hợp.

1. Chọn cửa sổ bảo trì và ngừng mọi nguồn ghi, gồm client đang mở Firebase trực tiếp, job nền, API và công cụ quản trị. Chờ xác nhận hoặc đối soát thao tác chưa rõ kết quả, dừng tunnel, disable/stop task và xác nhận tiến trình/cổng đã dừng. Dừng tunnel đơn thuần không ngăn client đang kết nối Firestore.
2. Khi không còn writer, lấy snapshot/export Firestore theo runbook hiện hành và sao lưu toàn bộ thư mục `files` sang nơi riêng có kiểm soát truy cập. Ghi cùng mã mốc thời gian và kiểm tra checksum; không bật lại writer giữa hai bước. Nếu không chứng minh được mốc nhất quán, đánh dấu bản backup chưa đủ điều kiện restore.
3. Trước phục hồi, dùng môi trường cô lập và ổ NTFS riêng: khôi phục **cả hai phần**, dùng code/schema tương thích, áp ACL từ Prepare/Register rồi kiểm tra các tham chiếu, checksum và quyền tải với từng vai trò. Không ghép metadata mới với thư mục tệp cũ hoặc ngược lại.
4. Trên PC thật, thử upload/download tệp mẫu bằng tài khoản đúng quyền, restart/reboot rồi tải lại và so checksum. Kiểm tra người ngoài nhóm/không đăng nhập bị từ chối, thiếu byte và hết dung lượng báo lỗi rõ. Chỉ công bố sau khi có bằng chứng phục hồi; các bước này chưa được thực hiện trong phiên chuẩn bị.

Không có job tự xóa byte đã commit nhưng chưa được metadata tham chiếu. Giữ cả orphan và các dấu vết chưa đối soát trong bản backup riêng, chờ quản trị viên kiểm tra retention/recovery; không dùng thao tác dọn thư mục theo tuổi file. Tệp cũ mà hệ thống trước đây chỉ giữ metadata hoặc đã mất byte không thể được tái tạo từ metadata: cần lấy lại bản gốc từ nguồn còn giữ và tải lên lại.

Yêu cầu `SRVN_FILES_DIR` áp dụng cả Docker/cloud production. Mount một volume bền vững đã tạo sẵn bên ngoài `/app` và webroot, cấp quyền phù hợp cho runtime; không nhúng byte vào image. Build image không cần cấu hình kho, nhưng khởi động production có kiểm tra. Disk tạm của một instance không thay thế volume bền vững; phương án PC này chưa chứng nhận persistence trên Cloud Run.

**Các giới hạn nghiệp vụ phát hiện cần xử lý trước khi công bố hoàn chỉnh:**

- Chat cloud chính dùng Firestore; nhánh API Connect cũ còn giữ tin nhắn/tệp trong RAM và mất khi Node restart. Không dùng nhánh RAM làm kho lưu trữ chính.
- Candidate bổ sung API tệp riêng tư, metadata Firestore và byte trên PC cho chat/Documents. Serializer không còn dùng base64 nhúng làm bằng chứng đã lưu. Cần hoàn tất gate của candidate và thử Windows, quyền ghi, restart, backup/restore thật trước khi gọi persistence production đã đạt; trạng thái byte của dữ liệu cũ phải được kiểm kê riêng.
- Chuyển sang hostname mới không tự chuyển localStorage, recovery drafts và mẫu chỉ lưu trong trình duyệt. Xuất recovery của người dùng trước khi đổi origin.
- SMTP có ledger chống gửi trùng; nếu PC dừng giữa gửi và xác nhận, thư có thể có trạng thái không chắc chắn. Đối soát SMTP thay vì tự gửi lại.

Đây là các giới hạn đã đọc từ mã hiện tại, không phải kết quả thử dữ liệu thật. Chúng còn nằm trong danh sách cần xử lý/kiểm chứng cho phát hành chính thức.

## 7. Bằng chứng và kết nối PC

Kiểm tra Node/supervisor có thể chạy trên máy phát triển, nhưng không thay thế Windows acceptance. Kết quả mới được ghi trong [PC_HOST_VERIFICATION.md](PC_HOST_VERIFICATION.md). Hiện chưa truy cập PC, chưa chạy scripts bằng Windows Task Scheduler/SCM, chưa kiểm tra reboot, tên miền, Google login hoặc provider thật.

Để triển khai trực tiếp qua ChatGPT, có thể kết nối **SentinelX** và đăng ký đúng PC. Trang chính thức hiện ghi Free cho 1 host, không cần thẻ. Connector trong ChatGPT và agent trên PC là hai bước khác nhau; chỉ kết nối tài khoản chưa làm máy tự xuất hiện. Tài liệu [SentinelX](https://sentinelx.app/) nêu Windows cần Python 3.12+ và Git cho agent. Giới hạn lệnh/thư mục theo policy của máy; không tự chuyển agent sang unrestricted.

Nếu chưa kết nối, bộ cài và patch vẫn dùng độc lập bởi người quản trị Windows. Không chia sẻ password, private key hoặc token qua chat.

## Nguồn kỹ thuật

- [Node — --env-file](https://nodejs.org/api/cli.html#--env-filefile)
- [Node 24 — child process signals](https://nodejs.org/download/release/latest-v24.x/docs/api/child_process.html#subprocesskillsignal)
- [Node 24 — HTTP server shutdown](https://nodejs.org/download/release/latest-v24.x/docs/api/http.html#serverclosecallback)
- [Microsoft — Task principal](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtaskprincipal)
- [Microsoft — startup trigger](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtasktrigger)
- [Microsoft — ExecutionTimeLimit](https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-executiontimelimit)
- [Microsoft — NTFS hard links](https://learn.microsoft.com/en-us/windows/win32/fileio/hard-links-and-junctions)
- [Microsoft — Get-Volume](https://learn.microsoft.com/en-us/powershell/module/storage/get-volume)
- [Cloudflare — token-file, services và run parameters](https://developers.cloudflare.com/tunnel/reference/run-parameters/)
- [Cloudflare — release 2026.12.2](https://github.com/cloudflare/cloudflared/releases/tag/2026.12.2)
- [Docker Desktop — startup khi đăng nhập](https://docs.docker.com/desktop/settings-and-maintenance/settings/)
- [Firebase Admin — ADC](https://firebase.google.com/docs/admin/setup)
