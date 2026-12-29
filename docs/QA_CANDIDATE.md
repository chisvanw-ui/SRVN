# Hồ sơ kiểm tra candidate — 29/12/2026

Repository: `chisvanw-ui/SRVN`. Baseline: `514678ccc0d6168ce115f73094d658e9d749a8fd`, Git tree `6eef137c398a0e0674be05d3699e6226e4f71890`. Phiên bản package giữ nguyên `0.0.0`.

**Kết luận cập nhật lúc 20:43, UTC+07:00: các gate local đã thực thi dưới đây đạt, gồm đợt CRM theo MST/chuyển/hoán đổi tiếp nối `108840cfcb3fcb2c6c565aff6f4a2bab06a42354` và các phần PDF/onboarding trước đó. Đây không phải phê duyệt vận hành production.** Code/rules/indexes/marker chưa được triển khai; không migration dữ liệu thật, gửi email thật hoặc gọi AI trả phí trong bộ kiểm tra.

## Kết quả thực thi

| Lệnh / kiểm tra | Kết quả |
| --- | --- |
| `npm run lint` | PASS, TypeScript không lỗi; gồm CRM client/server/UI và các phần hiện hữu. |
| `npm test` | **304 PASS, 39 SKIP**, 33 file đạt; 3 file emulator được skip có chủ đích. Gồm chuẩn hóa/planner MST, API/transport, UI request và hồi quy PDF/onboarding. |
| `npx eslint firestore.rules` | PASS. |
| `npm run test:rules` với JDK 25 | **39/39 PASS**: 23 rules + 2 SMTP ledger + 14 CRM transactions. Đây chính là 39 ca skip trong lệnh unit thông thường; đã chạy cùng một lượt emulator thành công. |
| `npm run build` | PASS; tạo bundle, manifest, service worker và assets. Giữ plugin copy-unbundled-src-assets. |
| `npm run test:production` | **29/29 PASS**: HTTP health, 20 API cần auth (gồm 9 route CRM), 2 API QA bị chặn ở production, API không tồn tại trả JSON 404, HTML/PWA/icon/src asset. |
| `npm run test:runtime` | **35 HTTP/PWA + 2 preflight + 5 guard checks PASS**. Cài mới 846 packages theo lockfile bằng `npm ci --omit=dev --ignore-scripts`, 0 package được đánh dấu dev-only; Node 24 nạp 937 module files trong runtime đã staged, 0 module escape, 0 lần gọi provider. Không phải Docker image test. |
| `npm run test:browser` | PASS trên Chromium 158 headless: CRM MST/trùng/redaction, transfer, swap, Sales consent, popup quản lý duyệt, retry/double submit, cancellation có lý do, history và reset phiên. Hồi quy PDF 70 dòng → tải/đính kèm email, tự bỏ attachment cũ, không tự gửi SMTP; bulk 15 người + lỗi một phần/retry + clipboard fallback + VI/EN + đổi actor. Desktop 1440×1100, mobile 390×844; 0 request Firestore trong fixture. Đã xem ảnh popup desktop/mobile sau khi animation hoàn tất. |
| Bằng chứng PDF từ đợt trước CRM | Mỗi tệp **3 trang, 2.498.334 byte**; OCR của đợt `108840c` xác nhận CHARGE-1…CHARGE-70 và END_OF_QUOTATION, không có giá mua sentinel, tổng 11.056,50 − 221,13 = 10.835,37 USD. Đợt CRM chạy lại browser export/attachment và oracle tiền; không chạy lặp lại OCR. |
| Migration planner offline | PASS với fixture: lập kế hoạch, cách ly dữ liệu không rõ owner/không hợp lệ, không ghi đè output. Không kết nối Firebase. |
| Packaging fixture | PASS: source/lock/handoff mới, code-only/full-source, loại credentials/test artifacts, bỏ symlink và không ghi đích ngoài fixture. ZIP bàn giao được tạo riêng bằng script sau khi chốt tài liệu. |
| `git diff --check` | PASS. |

Emulator chạy project `demo-srvn-rbac`, `demo-srvn-ledger` và `demo-srvn-crm` trên localhost. CLI khởi động Firestore Emulator **Standard edition**; kết quả không chứng minh cấu hình Enterprise/named database/IAM/indexes thật. UI browser dùng fixture cô lập; giao dịch CRM được kiểm tra riêng trên emulator, chưa phải E2E đăng nhập production.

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

Review chéo đã phát hiện và sửa bốn lỗi: receipt thiếu vẫn xác nhận, thứ tự property đổi retry key, contact ID thay đổi khi retry và Manager tạo request khác team theo nhánh participant. Re-review không còn blocker trong các phạm vi này.

## Môi trường và khả năng lặp lại

Node.js 24.24.0, npm 11.21.3, OpenJDK 25.0.2, Vite 8.4.6 theo npm lock. Playwright 1.62.1 là dev dependency.

CDN tải Chromium mặc định của Playwright trả HTTP 403 trong môi trường phát triển này. Browser smoke local dùng binary từ `@sparticuz/chromium@158.0.1`, cài trong thư mục công cụ ngoài repository, truyền qua `SRVN_CHROMIUM_PATH`. Không thêm package đó vào production dependencies. Test chặn request ra ngoài loopback. Vòng mới đã bỏ startup probe `test/connection`; browser xác nhận không tạo request Firestore và không còn cảnh báo offline từ probe. Đây không phải test Firebase production.

CI định nghĩa cài Chromium theo Playwright, chạy lại các gate, thêm runtime isolation và build Docker trong job riêng. Action dùng official commit SHA; concurrency theo nhánh tránh hai workflow push/PR chạy trùng. **Docker image build/run chưa thực thi local vì máy không có Docker CLI.** Runtime isolation là bằng chứng riêng, không kiểm tra image OS/user/container layer; xem [RUNTIME_VERIFICATION.md](RUNTIME_VERIFICATION.md).

Snapshot CI trước đợt CRM: HEAD `108840c`, run `52521118190` có verify failure, container skipped; runner_id=0, steps rỗng, logs trả BlobNotFound. Run push `52521105148` bị cancelled. Thông tin người dùng cung cấp là “Failed”, chưa có annotation chi tiết để xác định nguyên nhân. Không coi sửa pin/concurrency là bằng chứng đã xử lý lỗi runner. Kết quả CI của commit CRM được cập nhật trực tiếp ở [Draft PR #1](https://github.com/chisvanw-ui/SRVN/pull/1); phải kiểm tra đúng HEAD trước merge.

## Các phần chưa được kiểm chứng

- Google Sign-In, domain được phép, Firebase token revoke, ADC/IAM và dữ liệu Enterprise thật.
- SMTP/TLS, sender SPF/DKIM/DMARC, inbox thật; AI model/quota/grounding và latency thực tế.
- Migration/rollback dữ liệu thật; tải 15 trình duyệt đồng thời và tập dữ liệu lớn.
- PWA install/update trên thiết bị thật, browser print/vector trên từng hệ điều hành, Tauri `.exe` và code signing.

Build vẫn cảnh báo bundle chính khoảng **3,27 MB minified / 0,93 MB gzip**, và Vite cảnh báo `__dirname` khi đổi config loader trong phiên bản tương lai. Chưa code-split/refactor toàn ứng dụng để tránh mở rộng phạm vi thay đổi hiện hữu. Cache/rate limiter AI theo instance; SSE Connect RAM vẫn là nhánh tương thích, không phải lưu trữ bền vững nhiều instance.

## Bàn giao và gate triển khai

Mã đầy đủ nằm trong Draft PR và ZIP được tạo bằng `python3 scripts/package-handoff.py`; bản full-source gồm ảnh giao diện cần thiết, bản code-only bỏ ảnh lớn như quy trình cũ. Khi phát hành, tạo lại ZIP sau khi chốt source/docs, chạy build và ghi SHA-256 của artifact. Không gói real `.env`, credential hoặc kết quả test chứa dữ liệu vận hành.

**Chưa merge và chưa deploy.** Workspace v2 thay đổi kiểu payload: thực hiện [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), không áp dụng rules riêng lẻ lên dữ liệu legacy. CRM bổ sung registry/requests/receipts: theo [CRM_IDENTITY_ROLLOUT.md](CRM_IDENTITY_ROLLOUT.md), review duplicate/legacy inventory rồi mới chuẩn bị apply và mở marker. Source chỉ có planner offline; không migration dữ liệu thật. Trước pilot cần hoàn thành kiểm tra dịch vụ thật và phê duyệt rollout.
