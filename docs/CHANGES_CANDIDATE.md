# Thay đổi candidate — 29/12/2026

Baseline: `chisvanw-ui/SRVN` main `514678ccc0d6168ce115f73094d658e9d749a8fd`; đợt phát hành hiện tại tiếp nối candidate CRM `be51122b9146602aa2b90f3fada19bf155a15326`. Giữ phiên bản package `0.0.0`. Người dùng đã ủy quyền production và xác nhận Cloud Run + project Firebase `named-howl-6km2h`; source chưa merge/deploy vì còn blocker quyền truy cập, CI và data readiness. Đây chưa phải bản đã vận hành online.

## 1. Mời thành viên

Admin tạo lời mời theo email, vai trò, bộ phận, quản lý và hạn dùng 1–30 ngày. Có sao chép liên kết, gửi SMTP chủ động, xem kết quả gửi, thu hồi và cấp lại mã. Lời mời gắn email đã xác minh; việc kích hoạt hồ sơ và tiêu thụ lời mời diễn ra trong cùng transaction. Không tự cấp Admin hoặc mở khóa tài khoản qua lời mời.

Trước khi gửi, client và server kiểm tra quản lý hiện tại còn ACTIVE và đúng cấp. Nếu quản lý không còn hợp lệ, Admin phải điều chỉnh lời mời; gửi email không tạo một lời mời không thể nhận. Các kết quả chậm của phiên đăng nhập cũ không được cập nhật sang phiên mới.

File chính: `CloudRbacPanel.tsx`, `AuthScreen.tsx`, `cloudStore.ts`, `FirebaseAuthContext.tsx`, `invitationPolicy.ts`, `inviteDelivery.ts`, `server/mailService.ts`.

Vòng tiếp theo bổ sung `BulkInvitePanel.tsx` và `bulkInvitations.ts`: dán tối đa 30 người, xem trước email trùng/sai/đã có, tạo tuần tự và thử lại riêng dòng lỗi. Bulk dùng transaction với `rejectExisting: true`, không cấp lại hoặc ghi đè lời mời cũ. Kết quả và nội dung copy bị xóa khi đổi tài khoản; có fallback sao chép thủ công. Tạo lời mời không tự gửi email. Xem [hướng dẫn nhập danh sách](TEAM_ONBOARDING.md).

## 2. API và AI

API nghiệp vụ xác minh Firebase ID token, email đã xác minh và hồ sơ ACTIVE từ server. Firebase Admin dùng ADC; secrets đọc từ môi trường. QA login mặc định tắt và luôn bị chặn ở production. Frontend gọi API bằng Firebase token và kiểm tra tài khoản sau các bước bất đồng bộ.

Tra lịch tàu có ngân sách gọi provider, hủy request, fallback, cache có giới hạn, gộp yêu cầu trùng và cooldown khi hết quota. Ngân sách mặc định 24 giây chỉ tính phần tìm kiếm provider, không phải cam kết thời gian toàn request. AI chat cloud lấy nội dung được phép từ Firestore; không tin snapshot do client đưa lên.

File chính: `server.ts`, `server/firebaseAdmin.ts`, `server/firebaseAuth.ts`, `server/groundedSearch.ts`, `server/requestControl.ts`, `server/cloudChatContext.ts`, `apiClient.ts` và các panel gọi API.

## 3. RBAC và dữ liệu

Workspace v2 dùng map payload để rules kiểm tra chủ sở hữu, phạm vi team, người tham gia chat và trường được phép sửa. Thêm revision chống ghi đè dữ liệu từ phiên cũ, giữ Maker-Checker và bắt buộc duyệt lại khi tiền thay đổi. Query theo phạm vi được cấp; không dùng giới hạn 800 bản ghi làm mất dữ liệu BI.

Đồng bộ chỉ xác nhận ghi thành công sau ACK, bỏ projection cũ khi đổi tài khoản/team/quyền và giữ draft chưa ghi trong recovery theo UID. Cache cũ không tự upload để thay dữ liệu thật. Marker v2 chưa sẵn sàng sẽ dừng đồng bộ với thông báo rõ.

File chính: `firestore.rules`, `firebase-blueprint.json`, `firestore.indexes.json`, `workspaceAccess.ts`, `workspaceProjection.ts`, `workspaceCloudSync.ts`, `OsContext.tsx`, `cloudRecovery.ts`.

Vòng tiếp theo bỏ probe `test/connection` tự chạy khi import Firebase client; khởi tạo SDK không còn đọc một document kiểm tra ngoài nghiệp vụ. Không thêm collection hoặc thay schema ở vòng này.

**Thay đổi không tương thích với workspace payload chuỗi đang lưu:** áp dụng theo [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), gồm backup, maintenance và kế hoạch chuyển đổi. Script đi kèm chỉ lập kế hoạch offline, không thực hiện ghi migration.

## 4. Báo giá PDF và email

PDF dài được chia trang, giữ lề/letterhead, tránh cắt dòng phí và không đưa giá mua vào sheet xuất. Kiểm thử browser dùng báo giá tổng hợp 70 dòng riêng biệt. Email hỗ trợ PDF tối đa 8 MiB, kiểm tra loại file và giữ attachment theo đúng quotation.

SMTP dùng delivery ledger trên Firestore và idempotency key. Timeout hoặc mất receipt không dẫn tới gửi lại tự động. Trạng thái SENT thể hiện máy chủ SMTP chấp nhận, không khẳng định người nhận đã đọc hoặc thư vào inbox. Khi SMTP chỉ chấp nhận một phần địa chỉ, giao diện báo rõ và giữ key để không gửi lại cho người đã được chấp nhận. Mở ứng dụng Mail ngoài không tự ghi nhận đã gửi.

File chính: `quotePdfExport.ts`, `pdfPagination.ts`, `QuotePdfTemplateModal.tsx`, `QuoteEmailModal.tsx`, `EmailModule.tsx`, `server/mailService.ts`.

Vòng tiếp theo thêm nút **Đính kèm vào email** ngay trong PDF studio: giữ template/bố cục/ngôn ngữ/tùy chọn đang chọn, tạo PDF rồi mở màn hình soạn thư cho đúng báo giá. Attachment chỉ ở bộ nhớ, gắn tài khoản và nội dung công khai của báo giá/công ty; đổi nội dung, báo giá hoặc phiên sẽ bỏ kết quả cũ. Không gửi metadata nội bộ vào SMTP. Sửa tràn ngang do tên PDF dài trên mobile. Xem [quy trình PDF/email](QUOTATION_PDF_EMAIL.md).

Đối chiếu PDF thật phát hiện mẫu Classic ghi TOTAL ALL IN theo tổng trước chiết khấu. Đã sửa cả bảng tách phụ phí và bảng gộp: hiển thị tạm tính, chiết khấu và tổng USD sau chiết khấu bằng financial engine hiện hữu. Breakdown nguyên tệ được ghi rõ trước chiết khấu. Khi tách cước/phụ phí, giá cước là phần cước trước chiết khấu, được quy đổi USD đúng tỷ giá và ghi nhãn rõ; không phân bổ chiết khấu cố định ngầm vào từng phần. Riêng vòng PDF này giữ công thức nghiệp vụ; vòng phát hành bổ sung tính nhất quán làm tròn và chuyển đổi ở mục 7. OCR 3 trang là bằng chứng lịch sử `108840c`, không phải phép đo OCR mới của đợt hiện tại.

## 5. Đóng gói và vận hành

Có npm lockfile, Node 24, Dockerfile nhiều stage, preflight môi trường, CI lint/unit/rules/emulator/browser/build/HTTP và job build container. ZIP bàn giao được tạo từ source hiện tại trước build trong Docker/CI; loại secret, credential, output kiểm thử và symlink. Runbook bao gồm Cloud Run, VPS, custom domain, PWA và rollback tương thích schema.

Thêm `npm run test:runtime`: đọc các COPY của runtime stage, cài mới production dependencies vào thư mục tạm ngoài repository, chạy preflight/`node server.ts` và HTTP/PWA smoke dưới guard chặn module ngoài vùng kiểm tra và kết nối provider. Đây là kiểm tra runtime cô lập, **không thay thế build/run Docker image**. CI giữ các gate cũ, bổ sung runtime gate, pin official Actions theo commit SHA và gộp concurrency theo nhánh để tránh chạy trùng push/PR. Không sửa branch protection hoặc quyền repository.

Giữ Trucking trong Quotations và switch dọn dòng tự động; Dashboard không thêm Trucking. Giữ VI/EN, bốn mùa, default, thời tiết, trung tâm PWA và plugin `copy-unbundled-src-assets`.

## 6. CRM theo mã số thuế và chuyển / hoán đổi khách hàng

Đợt này tiếp nối `108840c`, bổ sung schema sau vòng PDF/email được mô tả bên trên. Tạo/đổi MST và chuyển phụ trách chuyển sang `/api/crm/*`, có registry duy nhất theo quốc gia + MST chuẩn hóa, transaction, revision, idempotency và audit. Tra cứu ngoài scope chỉ trả thông tin tối thiểu; giữ số 0 đầu/mã chi nhánh; bỏ MST/email/phone mẫu ở form. Lead không có MST giữ trống và không được coi là đã chống trùng.

Có popup gửi yêu cầu `TRANSFER` hoặc `SWAP`, đủ đồng thuận của hai bên rồi người duyệt độc lập xác nhận. Người duyệt không được là người tạo yêu cầu hoặc bên giao/nhận; Manager đề xuất giữa hai Sales cần Giám đốc/Admin khác duyệt. Manager chỉ trong team; khác team cần Giám đốc/Admin. Hoán đổi ghi cả hai customer, registry, request và audit nguyên tử; không chuyển owner báo giá/lô hàng lịch sử. Giữ quyền chuyển trực tiếp trong team của quản lý qua popup lý do/xác nhận. Request thay đổi dữ liệu/team/quyền thành `STALE`.

Inbox và popup chung dùng API riêng với `viewerIds` sealed, kiểm tra lại quyền hiện tại; pending được query riêng, phân trang 30, poll 60 giây khi tab hiển thị và refresh khi focus. Lịch sử tải chủ động. Không đưa yêu cầu riêng vào collection notification chung. Mọi callback bị ràng buộc phiên; cùng UID sau đăng xuất cũng không nhận dữ liệu cũ. Retry giữ digest nội dung đã chuẩn hóa thứ tự field và operation ID; xóa attempt khi receipt hợp lệ hoặc sau lỗi từ chối chắc chắn được phân loại cho identity/reassignment. Contact ID ổn định trong cùng form tránh tạo lead lần hai khi mất phản hồi.

Các file chính: `server/crmService.ts`, `server/crmRoutes.ts`, `customerIdentity.ts`, `customerTransfers.ts`, `crmClient.ts`, `useCustomerWorkflow.ts`, `CrmModule.tsx`, `components/crm/*`, `OsContext.tsx`, `workspaceCloudSync.ts`. Đồng bộ `firestore.rules`, blueprint, indexes; chặn mọi client create/delete/MST/owner bypass, kể cả legacy `customers`. Stage/activity thông thường giữ cách đồng bộ hiện tại; HTTP command không tự chèn bản ghi vào queue Firestore.

Planner `scripts/plan-customer-identity.ts` chỉ đọc export offline và đề xuất claims/quarantine/duplicates. Không tự hợp nhất khách trùng, chọn Sales thắng hoặc ghi marker. Rollout cần workspace v2 và registry đã đối soát. Xem [hướng dẫn sử dụng CRM](CRM_FEATURE_GUIDE.md) và [kế hoạch rollout MST](CRM_IDENTITY_ROLLOUT.md).

Vòng review phát hành sửa thêm bốn nhóm logic:

- Lưu MST/quốc gia không đổi vẫn lưu command receipt nhưng không tăng revision hoặc làm mất hiệu lực consent đang chờ. Tạo khách bắt buộc `stage` và `segment` đúng kiểu chuỗi.
- Retry sửa identity/chuyển trực tiếp giữ operation ID và expected revision ban đầu dù snapshot đã cập nhật trước receipt HTTP. In-flight được giữ chỗ trước khi tính digest để chặn race double submit; lỗi quyền/phiên không xóa key của thao tác có thể đã commit.
- Ghi chú chăm sóc khách gắn với đúng khách và phiên, không bị chuyển sang khách mới khi chọn hồ sơ khác hoặc scope thay đổi. Đổi Sales nhận xóa lựa chọn khách swap cũ.
- Kiểm thử bổ sung Maker-Checker của người tạo, strict input, no-op identity và các race retry/session. Không thay cơ cấu Admin/Giám đốc/Manager/Sales hoặc mở rộng scope dữ liệu.

## 7. Tài chính, chuyển đổi lô hàng và vận hành

`logisticsEngine.ts` làm tròn tổng dòng theo nguyên tệ trước đổi USD ở cả báo giá và lô hàng. Conversion giữ chiết khấu bằng dòng USD âm và sao chép `overheadUsd` tùy chọn. Net profit trừ overhead sau commission; overhead không trở thành AP của nhà vận tải. Lô lịch sử thiếu trường này vẫn tính 0. Rules, blueprint và sync đồng bộ field mới; overhead sai kiểu/âm bị chặn, thêm/sửa/xóa giá trị phải mở lại duyệt. Finance queue và audit duyệt hiển thị overhead cùng net profit để người duyệt thấy cả trường hợp GP dương nhưng net âm.

Lô mới có ID ổn định theo báo giá; hóa đơn toàn bộ có ID ổn định theo lô và AR/AP. Không dùng counter từ tập dữ liệu mà từng Sales nhìn thấy hoặc `Date.now()` để cho phép tạo nhiều document cho cùng ý định. Giữ ID/mã/lịch sử chứng từ cũ; chặn tạo lại khi quote đã có liên kết hoặc cloud metadata ghi nhận bản lưu trữ.

Không còn tự sinh số booking, vận đơn, tàu/chuyến, biển số, ngày vận hành, số container/seal hoặc trọng lượng mẫu. Container giữ số lượng/loại dự kiến từ quote; nhập số thật điền vào vị trí cùng loại đang chờ trước khi thêm mới, không tăng gấp đôi TEU. 45HC tính 2,25 TEU. Editor vận hành cho người có quyền nhập booking/B-L/tàu/chuyến/ETD/ETA, kiểm tra ngày, phiên và baseline; không chạm owner/financial fields. Xung đột hoặc quyền/phiên thay đổi bị từ chối. Bản in booking còn thiếu dữ liệu hoặc chưa có ACK cloud được đánh dấu nháp. Popup hỗ trợ focus, Escape, mở lại, VI/EN và mobile.

`financeLedger.ts` chặn thanh toán vượt số dư, số tiền không hợp lệ, ledger trùng hoặc lệch tổng; cùng số cent được ghi vào `paidUsd` và payment. Số dư 0,01 USD vẫn thanh toán được. Payment ID ổn định trong một lần mở form giúp retry không ghi trùng; số tham chiếu ngân hàng rỗng được giữ rỗng. Opening balance chưa có lịch sử chi tiết được bảo toàn, không tự tạo payment giả. Biểu đồ sáu tháng chỉ cộng payment thực theo ngày và múi giờ Việt Nam, không cộng số mẫu hoặc quy đổi USD lần hai cho invoice nguyên tệ khác.

Các thao tác tài chính và cập nhật vận hành kiểm tra kết quả local commit trước khi báo thành công; hai lệnh từ cùng handler không cùng dựa vào số dư/baseline cũ để ghi sai. Thông báo cloud phân biệt local commit với trạng thái chờ đồng bộ. Bộ browser dùng OsProvider thật/StrictMode kiểm tra payment cạnh tranh, replay, tạo invoice lặp và stale operations; không gọi provider ngoài loopback.

File chính: `financeLedger.ts`, `logisticsEngine.ts`, `shipmentOperations.ts`, `ShipmentOperationsModal.tsx`, `FinanceModule.tsx`, `ShipmentsModule.tsx`, `OsContext.tsx`, `types.ts`, `firestore.rules`, `firebase-blueprint.json`, `workspaceCloudSync.ts` và regression tests. Chi tiết và đối soát lịch sử: [SHIPMENT_FINANCE_CORRECTIONS.md](SHIPMENT_FINANCE_CORRECTIONS.md). Không tự sửa/migrate lô hoặc hóa đơn đã có sai lệch.

## 8. Startup guard và kiểm tra dữ liệu trước triển khai

Chạy trực tiếp `node server.ts` nay thực thi production preflight trước khi listen, giống `npm start`; không thể bỏ qua kiểm tra cấu hình chỉ bằng cách bỏ npm prestart. Backend project và named database phải khớp `firebase-applet-config.json` dùng để build frontend. Giữ secrets trong môi trường, QA luôn tắt ở production và không cấu hình emulator cho production. Docker/runtime staging được cập nhật để mang theo dependency preflight mới.

Thêm `npm run check:production:data`. Mặc định chỉ in hướng dẫn, không khởi tạo Firebase SDK/credential hoặc chạy mạng. Chỉ `-- --live` mới đọc hai readiness marker, tối đa 20 Admin marker/profile/Auth và một registry claim/customer, bằng ADC trên đúng đích. Deadline 20 giây và cleanup có giới hạn; báo cáo gồm trạng thái/số lượng/mã lỗi, không in UID, MST, email, token hoặc lỗi provider thô. Không có đường ghi DB, gọi AI, gửi mail hoặc bật marker.

Probe đạt chỉ chứng minh sample vừa đọc: luôn `sampleOnly: true`, `certifiesFullRegistry: false`, `certifiesWriteIam: false`, `canEnableReadinessMarker: false`. Không thay cho backup/đối soát toàn registry, kiểm tra rules/indexes, quyền ghi IAM và migration. Cấu hình `firebase.release.json`/`firebase.maintenance.json` trỏ rõ named database hiện hữu; chưa chạy deploy từ chúng.

## Kiểm chứng và điều kiện còn lại

Đợt hiện tại: **391 unit PASS + 46 emulator SKIP** ở `npm test`; combined emulator chạy riêng **46/46 PASS** (27 rules + 17 CRM + 2 SMTP ledger); lint/rules lint PASS; main browser PASS; real OsProvider/StrictMode browser **4/4 PASS**, `externalProviderAttempts: 0`. Build app PASS; production smoke **29/29 PASS**; runtime mới **35 HTTP + 3 preflight + 5 guard PASS**, không có outbound provider. Còn đóng gói/build artifact sau tài liệu cuối và xác minh patch. Chi tiết bằng chứng và giới hạn ở [QA_CANDIDATE.md](QA_CANDIDATE.md); Docker image vẫn chưa được build/run.

Người dùng đã cho phép phát hành. Cloud Console hiện trả 403 và chưa có deploy authentication. CI của HEAD trước đợt này, `be51122` run `52533712030`, failure với runner 0 và steps rỗng; chưa xác định nguyên nhân. Cần quyền truy cập, CI của HEAD phát hành và data readiness đạt trước merge/deploy; không coi kết quả local là bằng chứng môi trường thật đã sẵn sàng.

- Firebase Enterprise thật, IAM/indexes, Google Sign-In/domain và migration dữ liệu thật.
- Model Gemini/quota/tốc độ thực tế, SMTP sender và kết quả gửi tới hộp thư thật.
- Tải 15 người đồng thời, cơ chế rate limit/cache theo instance và vận hành nhiều instance.
- Bộ cài PWA trên các thiết bị thực; Tauri `.exe` chưa được build/ký.
- Docker/CI được ghi nhận riêng trong hồ sơ QA; build frontend không thay thế kiểm thử container.

Giữ nguyên Trucking trong Quotations, switch dọn phụ phí tự động, VI/EN, theme mùa/default/thời tiết, trung tâm PWA, plugin copy assets và hợp đồng các nhóm API hiện hữu.
