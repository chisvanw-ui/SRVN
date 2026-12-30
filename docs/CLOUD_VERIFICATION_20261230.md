# Kiểm chứng candidate cloud — 30/12/2026

Repository `chisvanw-ui/SRVN`, tiếp nối remote `df6ab69adb41668d930e4b13777f16492d4a8018`, giữ version `0.0.0`. Candidate chuyển hướng sang online hoàn toàn; bản mới **chưa được phát hành**. SHA phát hành source và checksum được bàn giao trong hồ sơ cloud riêng để tránh tự tham chiếu commit.

## Thay đổi đã thực hiện

- Kho bản gốc có interface `PrivateFileStore` và adapter Supabase riêng tư. Giữ Firebase Auth, Firestore, fileId, receipt, schema, API và RBAC hiện hữu; blueprint chỉ cập nhật mô tả nơi lưu bytes.
- Tạo object không ghi đè; upload phải đọc lại đúng size/SHA-256 trước ACK. Retry sau mất ACK giữ cùng key; object khác nội dung bị từ chối. Không tự xóa hoặc đổi sang disk khi provider lỗi.
- Mỗi thao tác kho cloud có deadline 25 giây, hủy HTTP thật; giới hạn metadata 16 KiB và original theo receipt tối đa 10 MiB. Chặn redirect, response nén và URL/secret sai cấu hình.
- Download kiểm lại membership, quyền và binding sau đọc bytes; vẫn cho phép tải phiên bản lịch sử khi tài liệu có phiên bản mới.
- Production cloud không yêu cầu thư mục local; từ chối disk trên host được nhận diện qua `K_SERVICE`, `RENDER`, `DYNO`. Chặn các biến Storage emulator. Local quality runner cũng từ chối cấu hình/secret cloud hiện hữu.
- Công cụ `scripts/provision-cloud-storage.mjs` dùng Storage API chính thức, mặc định chỉ đọc; `--apply --project` mới tạo bucket thiếu. Không sửa bucket có sẵn hoặc tự retry POST chưa rõ kết quả. 17 ca của công cụ được đưa vào `npm test`.
- Không thêm dependency ứng dụng hoặc đổi lockfile. Giữ toàn bộ 15 shell gates hiện hành.

## Kết quả thực thi

| Kiểm tra | Kết quả và giới hạn |
| --- | --- |
| TypeScript | `npm run lint` PASS. |
| Unit | `npm test` PASS: **652 đạt, 84 skip có điều kiện** vì cần emulator. JSON: `test-results/cloud-20261230/unit.json`. |
| Adapter cloud | **23 ca đạt**, nằm trong 652; HTTP loopback thật, native fetch/abort, không dùng secret/provider thật. |
| Production configuration | **20 ca đạt**, nằm trong 652; cloud/disk, sai project/URL/key, emulator và redaction. |
| Provisioning API | **17 ca đạt**, nằm trong 652; mặc định read-only, project guard, private limits, HTTP create/read-back, timeout/conflict/ambiguous ACK, không gọi provider thật. |
| Rules lint | `npx eslint firestore.rules` PASS; rules không đổi trong đợt cloud. |
| Firestore emulator | **84/84 đạt**, gồm 26 ca service tệp và 13 regression mới về thu hồi quyền trong lúc đọc. Demo loopback, emulator 1.23.0, **standard edition**; không chứng minh Enterprise production. |
| Browser nghiệp vụ | Cả **4 suite đạt**: browser, store-browser, private-files-browser và private-files-store-browser. Bao gồm PDF, mời 15 thành viên, MST trùng, chuyển/swap khách, chống ghi kép thanh toán/hóa đơn, 9 regression UI tệp. |
| Browser runtime | Playwright 1.62.1 dùng Chromium **158.0.8127.0**, package `@sparticuz/chromium@158.0.1` cài riêng. Chromium 151 đi kèm Playwright tải từ CDN vẫn bị chặn; đây là runtime thay thế đã probe và kiểm thử, không phải bằng chứng CI dùng bundled browser. |
| Local runner regression | **15/15 đạt**, gồm việc từ chối Supabase settings/secret ở môi trường kiểm thử. |
| Frontend build | `npm run build` PASS; 21 mục PWA precache; giữ các cảnh báo bundle lớn và Vite `__dirname` như baseline. |
| Production HTTP/PWA | `npm run test:production` PASS, **32 kiểm tra**, không provider call. |
| Runtime isolation | `npm run test:runtime` PASS: **36 HTTP/PWA + 3 preflight + 5 guard**, 846 production packages, 947 module files, zero provider network attempt. Fixture disk kiểm tra import/startup/dependencies; chưa xác minh bucket hoặc ADC thật. |
| Docker | Chưa build/run trong môi trường này; không có Docker engine. |
| GitHub CI | Chưa đạt trên commit cloud. Đợt trước xác minh quota Actions đã hết và ngân sách paid bị chặn; các gate local không biến trạng thái CI thành PASS. |

Đã tải Temurin JRE25.0.5.1+2 từ nguồn chính thức và đối chiếu checksum trước chạy emulator. Chỉ cấu hình PATH/JAVA_HOME cho tiến trình kiểm thử, không thay runtime hệ thống. Không dùng dữ liệu Firestore production trong test, không gửi email thật hoặc gọi Gemini trả phí.

## Trạng thái provider đã quan sát

### AI Studio

- Đúng ứng dụng `5a9401b5-4acd-4f3d-8f92-be132c253b1f`; UI Publish hiển thị **Ready**, lần publish ngày22/12/2026, URL `https://sunrise-business-os.ai.studio`.
- UI GitHub hiển thị repo `chisvanw-ui/SRVN`, nhánh `main`; không phải nhánh candidate.
- GET `/api/health` của URL này trả HTTP200, JSON `status:ok`; đây là bản đang có, **không phải xác nhận bản sửa cloud đã được deploy**.
- Không bấm Republish, đổi DNS, tạo secrets hoặc thay IAM. Kết nối công cụ trình duyệt bị mất sau khi đọc trạng thái.

### Supabase

- Người dùng đã chọn **`sunrise-logistics-bi`**, ref `vpiwyjcbgaalpayjfcdh`; organization hiện ở gói **Free**. Đã ủy quyền tạo bucket riêng tư `srvn-originals`.
- Ban đầu SQL timeout và health check báo hibernated. Một request đọc Auth health bằng publishable key hợp lệ trả200; sau đó `SELECT 1` thành công. Không gọi restore/restart hoặc nâng cấp gói.
- Inventory cấu hình xác nhận RLS bật trên `storage.buckets` và `storage.objects`; các policy cho phép hiện có chỉ áp dụng bucket khác. Không đọc nội dung chứng từ/khách hàng.
- Automatic approval review **từ chối** tạo bucket bằng SQL vì ghi trực tiếp bảng hệ thống Storage. Không thử lại cách này hoặc dùng thực thi gián tiếp. Truy vấn sau đó xác nhận **0 bucket** có ID `srvn-originals`.
- Đã chuẩn bị công cụ Storage API an toàn hơn, nhưng **chưa chạy với provider thật**: công cụ kết nối chỉ trả publishable keys, chưa có server secret trong môi trường triển khai. Không đưa key vào Git, ZIP hoặc báo cáo.

## Những việc còn cần trước bản chính thức

1. Cấp server secret qua kênh an toàn cho backend SRVN và cấu hình môi trường AI Studio; quyền secret cao trên project BI cần được chủ dự án kiểm soát.
2. Tạo bucket bằng Storage API, xác nhận private/10 MiB/MIME; thử upload/download thật và giữ original qua restart/redeploy. Kiểm tra quota thực đang dùng chung trong organization Free.
3. Xác minh Firebase ADC, named database, rules/indexes/readiness và inventory dữ liệu thật. Các schema của candidate trước vẫn phải rollout đồng bộ.
4. Kiểm chứng backup/restore metadata và bytes. Export Firestore hoặc backup database Supabase không chứa object bytes.
5. Hoàn tất gate CI/container trên source phát hành, đưa đúng source vào AI Studio rồi publish và xác minh revision/URL. Không dùng source `main` cũ hoặc kết quả health hiện tại làm bằng chứng candidate mới đã chạy.

Các giới hạn Free, cấu hình và lệnh API nằm trong [CLOUD_ONLY_DEPLOYMENT.md](CLOUD_ONLY_DEPLOYMENT.md). Không yêu cầu PC Windows để tiếp tục hướng này.
