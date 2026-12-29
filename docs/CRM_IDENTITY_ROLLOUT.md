# CRM: mã số thuế, chuyển và hoán đổi khách hàng

Tính năng dùng dữ liệu Firestore hiện hữu. Đợt thay đổi này **không chạy migration trên dữ liệu thật, không bật marker và không tự quyết định sale sở hữu một khách hàng trùng**. Công cụ đi kèm chỉ tạo hồ sơ đối soát offline.

## 1. Hành vi và phạm vi

- Khách hàng có mã số thuế được đối chiếu bằng cặp quốc gia + mã đã chuẩn hóa. Tạo mới và đổi mã số thuế được thực hiện bằng transaction backend cùng với giữ chỗ trong registry; kiểm tra trên giao diện chỉ hỗ trợ người dùng.
- Khách hàng chưa có mã số thuế trả trạng thái `UNIDENTIFIED`, giữ chuỗi trống và không có claim duy nhất. Không tự điền mã mẫu. Trạng thái này chưa bảo đảm phát hiện khách hàng trùng.
- Tra cứu trùng trả thông tin tối thiểu. Sale không được nhận mã khách hàng/tên công ty ngoài phạm vi đọc của mình; kết quả không chứa liên hệ, lịch sử, hợp đồng hay số liệu tài chính. Khớp chính xác mã số thuế không cấp quyền đọc toàn bộ khách hàng.
- `TRANSFER` chuyển một khách hàng từ sale A sang sale B. `SWAP` hoán đổi hai khách hàng thuộc A và B trong cùng transaction. Hai bên cần đồng ý; sau đó người quản lý hợp lệ không phải người tạo yêu cầu hoặc bên giao/nhận duyệt theo Maker-Checker. Khi Sale Manager tạo đề nghị cho hai Sales trong team, Giám đốc/Admin độc lập phải duyệt. Người tạo vẫn có thể hủy theo quyền hiện tại, nhưng không được tự duyệt hoặc từ chối ở bước phê duyệt.
- `sales_manager` chỉ thao tác trong team hiện tại; Admin/Giám đốc giữ phạm vi toàn công ty. Vai trò, trạng thái hoạt động, team, quyền Admin và phiên bản bản ghi được đọc lại trên máy chủ. Thay đổi liên quan làm yêu cầu cũ chuyển `STALE`, cần tạo yêu cầu mới.
- Quyền chuyển trực tiếp đã có của người quản lý vẫn được giữ qua API `/reassign`, yêu cầu lý do, phiên bản cloud và đúng phạm vi team. Sale không được tự sửa `ownerId`.
- Chuyển khách hàng chỉ đổi chủ hồ sơ CRM. Không tự chuyển chủ báo giá/lô hàng/hóa đơn đã tồn tại.

| Trạng thái | Ý nghĩa |
| --- | --- |
| `WAITING_CONSENT` | Chờ đủ đồng ý của hai bên giao/nhận. |
| `PENDING_APPROVAL` | Đã đủ đồng ý; chờ quản lý phù hợp duyệt. |
| `APPROVED` | Các thay đổi sở hữu, registry và audit đã commit nguyên tử. |
| `REJECTED` | Một bên hoặc người duyệt từ chối; không đổi chủ khách hàng. |
| `CANCELLED` | Yêu cầu bị hủy theo quyền hiện tại. |
| `STALE` | Dữ liệu/phân quyền đã thay đổi; không áp dụng snapshot cũ. |

## 2. Hợp đồng dữ liệu

Các file chính: `src/domain/customerIdentity.ts`, `src/domain/customerTransfers.ts`, `server/crmService.ts`, `firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`.

| Đường dẫn | Nội dung | Quyền client |
| --- | --- | --- |
| `workspace_records/customer__…` | Hồ sơ CRM đầy đủ trong envelope v2; có `revision`. | Đọc theo owner/team. Sửa stage/activity và trường nghiệp vụ thông thường theo quyền hiện tại. Không tự tạo, đổi mã/quốc gia/chủ sở hữu, tombstone hoặc xóa. |
| `customer_tax_identities/{country__tax}` | `schemaVersion`, khóa chuẩn hóa, `customerId`, `ownerId`, `revision`, server timestamp. | Không đọc/ghi trực tiếp; API tra cứu chính xác. |
| `customer_transfer_requests/{id}` | Các leg tối thiểu, participant/consent/viewer/reviewer, snapshot role/team, trạng thái và revision. | Không đọc/ghi trực tiếp; API chỉ trả view hợp lệ với `allowedActions` tính cho người hiện tại. |
| `customer_commands/{digest}` | Receipt chống thao tác lặp: actor, operation, fingerprint, entity ID, timestamp. | Không đọc/ghi trực tiếp. |
| `settings/customer_identity` | `{schemaVersion: 1, migrationCompleted: true}` sau đối soát được duyệt. | Staff đang hoạt động được get; chỉ backend được ghi. |
| `customers/{id}` | Bộ sưu tập legacy để đối chiếu lịch sử. | Giữ scoped read; đóng mọi ghi trực tiếp kể cả Admin. |

`revision` của registry độc lập với `revision` của workspace. Sửa hoạt động CRM có thể tăng phiên bản workspace mà không đổi identity claim. `expectedRevision` trong từng leg luôn là phiên bản workspace đã được hai bên xem xét; revision của request bảo vệ phản hồi/duyệt đồng thời.

Backend cần đồng thời marker workspace v2 `settings/workspace_sync` và marker identity v1. Thiếu hoặc chưa hoàn tất marker trả `CUSTOMER_IDENTITY_MIGRATION_REQUIRED`; không quay sang ghi trực tiếp để bỏ qua gate.

Index request dùng `viewerIds ARRAY_CONTAINS`, `createdAt DESC`, `__name__ DESC`; biến thể chỉ lấy yêu cầu đang chờ bổ sung `status ASC`. API phân trang ổn định bằng cặp thời gian/ID, không scan toàn bộ yêu cầu. Popup dùng `pendingOnly=true` để lịch sử đã xử lý không che yêu cầu còn chờ. Cursor gắn với bộ lọc, không dùng chéo danh sách. `legs` và `ownerContexts` không lập index vì không dùng để query. Registry đọc bằng document ID, không query `payload.taxCode`.

## 3. Quy tắc chuẩn hóa

1. NFKC để thống nhất ký tự Unicode tương đương, uppercase, bỏ khoảng trắng, dấu chấm và dấu gạch nối định dạng trong mã số thuế.
2. Giữ mọi số 0 đầu và mọi chữ/số của mã chi nhánh. Mã công ty và mã chi nhánh không tự gộp.
3. `Vietnam`, `Việt Nam`, `VN`, `VNM` quy về `VN`. Quốc gia khác cần mã hai chữ cái do người dùng/operator xác nhận; không tự đoán tên quốc gia legacy. Hàm kiểm tra định dạng hai chữ cái, không tra cứu cơ quan đăng ký quốc gia.
4. Mã sau chuẩn hóa gồm 4–32 chữ cái/số ASCII. Chấp nhận mã 10, 12, 13 chữ số nếu đáp ứng định dạng. Đây là quy tắc so khớp, **không kiểm chứng đăng ký pháp lý hay checksum mã số thuế**.
5. Mã trống không được thay bằng `0319000000` hay bất kỳ mã mặc định nào. Khi đối soát lịch sử, các mã mẫu có thể đã được ghi bởi phiên bản cũ cần operator kiểm tra chứng từ; không tự coi một mã cụ thể là giả hoặc tự xóa.

## 4. Đối soát offline trước triển khai

### Dữ liệu đầu vào

Chuẩn bị bản export JSON được kiểm tra, gồm ba mảng bắt buộc:

```ts
{
  records: [
    {
      docId: string,                 // địa chỉ hiện tại, không đổi tên
      schemaVersion: 2,
      kind: "customer",              // có thể kèm các kind workspace hợp lệ khác
      entityId: string,
      payload: { id: string, ownerId: string, taxCode: string, country: string, ... },
      ownerId: string,
      revision: number,
      deleted: boolean,
      visibility: "COMMERCIAL",
      departmentId: "",
      channelId: "",
      readerIds: [],
      financeOnly: false,
      updatedBy: string,
      updatedAt: unknown
    }
  ],
  users: [{ uid: string, ... }],      // cũng nhận id của UserAccount
  legacyCustomers: [{ docId: string, data: { ... } }]
}
```

Không được dùng bản export chỉ chứa scope của một sale để xác nhận duy nhất toàn công ty. `legacyCustomers: []` phải phản ánh việc đã kiểm tra inventory legacy; thiếu mảng sẽ bị từ chối. Không đưa file export chứa dữ liệu khách hàng lên Git hoặc vào `public/downloads`.

Với Node 24:

```bash
node scripts/plan-customer-identity.ts --input /secure/backup.json --output /secure/customer-identity-review.json
```

Script không import Firebase, không đọc credentials và không có đường ghi mạng. File output phải mới và khác file input; input không bị sửa. Stdout chỉ in số lượng, không in thông tin khách hàng. `sourceSha256` gắn báo cáo với đúng byte của bản export.

Kết quả gồm:

- `proposedClaims`: đề xuất cho các khách hàng v2 đang hoạt động có mã duy nhất, đúng đường dẫn/chủ sở hữu và envelope hợp lệ. Chưa có `updatedAt` vì timestamp server chỉ được cấp khi migration đã được duyệt và áp dụng.
- `duplicates`: tất cả tham chiếu trùng khóa, bao gồm trùng giữa workspace và legacy; không tự chọn owner hoặc bản ghi thắng.
- `quarantined`: dữ liệu cần xử lý thủ công, như country chưa rõ, thiếu owner, envelope sai, ID lặp hoặc mọi bản ghi legacy chưa có quyết định ánh xạ/lưu trữ.
- `unidentified`, `tombstones`, `legacyInventory`: inventory riêng để người duyệt có đủ thông tin. Không tạo claim cho mã trống hoặc bản ghi đã đánh dấu xóa.

Exit code `2` nghĩa là còn trùng/quarantine cần rà soát; `1` nghĩa là lỗi đầu vào/thao tác file. `readyForReview: true` chỉ nói báo cáo không phát hiện các vấn đề đã kiểm tra. Script luôn trả `canEnableReadinessMarker: false` và **không thể chứng nhận export đầy đủ, hiện trạng production hoặc cho phép bật gate**.

### Trình tự vận hành

1. Sao lưu dữ liệu thật và inventory legacy có quyền đọc toàn công ty. Ghi lại phiên bản nguồn và người chịu trách nhiệm. Nếu workspace chưa là v2, hoàn tất quy trình `plan-workspace-v2.ts` riêng trước.
2. Chạy planner; đối soát từng duplicate, mã/quốc gia chưa rõ và legacy mapping với chủ nghiệp vụ. Giữ bản gốc; không tự đổi sale, gộp contact hoặc xóa khách hàng. Mọi quyết định sửa dữ liệu cần review riêng.
3. Lên cửa sổ triển khai đồng bộ backend, frontend và rules. Tạm dừng các đường ghi khách hàng của client cũ để không phát sinh claim thiếu/trùng giữa thời điểm export và apply; index request cần sẵn sàng trước khi mở UI.
4. Chuẩn bị và review công cụ apply riêng dùng Admin SDK. Tập thay đổi này **chỉ có planner, chưa có migration apply**. Công cụ apply phải đọc lại revision/owner/identity thực tế trong transaction, không ghi đè dữ liệu thay đổi sau export và không tạo hai claim cùng khóa. Giữ audit/backups và chỉ cấp quyền dịch vụ cần thiết.
5. Đối chiếu toàn bộ hồ sơ đang hoạt động với registry và inventory legacy sau apply. Mọi khách hàng có mã phải có đúng một claim trỏ ngược; mã trống không có claim; không còn key trùng hoặc quyết định legacy chưa xử lý. Một file plan không thay cho bước xác minh này.
6. Chỉ người vận hành có quyền backend, sau review thành công, mới ghi marker identity v1. Không có nút client/Admin tự bật. Giữ gate đóng nếu còn dữ liệu chưa rõ hoặc index chưa sẵn sàng.
7. Kiểm tra nghiệp vụ bằng tài khoản có quyền phù hợp: scoped đọc/ghi, cảnh báo trùng giữa sale, tạo đồng thời cùng MST chỉ một hồ sơ thành công, chuyển một chiều, hoán đổi hai chiều, từ chối/hủy, đổi team trong lúc chờ và stale revision. Kiểm tra popup không làm lộ hồ sơ ngoài scope. Theo dõi lỗi permission/index và audit trước khi mở rộng cho toàn đội.

Nếu rollback, đóng marker identity từ backend để dừng lệnh CRM mới, giữ nguyên claims/requests/audit và bản sao lưu để đối soát. Không rollback rules theo cách mở lại ghi trực tiếp owner/MST của client cũ; điều đó có thể làm mất đảm bảo duy nhất. Các thay đổi nghiệp vụ đã commit cần được xử lý bằng quyết định bù có audit, không phục hồi đè cả workspace từ snapshot cũ.

## 5. API và kiểm thử

API mới dưới `/api/crm/*`, dùng Firebase bearer token và kiểm tra lại tài khoản hoạt động trên server. Các endpoint `/api/connect/*`, `/api/ai/*`, `/api/schedules/*`, `/api/tracking/*`, `/api/email/*` giữ hợp đồng hiện tại.

| Endpoint | Mục đích |
| --- | --- |
| `POST /api/crm/tax-check` | Tra cứu MST chính xác; trả AVAILABLE/DUPLICATE/UNIDENTIFIED. |
| `GET /api/crm/customers/:id/summary` | Snapshot tối thiểu trong scope hiện tại. |
| `POST /api/crm/customers` | Tạo khách hàng và giữ chỗ identity. |
| `PATCH /api/crm/customers/:id/identity` | Sửa MST/quốc gia và thay claim nguyên tử. |
| `POST /api/crm/customers/:id/reassign` | Quản lý chuyển trực tiếp trong scope, có lý do. |
| `GET /api/crm/requests` | Danh sách có phân trang theo người được phép xem; `pendingOnly=true` cho các yêu cầu còn chờ. |
| `POST /api/crm/requests` | Tạo TRANSFER/SWAP từ snapshot cloud đã xác nhận. |
| `POST /api/crm/requests/:id/respond` | Đồng ý/từ chối/hủy theo allowedActions. |
| `POST /api/crm/requests/:id/approve` | Duyệt hoặc từ chối sau đồng thuận, kiểm tra lại toàn bộ revision và scope. |

Lệnh ghi dùng `idempotencyKey`; phản hồi yêu cầu dùng `expectedRevision`, còn SWAP mang phiên bản của cả hai khách hàng. Từ chối/hủy cần lý do 3–1000 ký tự; server lưu `decisionReason` trong yêu cầu và audit. Không gửi nguyên object khách hàng để đổi owner. API tự tính các quyền, summary và chủ sở hữu từ dữ liệu thật; không tin role, owner name hoặc quyết định approval từ client.

Các lệnh kiểm tra trước phát hành:

```bash
npm run lint
npm test
npm run build
npx eslint firestore.rules
npm run test:rules
```

Rules emulator kiểm tra chặn client tạo/đổi MST/chủ sở hữu/tombstone, đóng legacy bypass, quyền registry/request/receipt, marker server-only và vẫn cho phép stage/activity đúng scope. Unit tests kiểm tra chuẩn hóa, giữ số 0/mã chi nhánh, trùng xuyên sale, legacy quarantine, planner không ghi DB/không ghi đè input và CLI chỉ xuất báo cáo mới. Các test transaction backend kiểm tra trạng thái, quyền, race và tính nguyên tử của transfer/swap.
