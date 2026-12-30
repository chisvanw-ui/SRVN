> **Điểm vào QA hiện hành — cloud, 30/12/2026:** Người dùng đã bỏ hướng nối PC. Candidate tiếp nối remote `df6ab69adb41668d930e4b13777f16492d4a8018`, giữ version `0.0.0`; xem [CLOUD_ONLY_DEPLOYMENT.md](CLOUD_ONLY_DEPLOYMENT.md) và [PRIVATE_FILES_STORAGE.md](PRIVATE_FILES_STORAGE.md). Bản AI Studio đã publish ngày22/12 là bản main cũ; không phải candidate mới. Chưa tạo bucket, chuyển dữ liệu thật hoặc republish candidate. Kết quả thực thi nằm trong [CLOUD_VERIFICATION_20261230.md](CLOUD_VERIFICATION_20261230.md) và hồ sơ cloud kèm source/checksum. Phần dưới là **bằng chứng lịch sử**; các tổng kiểm thử và hướng Windows không tự trở thành trạng thái cloud hiện hành.

---

# Hồ sơ kiểm tra candidate — 29/12/2026

> **Cập nhật hướng hosting:** Người dùng đã chuyển sang PC Windows 10/11 + tên miền `sunrisevnlog.com` + Firebase hiện tại. Kiểm tra mới của supervisor, bảo vệ source downloads và gói Windows nằm trong [PC_HOST_VERIFICATION.md](PC_HOST_VERIFICATION.md). Các số liệu bên dưới ghi nhận đợt sửa nghiệp vụ tại `08709771`, không tự trở thành bằng chứng Windows/live deployment. Chưa nối PC, đổi DNS hoặc phát hành production.

Repository: `chisvanw-ui/SRVN`. Baseline: `514678ccc0d6168ce115f73094d658e9d749a8fd`, Git tree `6eef137c398a0e0674be05d3699e6226e4f71890`. Phiên bản package giữ nguyên `0.0.0`.

**Đợt phát hành hiện tại tiếp nối candidate CRM `be51122b9146602aa2b90f3fada19bf155a15326`: unit, emulator, TypeScript, rules lint, hai bộ browser, build, production smoke và runtime isolation đã đạt trên source sửa nghiệp vụ cuối.** Bằng chứng runtime mới nhất ghi nhận lúc **21:21:11 ngày 29/12/2026, UTC+07:00**. Kết quả đóng gói, đối chiếu patch và SHA-256 được bàn giao riêng cùng artifact; các gate này chưa phải chứng nhận production. Các sửa mới gồm báo giá → lô hàng → hóa đơn, payment ledger, dữ liệu vận hành, CRM Maker-Checker/retry, startup preflight và probe dữ liệu chỉ đọc.

Người dùng **đã ủy quyền triển khai production**. Ở đợt sửa nghiệp vụ này, đích ban đầu là Cloud Run cùng project Firebase `named-howl-6km2h`; hướng hosting mới được ghi ở đầu tài liệu, named database giữ nguyên. Chưa merge hoặc deploy: Cloud Console ở đợt trước trả 403, hiện chưa có kết nối PC/credential thật; CI và dữ liệu production chưa được xác minh đầy đủ. Không migration dữ liệu thật, gửi email thật hoặc gọi AI trả phí trong bộ kiểm tra.

## Kết quả thực thi

| Lệnh / kiểm tra | Kết quả |
| --- | --- |
| `npm run lint` | PASS, TypeScript không lỗi trên source cuối, gồm tài chính, vận hành, CRM, probe và các phần hiện hữu. |
| `npm test` | **391 PASS, 46 SKIP**, 37 file đạt; 3 file emulator được skip có chủ đích. Gồm financial/conversion/payment, ops/UI, production guard/probe, CRM và hồi quy PDF/onboarding. |
| `npx eslint firestore.rules` | PASS. |
| `npm run test:rules` với JDK 25 | **46/46 PASS**: 27 rules + 17 CRM transactions + 2 SMTP ledger. Đây chính là 46 ca skip trong lệnh unit thông thường; đã chạy cùng một lượt emulator thành công. |
| `npm run build` | **PASS** trên source app cuối; bundle chính **3.296,64 kB minified / 936,47 kB gzip**, tạo manifest/service worker/assets và giữ `copy-unbundled-src-assets`. Artifact được đóng gói/build lại sau khi tài liệu chốt. |
| `npm run test:production` | **29/29 PASS** trong lượt mới: HTTP health, API yêu cầu auth, QA bị chặn ở production, JSON 404, HTML/PWA/icon/src asset. Không gọi provider thật. |
| `npm run test:runtime` | **35 HTTP/PWA + 3 preflight + 5 guard checks PASS**; cài mới **846 packages**, nạp **937 module files**, trong đó **916 dependency files**; **0 dev-only, 0 module escape, 0 application outbound attempts**. Report `test-results/runtime-smoke.json` lúc `2026-12-29T14:21:11.848Z`, thời gian 18,2 giây. Kiểm tra production dependencies cô lập, **không phải Docker image test** và không chứng minh ZIP đã chứa tài liệu cuối. |
| `npm run test:browser` | **PASS toàn bộ** trên Chromium headless sau sửa kiểm tra reopen/Escape và chờ focus thực. Gồm CRM MST/trùng/redaction, transfer/swap/consent/duyệt/retry/history/session; editor vận hành, lưu/xung đột/phiên, mở lại và Escape; PDF 70 dòng → tải/đính kèm, bỏ attachment cũ; bulk 15 người + lỗi một phần/retry/clipboard fallback + VI/EN. Có desktop/mobile, chặn provider ngoài loopback. |
| `npm run test:store-browser` | **4/4 PASS** với React StrictMode và **OsProvider thật**: payment cạnh tranh, replay cùng ID, tạo invoice lặp và cập nhật vận hành từ baseline cũ. `externalProviderAttempts: 0`, `unexpectedApiCalls: 0`, không unhandled/console error. Evidence: `test-results/store-real-provider-smoke.json`. Chỉ QA login và Connect transport được mô phỏng ở loopback; không mock business helpers hoặc context. |
| Bằng chứng PDF lịch sử `108840c` | Mỗi tệp **3 trang, 2.498.334 byte**; OCR tại đợt đó xác nhận CHARGE-1…CHARGE-70 và END_OF_QUOTATION, không có giá mua sentinel, tổng 11.056,50 − 221,13 = 10.835,37 USD. Browser đợt hiện tại chạy export/attachment và oracle tiền, **không chạy lại OCR**; không coi byte size/OCR lịch sử là phép đo mới. |
| Migration planner offline | PASS với fixture: lập kế hoạch, cách ly dữ liệu không rõ owner/không hợp lệ, không ghi đè output. Không kết nối Firebase. |
| Probe dữ liệu production | Unit fixtures PASS cho mặc định không truy cập mạng, `--live` chỉ đọc, cấu hình lệch đích, marker/Admin/registry sample, lỗi quyền và timeout. **Chưa chạy thành công probe trên dữ liệu thật** vì thiếu quyền/credential; đây không phải chứng nhận readiness production. |
| Packaging fixture | PASS: kiểm tra source/lock/handoff, code-only/full-source, loại credentials/test artifacts, bỏ symlink và không ghi đích ngoài fixture. ZIP phát hành được tạo và xác minh riêng sau khi chốt tài liệu; không suy ra ZIP mới đã sẵn sàng từ kết quả fixture. |
| `git diff --check` | PASS. |

Emulator chạy project `demo-srvn-rbac`, `demo-srvn-ledger` và `demo-srvn-crm` trên localhost. CLI khởi động Firestore Emulator **Standard edition**; kết quả không chứng minh cấu hình Enterprise/named database/IAM/indexes thật. Browser chính dùng fixture cô lập; bộ store-browser bổ sung React/OsProvider thật ở local mode. Cả hai chưa chứng minh đăng nhập Firebase thật, persistence Firestore, IAM hoặc commit giữa thiết bị production.

## Bằng chứng mới của luồng tài chính và vận hành

- Fixture báo giá `QT-2026-0412`: sau sửa, báo giá và lô hàng cùng doanh thu **25.045,50 USD**, GP **2.441,02 USD**, overhead **150 USD**, net profit **2.046,92 USD**. Trước sửa lô hàng mất chiết khấu và overhead, ghi doanh thu **26.644,15 USD** và net profit **3.635,70 USD**.
- Giữ chiết khấu phần trăm/số tiền cố định bằng dòng USD âm; làm tròn nguyên tệ trước đổi FX; AR dùng doanh thu sau chiết khấu, AP không cộng overhead nội bộ. Legacy thiếu overhead giữ mặc định tính toán 0, không ghi ngược vào lịch sử. Rules kiểm tra optional overhead là số không âm, và thay đổi phải mở lại duyệt.
- Lô hàng/invoice mới có ID ổn định; hai client cùng tạo từ snapshot rỗng không tạo được hai document. Metadata lưu trữ và `convertedShipmentId` ngăn tự tái tạo bản ghi để ghi đè lịch sử.
- Không sinh booking/B-L/tàu/chuyến/ETD/ETA/seal/trọng lượng mẫu. Gắn container thật vào vị trí chờ cùng loại không tăng gấp đôi số lượng; 45HC giữ 2,25 TEU. Editor vận hành kiểm tra quyền, phiên và baseline; dữ liệu hoặc phiên thay đổi khiến yêu cầu cũ bị từ chối. Bản in còn thiếu thông tin hoặc chưa có ACK cloud mang trạng thái nháp.
- Thanh toán vượt số dư, sai precision, ledger lỗi hoặc trùng ID bị từ chối; opening balance hợp lệ không có đủ lịch sử chi tiết vẫn được bảo toàn. Còn 0,01 USD vẫn là PARTIAL và có thể thanh toán nốt. Bank reference không tự sinh; biểu đồ chỉ cộng payment đã lưu vào đúng tháng.
- Browser OsProvider/StrictMode: hai payment khác ID, mỗi khoản 60 USD trên hóa đơn 100 USD trong cùng handler cho **1 nhận, 1 từ chối**, paid 60, ledger/audit mỗi loại 1 bản ghi. Replay cùng ID hai lần không thêm ledger/audit. Tạo invoice hai lần cho **1 invoice 240 USD, 1 audit**. Hai cập nhật vận hành cùng baseline cho **1 áp dụng, 1 `SHIPMENT_CHANGED`**, giữ nguyên financial fields.

Các thông báo payment/invoice trong phiên cloud phân biệt local commit với trạng thái đang chờ đồng bộ. Đối soát dữ liệu lịch sử có sai lệch vẫn là công việc rollout riêng; không có auto-migration hoặc tự sửa chứng từ cũ trong bộ kiểm tra.

## Các tình huống hồi quy đã bao phủ

- Token thiếu/sai, email chưa xác minh, hồ sơ không ACTIVE, quyền module và QA login ở production.
- Sales/Manager khác owner/team, chuyển CRM trong team, Director bị giới hạn thay đổi hồ sơ, Maker-Checker và duyệt lại sau khi thay tiền.
- DM, thread membership và quyền đọc context AI từ Firestore.
- Lời mời hết hạn/thu hồi/đã dùng, email sai/chưa xác minh, không ghi đè tài khoản ACTIVE/SUSPENDED, manager bị khóa/đổi vai trò/mất hồ sơ.
- Đổi UID, A→đăng xuất→A, hydrate cũ sau profile SUSPENDED, body email/invite trả chậm sau khi đổi tài khoản, FileReader trả chậm khi đổi quotation.
- Snapshot scope thay đổi, cold hydrate/cache cũ, ACK/revision, draft recovery khi storage hết quota và tài khoản đổi.
- AI timeout/cancel/fallback, yêu cầu trùng/cache/cooldown; không dùng provider thật.
- SMTP idempotency, partial recipients, UNKNOWN, attachment PDF, ledger nhiều request đồng thời và đọc lại receipt bằng adapter mới.
- Chia trang PDF tại dòng phí và vùng text chồng nhau; không mất ghi chú cuối.
- Bulk: tối đa 30 dòng, nhận tên/email và cột Excel, chặn ID va chạm/đã có trong transaction, không ghi đè lời mời cũ; runner tuần tự, double click, lỗi từng dòng, retry và dừng phiên cũ.
- PDF/email: revision công khai không chứa giá mua/profit, file không hợp lệ/quá 8 MiB, đổi nội dung cùng phiên bản, company/layout/language/auth-session, StrictMode, A→B→A, FileReader/capture/SMTP response cũ và unmount.
- Browser bulk: lần đầu 14 thành công/1 lỗi; lần sau chỉ gọi lại dòng lỗi để đạt 15. Mỗi dòng khác được gọi đúng một lần; dòng sai/trùng không được tạo. Đây không phải kiểm thử 15 người dùng đồng thời.
- Đối chiếu Classic PDF: cùng tổng USD sau chiết khấu trong bảng gộp/tách; cước riêng có nhãn trước chiết khấu và quy đổi đúng tiền tệ; chiết khấu phần trăm/số USD cố định chỉ áp dụng một lần. Fixture 70 dòng quy định rõ 2%: tạm tính 11.056,50 USD, giảm 221,13 USD, còn 10.835,37 USD.
- CRM: 15 lệnh tạo cùng MST đồng thời chỉ có một khách/claim/audit thành công; lỗi còn lại là duplicate. Không suy ra từ đó đã kiểm thử tải 15 trình duyệt toàn ứng dụng.
- CRM: transfer/swap chỉ commit sau đồng thuận và duyệt độc lập; cả hai leg/claim/request/audit nguyên tử, quote/shipment lịch sử giữ nguyên; Manager không vượt team bằng tư cách bên giao/nhận, cross-team cần Director/Admin.
- CRM: stale revision/team/profile, khóa tài khoản, Admin marker mất, token hết hạn, replay sau khi khách ra khỏi scope, exact-tax proof cho khách ngoài scope, pending pagination/cursor và lý do từ chối/hủy.
- CRM client: callback cùng UID sau đăng xuất bị loại; token chậm không được gửi dưới phiên khác; receipt thiếu hoặc payload sai không xóa retry key; object field order không đổi operation ID; contact ID giữ nguyên khi gửi lại lead sau mất phản hồi 5 phút.
- CRM UI: proposal của Manager giữa hai Sales, privacy dù fixture cố tình đưa tên/mã ngoài scope, abort lookup cũ, blank MST, guard phiên/revision, không gửi hai lần và giữ form khi lỗi. Scoped snapshot là nguồn cập nhật state; generic sync chặn create/owner/identity/delete để tránh bypass server.

Review chéo của vòng trước đã sửa receipt thiếu vẫn xác nhận, thứ tự property đổi retry key, contact ID thay đổi khi retry và Manager tạo request khác team theo nhánh participant. Vòng phát hành hiện tại bổ sung:

- CRM request creator không được tự duyệt, kể cả khi chỉ đề xuất giữa hai Sales và không đứng ở leg giao/nhận; giữ quyền hủy và luồng quản lý chuyển trực tiếp hiện hữu.
- Lưu lại MST/quốc gia không thay đổi chỉ tiêu thụ command receipt, không tăng revision làm stale consent đang chờ. `stage`/`segment` phải đúng kiểu chuỗi, không nhận array nhờ ép kiểu.
- Retry identity/reassignment giữ nguyên operation ID và expected revision đầu tiên khi snapshot đã tiến nhưng HTTP receipt bị mất. Giữ chỗ in-flight trước bước digest để chặn double submit trong race hashing/response. Chỉ xóa attempt sau receipt hợp lệ hoặc lỗi từ chối chắc chắn cho phép tạo intent mới.
- Activity draft gắn đúng khách và phiên; thay khách/thu hồi scope không chuyển ghi chú sang hồ sơ khác. Đổi Sales nhận xóa lựa chọn swap không còn phù hợp.
- Chạy trực tiếp `node server.ts` cũng kiểm tra production preflight trước listen; backend project/database phải khớp frontend public config. Probe chỉ đọc có deadline, giới hạn sample và báo lỗi đã loại dữ liệu nhận dạng.

## Môi trường và khả năng lặp lại

Node.js 24.24.0, npm 11.21.3, OpenJDK 25.0.2, Vite 8.4.6 theo npm lock. Playwright 1.62.1 là dev dependency.

CDN tải Chromium mặc định của Playwright trả HTTP 403 trong môi trường phát triển này. Browser smoke local dùng binary từ `@sparticuz/chromium@158.0.1`, cài trong thư mục công cụ ngoài repository, truyền qua `SRVN_CHROMIUM_PATH`. Không thêm package đó vào production dependencies. Test chặn request ra ngoài loopback. Vòng mới đã bỏ startup probe `test/connection`; browser xác nhận không tạo request Firestore và không còn cảnh báo offline từ probe. Đây không phải test Firebase production.

CI định nghĩa cài Chromium theo Playwright, chạy lại các gate, thêm runtime isolation và build Docker trong job riêng. Action dùng official commit SHA; concurrency theo nhánh tránh hai workflow push/PR chạy trùng. **Docker image build/run chưa thực thi local vì máy không có Docker CLI.** Runtime isolation là bằng chứng riêng, không kiểm tra image OS/user/container layer; xem [RUNTIME_VERIFICATION.md](RUNTIME_VERIFICATION.md).

Snapshot CI gần nhất trước đợt phát hành này: HEAD `be51122`, [run `52533712030`](https://github.com/chisvanw-ui/SRVN/actions/runs/52533712030) có verify failure, `runner_id=0`, `steps=[]`; container bị skip. Chưa có annotation đủ để xác định nguyên nhân; không kết luận đây là lỗi code, billing hoặc quota. Run push `52533699729` bị cancelled. Không coi kết quả local hoặc thay đổi pin/concurrency là bằng chứng đã xử lý CI. Kiểm tra đúng HEAD mới tại [Draft PR #1](https://github.com/chisvanw-ui/SRVN/pull/1) trước merge.

## Các phần chưa được kiểm chứng

- Google Sign-In, domain được phép, Firebase token revoke, ADC/IAM và dữ liệu Enterprise thật.
- SMTP/TLS, sender SPF/DKIM/DMARC, inbox thật; AI model/quota/grounding và latency thực tế.
- Migration/rollback dữ liệu thật; tải 15 trình duyệt đồng thời và tập dữ liệu lớn.
- PWA install/update trên thiết bị thật, browser print/vector trên từng hệ điều hành, Tauri `.exe` và code signing.

Build mới ghi nhận bundle chính **3.296,64 kB minified / 936,47 kB gzip** và cảnh báo chunk lớn; Vite còn cảnh báo `__dirname` khi đổi config loader trong phiên bản tương lai. Chưa code-split/refactor toàn ứng dụng. Cache/rate limiter AI theo instance; SSE Connect RAM vẫn là nhánh tương thích, không phải lưu trữ bền vững nhiều instance.

## Bàn giao và gate triển khai

Mã đầy đủ được bàn giao qua Draft PR và ZIP tạo bằng `python3 scripts/package-handoff.py`; bản full-source gồm ảnh giao diện cần thiết, bản code-only bỏ ảnh lớn như quy trình cũ. ZIP được tạo lại sau khi chốt source/docs rồi build artifact; patch cần áp dụng sạch trên baseline tương ứng và checksum được ghi riêng để đối chiếu bản bàn giao. Không gói real `.env`, credential hoặc kết quả test chứa dữ liệu vận hành.

**Chưa merge và chưa deploy; ủy quyền production đã có.** Các blocker thực tế còn lại là quyền truy cập triển khai, CI trên HEAD phát hành và xác minh data readiness. Cloud Console trả 403 trong phiên hiện có; chưa có credential/identity đủ quyền deploy Cloud Run/Firebase. Chưa xác minh được backup, toàn bộ registry, migration, rules/indexes và IAM thật. Các gate local trong bảng đã đạt; kiểm chứng artifact/tài liệu và patch được ghi riêng như mô tả bên trên.

Workspace v2 thay đổi kiểu payload: thực hiện [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), không áp dụng rules riêng lẻ lên dữ liệu legacy. CRM bổ sung registry/requests/receipts: theo [CRM_IDENTITY_ROLLOUT.md](CRM_IDENTITY_ROLLOUT.md), đối soát duplicate/legacy inventory trước apply và mở marker. Probe `check:production:data -- --live` chỉ đọc mẫu hai marker, tối đa 20 Admin marker/profile/Auth và 1 registry claim/customer; ngay cả khi sample đạt, nó không chứng nhận toàn registry, quyền ghi IAM hoặc cho phép tự bật marker. Source không tự thực hiện migration thật.

Đối soát thêm lô/hóa đơn lịch sử theo [SHIPMENT_FINANCE_CORRECTIONS.md](SHIPMENT_FINANCE_CORRECTIONS.md), hoàn tất kiểm tra đăng nhập/dịch vụ thật và chạy trình tự triển khai đã được người dùng ủy quyền khi các điều kiện trên đạt.
