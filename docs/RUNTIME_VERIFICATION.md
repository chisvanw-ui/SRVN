# Kiểm chứng runtime production độc lập

**Kết quả local: PASS. Đây là kiểm chứng filesystem/dependency/runtime trên host, chưa phải kết quả build hoặc chạy Docker image.**

Lần thực thi đợt sửa logic được ghi dưới đây hoàn tất ngày 29/12/2026 lúc 21:21:11, Asia/Ho_Chi_Minh (UTC+07:00). Report máy đọc ghi thời gian UTC `2026-12-29T14:21:11.848Z`. Report của lần chạy mới hơn là bằng chứng hiện hành; packaging/build cần chạy lại khi thay source hoặc tài liệu bàn giao.

## Cách chạy

Cần Node.js 24, npm đi kèm và frontend đã build. Từ checkout sạch, trình tự đầy đủ là:

```bash
npm ci
python3 scripts/package-handoff.py
npm run build
npm run test:runtime
```

Lệnh cuối chạy `node scripts/runtime-smoke.mjs`. Python chỉ phục vụ bước tạo ZIP; script runtime dùng các module tích hợp của Node, không import Vite, Vitest, tsx hoặc dependency từ workspace dev.

Report được tạo ở `test-results/runtime-smoke.json`, không commit và không đưa vào ZIP source. Script xóa report cũ trước mỗi lần chạy, chỉ ghi `PASS` sau khi hoàn tất mọi kiểm tra. Process con và thư mục runtime tạm được dọn khi hoàn tất hoặc thất bại. Không ghi giá trị môi trường hoặc credential vào report.

## Phạm vi và cơ chế cô lập

Script đọc các lệnh `COPY` của stage `runtime` trong [Dockerfile](../Dockerfile), rồi dựng thư mục tạm bên ngoài repository. Với Dockerfile hiện tại có 6 lệnh COPY, bao gồm:

| Nguồn | Thành phần runtime được kiểm tra |
| --- | --- |
| `package.json`, `package-lock.json` | Manifest và lock gốc; lock được đối chiếu byte sau cài đặt. |
| `/app/dist` từ build stage | HTML, bundle, PWA, asset không bundle và ZIP bộ cài đã build. |
| `server.ts`, `firebase-applet-config.json` | Entry point production và public Firebase config. |
| `server/` | Firebase Admin/auth, Connect, AI, SMTP và các module backend. |
| `src/domain/` | Các domain module mà server import trực tiếp. |
| `scripts/check-production-env.mjs`, `scripts/check-production-data.ts` | Preflight production và probe dữ liệu chỉ đọc có cờ `--live`. Smoke này không bật probe live. |

Không copy `node_modules` của workspace. Ngay trong thư mục tạm, script cài:

```bash
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
```

Đây là cùng bộ cờ cài dependency của runtime Docker. Các thiết lập npm registry/proxy/CA cần thiết được giữ cho **process cài đặt**; lifecycle scripts bị tắt. `npm ci` dùng lock hiện có và báo lỗi nếu manifest/lock không tương thích. Xem [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/).

**Process ứng dụng nhận môi trường fixture riêng:** project `demo-srvn-runtime`, database `(default)`, URL thử nghiệm HTTPS, session secret ngẫu nhiên dùng trong phiên này, QA tắt. Bản `firebase-applet-config.json` bên trong runtime tạm được thay hai trường project/database cho khớp fixture; file repository và frontend đã build giữ nguyên. Mạng provider bị chặn ngay cả khi frontend vẫn chứa public config hiện hữu. Không truyền GEMINI/SMTP/ADC/QA credential thật, proxy của host, `NODE_PATH` hoặc `NODE_OPTIONS` của workspace vào server.

Node 24 thực thi preflight và entry point `server.ts` trực tiếp. Preload [runtime-smoke-guard.mjs](../scripts/runtime-smoke-guard.mjs) chỉ dùng trong test:

- Module-resolution hook chỉ cho nạp file trong runtime vừa dựng hoặc các file điều khiển test. Global search paths bị tắt; không dùng loader TypeScript từ môi trường dev. Node permission chỉ cho đọc thư mục fixture và ghi bằng chứng vào thư mục điều khiển; không cấp quyền child process, worker hoặc native addon cho ứng dụng.
- Chặn các API client fetch, TCP/TLS, HTTP/HTTP2, WebSocket, UDP và DNS tên miền trước khi import ứng dụng. Lookup IP số được phép để Node bind listener; không phát sinh truy vấn DNS cho IP số. Parent gửi các HTTP probe qua loopback.
- Self-check xác minh chặn fetch/TCP/DNS, chặn module ngoài runtime, và vẫn cho HTTP server bind IP số. Đây là guard kiểm thử chống truy cập ngoài dự kiến, không phải sandbox bảo vệ trước dependency độc hại hoặc firewall của container.
- Docker COPY có stage/cú pháp/flag chưa hỗ trợ, nguồn thiếu, symlink hoặc thay đổi bộ cờ production install làm script báo lỗi để được rà soát, thay vì âm thầm dùng thư mục dev bổ sung.

Nguồn kiểm tra chính: [runtime-smoke.mjs](../scripts/runtime-smoke.mjs). API hook được mô tả tại [Node module customization hooks](https://nodejs.org/learn/modules/using-customization-hooks).

## Bằng chứng thực thi local

| Kiểm tra | Kết quả |
| --- | --- |
| Runtime host | Node.js **24.24.0**, npm **11.21.3**. |
| Cài dependency trong thư mục mới | **846** package có trong lock được cài; **0** package có flag `dev: true` trong lock được cài. Dependency vừa phục vụ dev vừa được production cần đến có thể vẫn hợp lệ. |
| Module thực được nạp | **937** file module trong runtime; **916** file nằm trong `node_modules` production vừa cài. Bao gồm router/service/domain CRM mới; không có module thoát phạm vi runtime được nạp. |
| Preflight | **3/3 PASS:** fixture production hợp lệ; fixture QA/emulator bị từ chối với exit code 1; chạy trực tiếp `node server.ts` khi thiếu session secret cũng thoát 1 trước khi mở listener. |
| Guard | **5/5 PASS:** ba loại truy cập mạng bị chặn, import ngoài runtime bị chặn, listener IP số hoạt động. |
| HTTP/PWA | **35/35 PASS:** health; 23 API yêu cầu auth trả 401 (gồm 9 route CRM); 2 endpoint QA trả 403; API không tồn tại trả JSON 404; HTML, manifest, service worker, icon, ảnh `src/assets`, bundle JS và 2 URL ZIP. |
| File phục vụ | Byte của manifest, service worker, icon và ảnh được đối chiếu với `dist` đã copy. Hai ZIP được kiểm tra MIME và kích thước bằng HEAD. |
| Kết nối provider | **0 lần ứng dụng/preflight thử kết nối outbound** được quan sát; các lần chặn có chủ đích chỉ nằm trong process self-check. Không có token hợp lệ hoặc dữ liệu thực được gửi vào API. |
| Tổng thời gian của lần chạy | Khoảng **18,2 giây**, có cache npm trên host; không phải dự báo thời gian CI hoặc latency production. |

Định danh của lần chạy này:

```text
Dockerfile SHA-256:
5b7eda54a3a564f26915c58429374ba29c1d08344656875ca1793bbc5c8dffce

package-lock.json SHA-256:
9567b45a384a90462ef0a067354a2b3f0344a624d3718a1f863f06a3ed85eacd
```

Đợt sửa này cập nhật runtime COPY để chứa probe dữ liệu mới và giữ preflight mà `server.ts` import trực tiếp. Không đổi dependencies để làm kiểm tra đạt. Khi phát triển harness trước đó, guard ban đầu chặn cả `dns.lookup('0.0.0.0')` lúc bind; đã tái hiện bằng HTTP fixture nhỏ và sửa guard cho IP số. Không sửa server để bỏ qua kiểm tra này.

## Giới hạn và gate còn riêng biệt

- Chưa build/chạy Docker image: không xác minh OS/library/certificate của image, `USER node`, chown, Docker cache/build steps hoặc HEALTHCHECK do Docker thực thi. Máy local chưa có Docker CLI.
- Preflight và `node server.ts` được chạy trực tiếp theo hai lệnh khai báo trong package; không kiểm tra npm lifecycle shell của `npm start`. Thay đổi các lệnh startup làm harness yêu cầu cập nhật.
- Smoke đọc `dist` có sẵn, không chứng minh frontend đã build từ source mới nhất hoặc ZIP chứa nội dung mới nhất. Vì vậy packaging và build phải chạy trước khi chốt report cuối.
- Không chạy browser trong bài kiểm tra này; browser/PDF regression là gate riêng. Không xác minh đăng nhập thật, API bằng token hợp lệ, ADC/IAM, Firestore Enterprise/index, SMTP/TLS/inbox, Gemini/model/quota hoặc migration.
- Npm registry/cache được dùng trong bước cài dependency. Việc cấm mạng provider áp dụng cho process ứng dụng/preflight, không phải tuyên bố toàn bộ lệnh kiểm tra hoàn toàn offline.

Kết quả local này không đổi trạng thái GitHub Actions thành PASS. Dữ liệu CI đã quan sát trong phiên tiếp quản (`runner_id: 0`, danh sách steps rỗng, log `BlobNotFound`) chưa đủ để kết luận nguyên nhân; cần kiểm tra checks trên commit cuối. Không suy đoán lỗi billing/quyền hoặc tìm cách vượt các giới hạn đó từ kết quả smoke local.
