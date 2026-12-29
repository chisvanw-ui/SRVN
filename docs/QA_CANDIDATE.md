# Hồ sơ kiểm tra candidate — 29/12/2026

Repository: `chisvanw-ui/SRVN`. Baseline: `514678ccc0d6168ce115f73094d658e9d749a8fd`, Git tree `6eef137c398a0e0674be05d3699e6226e4f71890`. Phiên bản package giữ nguyên `0.0.0`.

**Kết luận tại mốc kiểm tra local 17:42, UTC+07:00: các gate đã thực thi dưới đây đạt. Đây không phải phê duyệt vận hành production.** Code/rules/indexes/marker chưa được triển khai; không migration dữ liệu thật, gửi email thật hoặc gọi AI trả phí trong bộ kiểm tra.

## Kết quả thực thi

| Lệnh / kiểm tra | Kết quả |
| --- | --- |
| `npm run lint` | PASS, TypeScript không lỗi. Chạy sau bản sửa session race cuối. |
| `npm test` | **176 PASS, 21 SKIP**, 25 file đạt; 2 file emulator được skip có chủ đích. |
| `npx eslint firestore.rules` | PASS. |
| `npm run test:rules` với JDK 25 | **21/21 PASS**: 19 rules + 2 SMTP ledger. Đây chính là 21 ca skip trong lệnh unit thông thường. |
| `npm run build` | PASS; tạo bundle, manifest, service worker và assets. Giữ plugin copy-unbundled-src-assets. |
| `npm run test:production` | **20/20 PASS**: HTTP health, 11 API cần auth, 2 API QA bị chặn ở production, API không tồn tại trả JSON 404, HTML/PWA/icon/src asset. |
| `npm run test:browser` | PASS trên Chromium 158 headless: báo giá tổng hợp 70 dòng, tiếng Việt, ghi chú cuối, không hiển thị giá mua; xuất PDF và chụp ở desktop 1440×1100, mobile 390×844. |
| Kiểm tra PDF đã tải | **3 trang**, 2.476.268 byte. Render bằng PyMuPDF, OCR bằng Tesseract tìm thấy CHARGE-1…CHARGE-70 mỗi mã đúng một lần; dòng 70 và END_OF_QUOTATION có ở trang cuối; không có giá mua sentinel. Đã xem hình trang đầu, cuối và giao diện mobile. |
| Migration planner offline | PASS với fixture: lập kế hoạch, cách ly dữ liệu không rõ owner/không hợp lệ, không ghi đè output. Không kết nối Firebase. |
| Packaging fixture | PASS: source/lock/handoff mới, code-only/full-source, loại credentials/test artifacts, bỏ symlink và không ghi đích ngoài fixture. ZIP bàn giao được tạo riêng bằng script sau khi chốt tài liệu. |
| `git diff --check` | PASS. |

Emulator chạy project `demo-srvn-rbac` và `demo-srvn-ledger` trên localhost. CLI khởi động Firestore Emulator **Standard edition**; kết quả không chứng minh cấu hình Enterprise/named database/IAM/indexes thật.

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

## Môi trường và khả năng lặp lại

Node.js 24.24.0, npm 11.21.3, OpenJDK 25.0.2, Vite 8.4.6 theo npm lock. Playwright 1.62.1 là dev dependency.

CDN tải Chromium mặc định của Playwright trả HTTP 403 trong môi trường phát triển này. Browser smoke local dùng binary từ `@sparticuz/chromium@158.0.1`, cài trong thư mục công cụ ngoài repository, truyền qua `SRVN_CHROMIUM_PATH`. Không thêm package đó vào production dependencies. Test chặn request ra ngoài loopback; các cảnh báo Firestore offline trong fixture là kết quả của chặn kết nối, không phải test Firebase production.

CI định nghĩa cài Chromium theo Playwright, chạy lại các gate và build Docker trong job riêng. **Tại mốc ghi hồ sơ local chưa có kết quả CI/ Docker image build:** máy phát triển không có Docker CLI. Xem trạng thái checks trên đúng commit của Draft PR để biết kết quả remote; không suy ra từ frontend build.

## Các phần chưa được kiểm chứng

- Google Sign-In, domain được phép, Firebase token revoke, ADC/IAM và dữ liệu Enterprise thật.
- SMTP/TLS, sender SPF/DKIM/DMARC, inbox thật; AI model/quota/grounding và latency thực tế.
- Migration/rollback dữ liệu thật; tải 15 trình duyệt đồng thời và tập dữ liệu lớn.
- PWA install/update trên thiết bị thật, browser print/vector trên từng hệ điều hành, Tauri `.exe` và code signing.

Build vẫn cảnh báo bundle chính khoảng **3,19 MB minified / 0,90 MB gzip**, và Vite cảnh báo `__dirname` khi đổi config loader trong phiên bản tương lai. Chưa code-split/refactor toàn ứng dụng để tránh mở rộng phạm vi thay đổi hiện hữu. Cache/rate limiter AI theo instance; SSE Connect RAM vẫn là nhánh tương thích, không phải lưu trữ bền vững nhiều instance.

## Bàn giao và gate triển khai

Mã đầy đủ nằm trong Draft PR và ZIP được tạo bằng `python3 scripts/package-handoff.py`; bản full-source gồm ảnh giao diện cần thiết, bản code-only bỏ ảnh lớn như quy trình cũ. Khi phát hành, tạo lại ZIP sau khi chốt source/docs, chạy build và ghi SHA-256 của artifact. Không gói real `.env`, credential hoặc kết quả test chứa dữ liệu vận hành.

**Chưa merge và chưa deploy.** Workspace v2 thay đổi kiểu payload: thực hiện [FIRESTORE_V2_ROLLOUT.md](FIRESTORE_V2_ROLLOUT.md), không áp dụng rules riêng lẻ lên dữ liệu legacy. Trước pilot cần hoàn thành kiểm tra dịch vụ thật và phê duyệt rollout.
