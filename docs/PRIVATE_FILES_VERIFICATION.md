# Kiểm chứng lưu tệp chat và Document Vault — 29/12/2026

**Đã triển khai lưu bản gốc và kiểm tra cục bộ; chưa nghiệm thu trên PC Windows hoặc triển khai production.** Candidate tiếp nối remote `b91834d44ed40c31ffc99193dfea47f313deaf77` của `chisvanw-ui/SRVN`, giữ version `0.0.0` và Firebase hiện hữu. SHA phát hành mới cùng checksum các gói được ghi riêng trong `HANDOFF_STATUS.json` và `SHA256SUMS.txt` khi đóng gói/công bố; không dùng baseline này làm SHA của candidate mới.

Hợp đồng, vị trí lưu, API và quy trình backup nằm trong [PRIVATE_FILES_STORAGE.md](PRIVATE_FILES_STORAGE.md). Quy trình PC và các điều kiện vận hành còn thiếu nằm trong [PC_SELF_HOST.md](PC_SELF_HOST.md) và [PC_HOST_VERIFICATION.md](PC_HOST_VERIFICATION.md).

## Điểm kiểm chứng hiện hành

Source đã có thêm đợt phản biện về deadline download, ACK sau fsync, quyền tài khoản/team, cấu hình công ty và shutdown. **Finding, cách tái hiện, kết quả kiểm tra mới nhất và các giới hạn nằm trong [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md).** Bảng 557/65 bên dưới được giữ như lịch sử của mốc lưu tệp trước đợt này; không dùng để chứng nhận source mới.

## Phần đã hoàn thành

- **Original bytes ngoài release:** `SRVN_FILES_DIR` trỏ tới kho riêng bền vững; tên object do server tạo. Upload có kiểm tra kiểu/dung lượng, SHA-256 và flush trước ACK; retry cũng xác minh/flush object đã publish trước khi xác nhận. Firestore giữ receipt, binding, quyền và lịch sử phiên bản.
- **Quyền được kiểm tra tại server:** Firebase ID token, email verified, ACTIVE membership và Admin marker khi áp dụng. Tải bằng document/version hoặc thread/message/attachment, không dùng public URL hay fileId làm bằng chứng quyền. Request không có quyền, nguồn bị xóa, thiếu bytes hoặc sai checksum không được trả bản tóm tắt thay thế.
- **Hai chat UI và Vault:** tệp thật bắt buộc; tối đa 4 tệp/tin, 10 MiB/tệp. File draft chỉ ở RAM; retry giữ mã thao tác. Upload receipt và ACK message là hai xác nhận riêng. Đổi phiên/thread hoặc đóng form bỏ kết quả muộn. Lưu vào Vault cần popup chọn phạm vi và xác nhận bản sao có quyền độc lập.
- **Attachment sau publish bất biến với browser:** không reorder, thay thế hoặc bỏ attachment của message đã có. Sửa text, reactions, pinned/important và soft-delete giữ nguyên metadata attachment; UI ẩn hành động của tin đã xóa và server từ chối download. Tệp mới phải upload trước khi publish message. Chỉ backend recovery được đổi exact legacy bytes thành receipt đã lưu.
- **Bảo toàn legacy:** khôi phục chat chỉ xảy ra sau thao tác tải/khôi phục có chủ đích. Server kiểm tra nguồn, chặn ID attachment trùng/không rõ ràng, lưu bytes và commit receipt trước khi bỏ inline bytes cũ. Cache/recovery trình duyệt cũ giữ nguyên key; state/cache mới chỉ ghi metadata ở key riêng. Bản chỉ có metadata cần tải lại tệp gốc còn tồn tại.
- **Giới hạn đồng thời và thời gian:** download có deadline 90 giây; slot được giữ đến khi cả backend work và response đã kết thúc/đóng. Kiểm tra socket chậm bao phủ cả giữ slot và hết hạn. Compatibility Connect RAM không nhận original upload mới ở production; QA chỉ chấp nhận bytes thật được cung cấp, không sinh file từ preview.

Nguồn triển khai: [privateFilesService.ts](../server/privateFilesService.ts), [privateFileStore.ts](../server/privateFileStore.ts), [privateFilesRoutes.ts](../server/privateFilesRoutes.ts), [privateFilesApi.ts](../src/lib/privateFilesApi.ts), [OsContext.tsx](../src/store/OsContext.tsx), [firestore.rules](../firestore.rules).

## Lịch sử gate lưu tệp trước đợt rà soát độ tin cậy

Bảng giữ các lượt đã thực thi ở mốc lưu tệp trước đợt rà soát. Mọi chữ “cuối” trong bảng chỉ mốc đó; gate hiện hành ở [RELIABILITY_REVIEW.md](RELIABILITY_REVIEW.md). Fixtures không dùng provider hoặc dữ liệu production. Các con số không được cộng dồn giữa unit, emulator và các tập con.

| Gate | Kết quả đã ghi nhận |
| --- | --- |
| TypeScript — `npm run lint` | **PASS**, gồm lượt sau guard soft-delete cuối. |
| Full unit — `npm test` | **557 PASS, 65 SKIP**; 50 file, 46 PASS và 4 SKIP, ở mốc lưu tệp trước rà soát. 65 ca skip được chạy riêng trong gate emulator bên dưới; không tính skip là PASS trong lượt unit. |
| Full Firestore emulator — `npm run test:rules` | **65/65 PASS, 4 suites, 17.04 giây**, sau khi chốt strict receipt 11 field và attachment đã publish bất biến. Có rules, CRM, SMTP ledger và private-file service transactions trên project demo loopback. |
| Focused sync sau rules mới | **20/20 PASS**. Chặn client document commands, raw bytes mới và thay đổi attachment đã publish; bảo toàn bản gốc legacy. |
| Focused regressions sau soft-delete | **31/31 PASS** qua bốn file chat/business guard/workspace sync; giữ lint xanh. Đây là tập con, không cộng thêm vào tổng unit. |
| Python packaging | **8/8 PASS**: kho private không vào ZIP, phát hiện overlap/alias/blob/partial và installation metadata riêng tư; runtime thu nhận backend đệ quy. |
| `npm run test:browser` | **PASS toàn bộ**: CRM transfer/swap/consent/retry/session, PDF/email, bulk 15 invitations, editor vận hành và hồi quy desktop/mobile. |
| `npm run test:store-browser` | **4/4 PASS**, dùng **OsProvider thật** cho payment/replay/invoice/operations; đây không phải kiểm tra persistence tệp với Firebase thật. |
| `npm run test:private-files-browser` | **9/9 PASS, 18 HTTP fixtures**, 0 external provider attempts, 0 unexpected API calls, 0 unhandled errors. Render DocumentsModule, WorkspaceChatPanel, SunriseConnectModule và chạy HTTP client thật; **`realOsProvider: false`**. |
| Rules lint — `npx eslint firestore.rules` | **PASS**; blueprint JSON parse và diff-check cũng PASS trong lượt schema cuối. |
| Build — `npm run build` | **PASS** sau code cuối: entry **3330.82 kB / 947.52 kB gzip**, asset `index-BWOo0v6i.js`; **21 PWA precache entries, 6246.55 KiB**. |
| Production smoke — `npm run test:production` | **32/32 HTTP/PWA checks PASS** trên dist cuối; process kết thúc exit 0, không gọi provider thật. |
| Runtime isolation — `npm run test:runtime` | **36 HTTP/PWA + 3 preflight + 5 guard checks PASS** trên dist cuối. Cài mới **846 locked packages**, nạp **941 module files**, gồm **916 dependency files**; **0 dev-only packages, 0 module escape, 0 application outbound attempts**. |

Runtime report của mốc lịch sử: `test-results/runtime-smoke.json`, `checkedAt: 2026-12-29T15:46:14.059Z`, thời gian **16.276 giây**, Node `v24.24.0`, npm `11.21.3`. Report ở cùng đường dẫn có thể được lượt mới ghi đè. Đây là kiểm tra production dependencies cô lập, **không phải Docker image hoặc Windows test**; nó dùng dist hiện có và không tự chứng minh ZIP đã chứa source/tài liệu cuối.

Browser report: `test-results/private-files-browser-smoke.json`; `realViews` gồm cả ba màn hình, `realHttpClient: true`, `realOsProvider: false`. Chín ca bao phủ chọn File bắt buộc, ACK/retry, download đúng bytes/tên Unicode của hai phiên bản, cap/size ở hai chat UI, popup chia sẻ Vault và bỏ phản hồi muộn khi đổi phiên/phạm vi. Ca mới kiểm tra cả hai chat UI ẩn file sau soft-delete dù metadata còn được giữ, đồng thời bỏ phản hồi Vault muộn. Ba console error vận chuyển trong report là lỗi HTTP được fixture tạo có chủ đích. Report không chứng minh Firebase Auth/RBAC thật, cloud hydration của OsProvider, disk Windows hoặc backup/restore.

**Các gate của mốc lịch sử đã chốt** gồm full unit, emulator, TypeScript, rules lint, build, production smoke, runtime và private-files browser. Source sau rà soát cần dùng gate hiện hành và archive/patch/hash đúng đợt trong hồ sơ đóng gói; không lấy hash của đợt trước làm bằng chứng bản phát hành mới. Reports trong `test-results` là evidence cục bộ và không nằm trong source/runtime ZIP.

## Những bước chưa được chứng minh

1. **PC Windows:** PowerShell 5.1/7, NTFS/hard links, effective ACL của LOCAL SERVICE, Task Scheduler/SCM, reboot không login, vòng đời tiến trình, dung lượng thực và download checksum sau reboot. Các fixture Linux không chứng nhận những bước này.
2. **Dữ liệu/provider thật:** inventory và backup, migration/readiness markers, Firebase Admin IAM/named database/indexes, Authorized domains/Google Sign-In, SMTP, Gemini, DNS/tunnel/HTTPS. Không tự bật marker hoặc gọi health check là data readiness.
3. **Backup/restore:** metadata Firestore và kho originals phải cùng mốc ngừng ghi; cần thử khôi phục cô lập và đối chiếu checksum/quyền. Không tự purge orphan/partial hoặc xóa cache cũ.
4. **CI và công bố:** run [52548672348](https://github.com/chisvanw-ui/SRVN/actions/runs/52548672348) của baseline `b91834d44ed40c31ffc99193dfea47f313deaf77` thất bại trước cấp runner (`runner_id=0`, không có steps). Chưa đọc được nội dung annotation/quyền runner để chốt nguyên nhân; xem [CI_RECOVERY.md](CI_RECOVERY.md). CI của SHA mới cần kiểm tra sau khi công bố, không được suy ra từ local PASS.

Chủ dự án đã ủy quyền phát hành. Những phần chờ ở trên là thiếu kết nối hoặc bằng chứng kỹ thuật, không phải yêu cầu phê duyệt lại mục tiêu. Tại thời điểm ghi nhận, chưa cài PC, đổi DNS, bật tunnel, deploy code/rules hoặc migration dữ liệu thật.
