# Khôi phục GitHub Actions và kiểm chứng local trước khi phát hành

## 1. Trạng thái hiện hành đã xác minh

**CI GitHub chưa đạt. Nguyên nhân quan sát được là included Actions Compute đã dùng hết 100% và ngân sách Actions trả phí đang chặn usage.** Annotation xác nhận job bị chặn trước khi runner bắt đầu. Đây là nhánh chính đã xác minh; chưa có bằng chứng để loại trừ một billing lock khác cùng tồn tại.

Repository private: `chisvanw-ui/SRVN`; branch `work/srvn-enterprise-readiness`. Bằng chứng dưới đây thuộc remote commit **69b15837df5ff14bbcbadfc6e6071d54d0d5c9ea**, tree `fa5cbf352540ed7de7ddef8f54b47f200d7664a9`. Không dùng SHA mirror local làm SHA GitHub. Khi có commit phát hành mới, phải đối chiếu lại CI và bằng chứng local đúng SHA đó.

| Bằng chứng hiện hành | Kết quả |
| --- | --- |
| [Run 52561613944](https://github.com/chisvanw-ui/SRVN/actions/runs/52561613944) | Event `pull_request`, run number `16`, `failure`, HEAD `69b15837…`. |
| [Job verify 162630029551](https://github.com/chisvanw-ui/SRVN/actions/runs/52561613944/job/162630029551) | `failure`, `runner_id: 0`, `steps: []`; chưa có checkout, install hoặc test. |
| Job `container`, ID `162630112132` | `skipped`; phụ thuộc `verify`. |
| Annotation trong trình duyệt GitHub đã xác thực | Đọc được ngày **30/12/2026 (UTC+7)**; nguyên văn bên dưới. |
| [Billing Overview](https://github.com/settings/billing), phiên owner chỉ đọc ngày 30/12/2026 | GitHub Free; kỳ 01–31/12/2026; included Actions Compute **100% used**. UI hiển thị kỳ reset tiếp theo **“in 2 days”** tại thời điểm đọc. |
| [Budgets](https://github.com/settings/billing/budgets), phiên owner chỉ đọc ngày 30/12/2026 | Ngân sách Actions của account hiển thị **Usage blocked**; usage trả phí đang bị chặn. |

> The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings

Đây là bằng chứng trực tiếp từ giao diện run và trang Billing riêng tư đã đăng nhập, bổ sung cho API `runner_id: 0` và `steps: []`. Không còn dùng kết luận lịch sử “chưa đọc được annotation” hoặc “chưa xác định được nhánh chính” cho trạng thái hiện hành. Bằng chứng không chỉ ra lỗi action pin, mã ứng dụng hoặc nhãn runner; không sửa các phần đó để xử lý lỗi quota/budget.

**Phần còn chưa kiểm chứng:** có billing lock khác hay không, policy Actions và runner hiện có của tài khoản. Không mở Payment information hoặc payment history, không thay đổi cài đặt và không suy diễn khoản nợ hay payment thất bại từ annotation chung. Việc quota reset chưa bảo đảm gỡ mọi loại khóa tài khoản.

## 2. Bước xử lý ở tài khoản GitHub

Đã đọc **Settings → Billing & Licensing → Overview/Budgets** trong phiên owner và xác minh quota/budget ở mục 1. Phương án không phát sinh phí là tiếp tục kiểm chứng local, rồi đối chiếu lại allowance và trạng thái cho phép usage sau kỳ reset mà UI thông báo. Không tự động tăng budget, thêm/đổi phương thức thanh toán, thực hiện thanh toán, đổi gói, công khai repository hoặc thay branch protection.

Theo [Unlocking a locked account](https://docs.github.com/en/billing/how-tos/troubleshooting/locked-account), failed authorization hold cũng có thể chặn GitHub Actions hoặc quyền truy cập free-tier ngay cả khi dùng GitHub Free, không còn phương thức thanh toán hoặc không thấy subscription/số dư. Đây là khả năng cần kiểm tra nếu quota đã reset mà Actions vẫn bị chặn, không phải kết luận về tài khoản hiện tại. Nếu không còn vấn đề nào hiển thị để xử lý nhưng tài khoản vẫn bị khóa, hướng chính thức là chủ tài khoản yêu cầu GitHub Support xem xét billing lock. Không tự gửi yêu cầu Support thay chủ tài khoản khi chưa được chỉ định gửi.

| Trạng thái tài khoản xác minh được | Cách xử lý phù hợp yêu cầu miễn phí |
| --- | --- |
| **Đã xác minh:** included Actions Compute 100% used và ngân sách Actions chặn usage | Tiếp tục kiểm chứng local; sau kỳ reset hiển thị trên UI, đọc lại quota/trạng thái usage rồi kiểm tra CI. Giữ ngân sách trả phí hiện tại; không hứa reset sẽ gỡ mọi blocker. |
| Nếu còn thông báo payment/authorization hold hoặc billing lock sau khi kiểm tra lại | Chủ tài khoản xử lý thông báo chính thức hoặc yêu cầu Support xem xét. Không hứa chờ reset allowance sẽ gỡ billing lock. |
| Nếu quota đã hồi phục nhưng vẫn bị khóa và không thấy vấn đề nào cần xử lý | Ghi lại trạng thái cần thiết và đề nghị Support review theo hướng dẫn GitHub; không suy đoán bằng cách đổi YAML. |
| Annotation mới chỉ ra policy, action resolution hoặc runner label cụ thể | Điều tra bằng chứng mới, sửa đúng phạm vi và giữ nguyên mục tiêu của các gate. |

Sau khi đọc lại thấy included compute khả dụng và tài khoản cho phép Actions chạy, có thể chạy lại failed jobs của SHA đã quan sát để kiểm tra phục hồi:

```sh
gh run rerun 52561613944 --failed --repo chisvanw-ui/SRVN
```

Không dùng kết quả rerun của SHA cũ để chứng minh SHA mới hơn. Trạng thái GitHub CI chỉ được ghi PASS khi chính workflow trên commit cần phát hành chạy đủ `verify` rồi `container`, có kết quả và log/step records tương ứng.

## 3. Phương án miễn phí và giới hạn self-hosted

Các tài liệu GitHub chính thức được đối chiếu ngày 30/12/2026:

- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions): self-hosted runner không tiêu hao included compute usage; storage artifact/cache có allowance và cách tính riêng. Standard hosted runners cho private repository dùng included compute usage, và usage có thể bị chặn khi hết allowance mà không có phương thức thanh toán hợp lệ.
- [Self-hosted runners](https://docs.github.com/en/actions/concepts/runners/self-hosted-runners): compute của runner tự quản miễn phí với GitHub Actions; chủ máy vẫn chịu điện, phần cứng, cập nhật và vận hành.
- [Unlocking a locked account](https://docs.github.com/en/billing/how-tos/troubleshooting/locked-account): billing lock có thể ảnh hưởng cả Actions/free-tier. Tài liệu không bảo đảm self-hosted sẽ hoạt động trong trạng thái tài khoản đang bị chặn.
- [Self-hosted runners reference](https://docs.github.com/en/actions/reference/runners/self-hosted-runners): Windows 10/11 64-bit được hỗ trợ; Docker container actions/service containers cần Linux và Docker. Runner phải hoạt động, đủ tài nguyên và liên lạc được với Actions.

**Không thể hứa đổi `runs-on` sang self-hosted sẽ gỡ lỗi hiện tại.** Cần xác minh quyền nhận job của tài khoản và runner thật. [Adding self-hosted runners](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners) yêu cầu owner đối với repository cá nhân và quyền truy cập máy. Đổi label khi chưa có runner phù hợp chỉ khiến job chờ.

Nếu sau này dùng self-hosted, ưu tiên môi trường CI Linux riêng, checkout commit đã review và quyền tối thiểu. Không đặt runner nhận mã PR trực tiếp cạnh Firebase Admin credentials, SMTP secrets hoặc kho file production. [Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) lưu ý repository private vẫn có rủi ro từ mã workflow/PR được chạy trên máy tự quản. Giữ repository private; không dùng việc công khai mã nguồn như cách chuyển sang hosted compute miễn phí.

## 4. Kiểm chứng local độc lập với hosted Actions

Phương án có thể tiếp tục mà không cần GitHub cấp runner là chạy các lệnh kiểm chứng trên **checkout Linux sạch, riêng biệt**, bằng máy sẵn có. Trên PC Windows có thể chuẩn bị một môi trường Linux/WSL phù hợp, tách khỏi runtime production. Đây là phương án môi trường kiểm thử, chưa phải bằng chứng đã cài hoặc chạy trên PC của chủ dự án.

Điểm vào đã triển khai là `scripts/local-quality-gates.mjs`, qua lệnh `npm run quality:local`. Runner cần Git checkout sạch đã commit; source ZIP đơn lẻ không cung cấp Git provenance. Bộ chạy đối chiếu SHA-256 của toàn workflow và đủ 15 lệnh, dùng checkout riêng cho job verify và container. Bộ kiểm thử runner chạy riêng bằng `npm run test:quality-local` (Linux), không thuộc lệnh Vitest `npm test` hiện hành. Runner:

- Ghi commit/tree SHA, trạng thái checkout, phiên bản công cụ, lệnh, thời gian và exit code từng gate.
- Chạy các bước tương ứng workflow hiện hành bằng Node 24, Java 25, Python 3, Chromium và Docker khi chạy gate container.
- Dừng và báo lỗi rõ khi một bước thất bại; ghi `NOT_RUN` cho bước chưa chạy, không đổi thành PASS hoặc âm thầm bỏ qua.
- Dùng emulator/fixtures trong môi trường thử nghiệm, không nạp credentials hay dữ liệu production; không in secrets vào log.
- Lưu log, báo cáo và checksum artifact tại nơi riêng được phép sử dụng.
- Phân biệt bằng chứng local với GitHub CI: local PASS không đổi annotation, trạng thái check hoặc quyền merge của GitHub.

Ví dụ trên checkout Linux dùng riêng cho kiểm chứng:

```sh
# Chỉ xem kế hoạch, không chạy hoặc tạo output
npm run quality:local -- --plan

# Kiểm thử chính bộ chạy, gồm lỗi/timeout/signal/attribution
npm run test:quality-local

# Thư mục output phải chưa tồn tại và ở ngoài repository
npm run quality:local -- --chromium /duong-dan/chromium --output /tmp/srvn-quality-evidence
```

Chromium phải được cài sẵn cùng thư viện hệ thống. Runner kiểm tra Playwright thực sự mở được trang, ghi rõ đây là thay thế bước setup `playwright install --with-deps`; không tự chạy apt/sudo. `--skip-docker` chỉ phục vụ chẩn đoán, trả `PARTIAL`/exit 2. Gate thất bại trả `LOCAL_FAIL`/exit 1; chỉ đủ tất cả gate mới trả `LOCAL_PASS`/exit 0. Java không đúng 25 hoặc thiếu công cụ vẫn là chưa chạy, không được tính thành PASS.

Báo cáo và log nằm ngoài repository. Môi trường chạy có checkout/HOME riêng, env lọc và process group được quản lý; đây không phải OS sandbox và chỉ dành cho code đã review. Timeout hoặc tín hiệu lặp có cleanup hữu hạn. Nếu descendant tách process group còn giữ pipe, runner trả lỗi/cleanup chưa xác nhận và giữ workspace để kiểm tra; không báo dọn xong giả hoặc treo vô hạn.

Các lệnh nghiệp vụ của `verify` tại remote `69b15837` là:

```sh
npm ci
npm run lint
npm test
npm run lint:rules
npm run test:rules
npx playwright install --with-deps chromium
npm run test:browser
npm run test:store-browser
npm run test:private-files-browser
npm run test:private-files-store-browser
python3 scripts/package-handoff.py
npm run build
npm run test:production
npm run test:runtime
```

Gate `container` chạy sau khi `verify` thành công:

```sh
docker build --tag sunrise-os:ci .
```

Chạy một phần lệnh để chẩn đoán vẫn hữu ích, nhưng không được gọi là kiểm chứng toàn bộ workflow. Đặc biệt, `npm run test:runtime` không thay cho `docker build` hoặc kiểm tra Windows/NTFS/Task Scheduler thật.

## 5. Quyết định và bước tiếp theo

1. Giữ workflow, repository private, quyền `contents: read`, action pins và các gate hiện có.
2. Dùng bộ kiểm chứng local trên checkout đúng SHA khi đủ prerequisite và công bố riêng PASS/FAIL/NOT_RUN cùng log; không gán kết quả này cho hosted run chưa chạy.
3. Giữ ngân sách trả phí hiện tại; sau kỳ reset UI thông báo, đối chiếu lại included Actions Compute và trạng thái usage trước khi thử CI. Nếu vẫn bị chặn, điều tra annotation/trạng thái mới; không tự tạo cam kết chi phí hoặc gửi tin tới Support.
4. Chỉ thiết lập self-hosted sau khi có máy CI được kết nối, môi trường tách biệt và bằng chứng tài khoản được phép nhận job.
5. Triển khai Sunrise trên PC Windows và `https://os.sunrisevnlog.com` vẫn chờ kết nối PC, cấu hình provider hợp lệ và kiểm chứng trên máy thật. Chưa đổi DNS/tunnel, cài task/service hoặc triển khai rules/indexes production chỉ bằng kết quả local.

## 6. Bằng chứng lịch sử tại b91834d — không phải trạng thái hiện hành

Snapshot dưới đây thuộc remote commit **b91834d44ed40c31ffc99193dfea47f313deaf77**. Ở thời điểm đó chưa đọc được annotation; kết luận “chưa xác định nguyên nhân” chỉ áp dụng cho mốc điều tra này.

| Bằng chứng lịch sử GitHub đã đọc | Kết quả |
| --- | --- |
| [Workflow quality.yml](https://api.github.com/repos/chisvanw-ui/SRVN/actions/workflows/quality.yml) | `state: active`, workflow ID `472834392`. |
| [Run 52548672348](https://github.com/chisvanw-ui/SRVN/actions/runs/52548672348) | Event `pull_request`, attempt `1`, `failure`; bắt đầu `2026-12-29T15:07:43Z`, cập nhật cuối `2026-12-29T15:07:51Z`. |
| [Jobs của run lịch sử](https://api.github.com/repos/chisvanw-ui/SRVN/actions/runs/52548672348/jobs) | `verify` ID `162584945921`: `failure`, `runner_id: 0`, `runner_name: ""`, labels `["ubuntu-latest"]`, `steps: []`; từ `15:07:44Z` đến `15:07:50Z`. |
| Job `container`, ID `162585014183` | `skipped`, `steps: []`; workflow có `needs: verify`. |
| [Check runs của b91834d](https://api.github.com/repos/chisvanw-ui/SRVN/commits/b91834d44ed40c31ffc99193dfea47f313deaf77/check-runs) | Check `verify` có 1 annotation; `output.title`, `summary` và `text` đều `null`. |
| Push run `52548665678` cùng SHA | `cancelled`; concurrency dùng cùng group cho push/PR của một branch. Đây là run khác, không thay cho failure của run PR. |

Giới hạn truy cập ở mốc lịch sử:

- Connector đọc được run, jobs, check-runs theo commit và workflow, nhưng từ chối endpoint annotation, `/actions/runners` và `/actions/permissions` với `HTTPError: 400: GitHub Fetch URL is not an allowed public GitHub repository or search endpoint.` Đây là giới hạn endpoint của connector, không phải bằng chứng owner bị GitHub trả 403.
- `gh auth status --hostname github.com` khi đó báo chưa đăng nhập.
- Cloud browser khi đó hiển thị 404 cùng nút Sign in trên repo private. **Giới hạn browser này đã được gỡ ở phiên ngày 30/12/2026**: đã đọc annotation hiện hành trong mục 1.

Không gọi lại log endpoint cho job chưa có step. Muốn đối chiếu qua GitHub CLI đã đăng nhập đúng tài khoản, dùng các lệnh chỉ đọc trên run hiện hành:

```sh
gh auth status --hostname github.com
gh api repos/chisvanw-ui/SRVN/check-runs/162630029551/annotations --jq '.[] | {annotation_level, title, message, path, start_line, end_line}'
gh api repos/chisvanw-ui/SRVN/actions/runs/52561613944/jobs --jq '.jobs[] | {id, name, conclusion, runner_id, runner_name, labels, steps}'
gh api repos/chisvanw-ui/SRVN/actions/permissions
gh api repos/chisvanw-ui/SRVN/actions/runners --jq '{total_count, runners: [.runners[] | {id, name, os, status, busy, labels: [.labels[].name]}]}'
```

Runners/permissions cần quyền quản trị thích hợp. Nếu credential không đủ quyền, ghi nhận thiếu quyền, không diễn giải thành “không có runner” hoặc “Actions bị tắt”. Không chia sẻ token, registration token, cookie, OTP hoặc chi tiết thanh toán qua chat.

## 7. Kiểm tra workflow đã có

- Workflow hiện hành tại `69b15837` có 17 bước `verify`; job `container` có 2 bước và phụ thuộc `verify`. Hai bước browser file đã được bổ sung so với 15 bước ở b91834d để kiểm tra tính năng mới/store thật, không phải để sửa lỗi cấp runner.
- Các `npm run ...` đã được đối chiếu với `package.json` trong lượt kiểm chứng ứng dụng trước đó.
- Ba pin đã được xác minh resolve tới commit trong repository chính thức: [checkout @ 3d3c42e5](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1), [setup-node @ 8fccf151](https://github.com/actions/setup-node/commit/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce), [setup-java @ d1374f8a](https://github.com/actions/setup-java/commit/d1374f8ac74474200d16ef8ecee22c7ae7a51880).
- Giữ `contents: read`, checkout `persist-credentials: false`, timeout và concurrency.

Đây không phải bằng chứng hosted job đã chạy hoặc tài khoản đã được gỡ chặn. **Blocker CI hiện hành đã xác minh là hết included Actions Compute và ngân sách Actions chặn usage; cần kiểm tra lại quyền chạy sau kỳ reset rồi kiểm chứng workflow trên commit phát hành.** Không khẳng định reset gỡ mọi billing lock. Bằng chứng local được theo dõi riêng; việc phát hành online còn phụ thuộc các bước nghiệm thu Windows/provider/backup thực tế.
