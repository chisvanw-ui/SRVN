# Khôi phục GitHub Actions trước khi phát hành

## Trạng thái đã xác minh

**CI chưa đạt. Chưa xác định được nguyên nhân gốc của lỗi cấp runner.** Không đổi runner/policy hoặc giảm gate để né lỗi, và không kết luận billing/quota chỉ từ một job chưa có runner.

Repository private: `chisvanw-ui/SRVN`; branch `work/srvn-enterprise-readiness`. Snapshot dưới đây thuộc remote commit **b91834d44ed40c31ffc99193dfea47f313deaf77**, không phải commit mirror local. Khi có commit phát hành mới, phải kiểm tra CI đúng SHA mới.

| Bằng chứng GitHub đã đọc | Kết quả |
| --- | --- |
| [Workflow quality.yml](https://api.github.com/repos/chisvanw-ui/SRVN/actions/workflows/quality.yml) | `state: active`, workflow ID `472834392`. |
| [Run 52548672348](https://github.com/chisvanw-ui/SRVN/actions/runs/52548672348) | Event `pull_request`, attempt `1`, `failure`; bắt đầu `2026-12-29T15:07:43Z`, cập nhật cuối `2026-12-29T15:07:51Z`. |
| [Jobs của run](https://api.github.com/repos/chisvanw-ui/SRVN/actions/runs/52548672348/jobs) | `verify` ID `162584945921`: `failure`, `runner_id: 0`, `runner_name: ""`, labels `["ubuntu-latest"]`, `steps: []`; từ `15:07:44Z` đến `15:07:50Z`. |
| Job `container`, ID `162585014183` | `skipped`, `steps: []`; workflow có `needs: verify`. |
| [Check runs của commit](https://api.github.com/repos/chisvanw-ui/SRVN/commits/b91834d44ed40c31ffc99193dfea47f313deaf77/check-runs) | Check `verify` có **1 annotation**; `output.title`, `summary` và `text` đều `null`. |
| Push run `52548665678` cùng SHA | `cancelled`; concurrency hiện dùng cùng group cho push/PR của một branch. Đây là run khác, không thay cho kết quả failure của run PR. |

Chưa có bước checkout, install hoặc test nào chạy trong job thất bại. Thông tin này **không đủ để phân biệt** hạn mức, billing, hạn chế tài khoản, policy Actions hay sự cố điều phối runner. Phải đọc annotation trước khi chọn cách sửa.

## Quyền truy cập hiện còn thiếu

Đã thử các đường đọc sau trong phiên điều tra:

- GitHub connector đọc được run, jobs, check-runs theo commit và trạng thái workflow.
- Endpoint annotation do chính check run trả về: `https://api.github.com/repos/chisvanw-ui/SRVN/check-runs/162584945921/annotations`.
- Connector từ chối endpoint đó, `/actions/runners` và `/actions/permissions` với thông báo: `HTTPError: 400: GitHub Fetch URL is not an allowed public GitHub repository or search endpoint.`
- Đây là **giới hạn endpoint của connector**, không phải annotation lỗi CI và không phải bằng chứng GitHub trả 403 cho chủ tài khoản.
- GitHub CLI có sẵn nhưng `gh auth status --hostname github.com` báo chưa đăng nhập.
- Cloud browser mở đúng [job verify](https://github.com/chisvanw-ui/SRVN/actions/runs/52548672348/job/162584945921) nhưng hiển thị trang 404 cùng nút **Sign in**, tức chưa có phiên đăng nhập để xem repository private.

Chưa đọc được allowance/budget của tài khoản, policy Actions hiện hành hoặc danh sách self-hosted runners. **Chưa thể xác nhận có runner miễn phí sẵn dùng**, và cũng không được nói repository không có self-hosted runner.

Không gọi lại log endpoint cho job chưa có step. Không tạo runner, thay quyền repository, sửa branch protection, công khai source hoặc kích hoạt trả phí trong phiên này.

## Lấy nguyên văn annotation bằng phiên owner đã xác thực

Ưu tiên mở job ở trên bằng phiên GitHub được phép xem repository và đọc phần annotation/error. Nếu tiếp tục qua cloud browser của assistant, dùng luồng đăng nhập bảo mật của trình duyệt; không gửi password/PAT/OTP trong chat.

Hoặc chạy các lệnh **chỉ đọc** sau trong GitHub CLI đã đăng nhập đúng tài khoản. Các lệnh không in token:

```sh
gh auth status --hostname github.com

gh api repos/chisvanw-ui/SRVN/check-runs/162584945921/annotations --jq '.[] | {annotation_level, title, message, path, start_line, end_line}'

gh api repos/chisvanw-ui/SRVN/actions/runs/52548672348/jobs --jq '.jobs[] | {id, name, conclusion, runner_id, runner_name, labels, steps}'

gh api repos/chisvanw-ui/SRVN/actions/permissions

gh api repos/chisvanw-ui/SRVN/actions/runners --jq '{total_count, runners: [.runners[] | {id, name, os, status, busy, labels: [.labels[].name]}]}'
```

Lệnh runners/permissions cần quyền quản trị thích hợp. Nếu trả 403/404 vì credential không đủ quyền, ghi nhận thiếu quyền; không diễn giải thành “không có runner” hoặc “Actions bị tắt”.

Chỉ cần chia sẻ nguyên văn lỗi CI và các trường trạng thái cần thiết. Không cần gửi token đăng nhập, registration token, cookie hoặc thông tin thanh toán.

## Quyết định sau khi có annotation

| Annotation xác nhận | Bước xử lý phù hợp |
| --- | --- |
| Hết included allowance hoặc budget chặn usage | Chủ tài khoản kiểm tra kỳ reset và allowance. Nếu phải giữ chi phí bằng 0, chờ allowance hợp lệ hoặc dùng máy CI riêng đã được phép sử dụng. Không tự tăng budget/thêm phương thức thanh toán. |
| Policy không cho phép Actions/action cụ thể | Chủ repository/tài khoản xem policy áp dụng; chỉ thay workflow nếu xác định được action hoặc pin không phù hợp. Giữ nguyên mục tiêu và kết quả cần đạt của các gate. |
| Tài khoản cần xác minh hoặc bị hạn chế | Chủ tài khoản giải quyết yêu cầu GitHub hiển thị; đổi YAML không thay thế bước đó. |
| Runner unavailable hoặc label không khớp | Xác minh runner và labels thật; self-hosted cần được phép nhận job, online, đủ môi trường và tài nguyên. |
| Sự cố dịch vụ GitHub | Kiểm tra thông báo trạng thái liên quan; thử lại có kiểm soát sau khi dịch vụ phục hồi. |
| Workflow/action resolution lỗi cụ thể | Sửa đúng dòng/pin được annotation chỉ ra rồi chạy lại đủ gate trên SHA mới. |

Đây là bảng quyết định, **không phải kết luận nguyên nhân của run hiện tại**.

Sau khi nguyên nhân và quyền chạy được xử lý, có thể rerun failed jobs của SHA cũ để kiểm tra phục hồi:

```sh
gh run rerun 52548672348 --failed --repo chisvanw-ui/SRVN
```

Không dùng rerun đó làm bằng chứng cho SHA mới hơn. Đợt phát hành phải có workflow của commit phát hành thực sự chạy đủ `verify` rồi `container`, với kết quả thành công và log/step records tương ứng.

## Runner miễn phí hợp lệ cho repository private

Theo [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), standard hosted runners cho private repositories dùng included compute allowance. GitHub Free hiện có allowance **$12/tháng**; Linux x64 chuẩn có rate **$0,006/phút**. Khoảng 2.000 phút là phép quy đổi nếu toàn bộ allowance chỉ dùng loại runner này, không phải quota phút độc lập. Allowance có thể được dùng chung với các usage đủ điều kiện khác và reset theo billing cycle. Không có payment method hợp lệ thì usage bị chặn khi hết allowance. Chưa đọc được tình trạng thực tế của tài khoản `chisvanw-ui`.

**Giữ ubuntu-latest** khi standard hosted compute còn được phép sử dụng. Workflow hiện cần Node 24, Java 25, Firestore Emulator, Chromium/Playwright và Docker.

`ubuntu-slim` không phải nguồn compute miễn phí khác: nó có rate **$0,002/phút**, vẫn dùng allowance. [GitHub-hosted runners reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) mô tả runner này chạy trong container không có đặc quyền, không hỗ trợ Docker-in-Docker và giới hạn job 15 phút. Vì vậy không thay toàn bộ pipeline hiện tại, đặc biệt job Docker, bằng nhãn này.

[Self-hosted runners](https://docs.github.com/en/actions/concepts/runners/self-hosted-runners) không có phí GitHub Actions cho runner, nhưng chủ máy chịu chi phí phần cứng, điện và vận hành. Chỉ sử dụng nếu có máy CI riêng đã tồn tại/được chấp thuận và được kết nối. Không cài runner vào PC production chưa kết nối, không mount secrets sản xuất vào máy chạy CI.

Theo [Adding self-hosted runners](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners), repository cá nhân cần owner để thêm runner; người thao tác phải truy cập được máy. Runner cần đăng ký và hoạt động mới nhận job. Chỉ đổi `runs-on` sau khi xác minh labels/status thật; đổi nhãn khi không có runner chỉ khiến job chờ.

## Kiểm tra workflow đã làm trong phiên này

- Đối chiếu workflow tại remote SHA đang điều tra với bản local.
- YAML baseline đọc được; `verify` có 15 bước, `container` có 2 bước và phụ thuộc `verify`. Candidate bổ sung `npm run test:private-files-browser` và `npm run test:private-files-store-browser`, đưa `verify` lên 17 bước; đây là hồi quy cho tính năng mới và store thật, không phải cách sửa lỗi cấp runner.
- Tất cả `npm run ...` trong workflow có script tương ứng trong `package.json`.
- Ba pin đều resolve tới commit tồn tại trong repository chính thức:
  - [actions/checkout @ 3d3c42e5](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1).
  - [actions/setup-node @ 8fccf151](https://github.com/actions/setup-node/commit/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce).
  - [actions/setup-java @ d1374f8a](https://github.com/actions/setup-java/commit/d1374f8ac74474200d16ef8ecee22c7ae7a51880).
- Giữ `contents: read`, checkout không persist credentials, timeout và concurrency hiện có.
- Không đổi runner label, action pin hoặc policy vì chưa có lỗi tương ứng được chứng minh. Bước browser bổ sung giữ nguyên các gate trước đó.

Các kiểm tra trên không phải actionlint đầy đủ, không chạy hosted job và không chứng minh runner/account đã được khôi phục. Local app tests không thay thế GitHub CI. **Blocker còn lại: lấy annotation bằng phiên có quyền, xử lý đúng nguyên nhân và xác nhận CI PASS trên commit phát hành.**
