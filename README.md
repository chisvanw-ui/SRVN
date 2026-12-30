# Sunrise Business OS

Nền tảng Logistics / Freight Forwarding cho Sunrise Việt Nam: CRM, Pricing, Báo giá, Shipment, Finance, BI, chat nội bộ, lịch tàu, tracking và trợ lý AI.

**Hướng hiện hành ngày 30/12/2026: hoàn toàn online, không nối PC.** Candidate tiếp nối nhánh phát triển tại `df6ab69adb41668d930e4b13777f16492d4a8018`, giữ version `0.0.0`. Bản AI Studio tại `https://sunrise-business-os.ai.studio` đã được publish ngày 22/12 từ nhánh main cũ; candidate cloud mới chưa được phát hành hoặc chuyển dữ liệu thật. Xem [hướng dẫn cloud](docs/CLOUD_ONLY_DEPLOYMENT.md).

## Bắt đầu phát triển

Yêu cầu Node.js 24, npm 11 trở lên; Java 25 để chạy Firestore Emulator. Sử dụng npm và `package-lock.json` cho candidate này.

```bash
npm ci
cp .env.example .env
npm run dev
```

Điền cấu hình cần dùng trong `.env`; không đưa secrets vào Git. Firebase client dùng public config hiện có, backend dùng Application Default Credentials. QA login mặc định tắt. Chỉ dùng dữ liệu mẫu trong các fixture kiểm thử cô lập.

## Kiểm tra

```bash
npm run lint
npm test
npx eslint firestore.rules
npm run test:rules
npx playwright install chromium
npm run test:browser
python3 scripts/package-handoff.py
npm run build
npm run test:production
```

`npm test` bỏ qua những ca cần Emulator; `npm run test:rules` chạy riêng các ca đó. Browser fixture tự mở server loopback và chặn request ra ngoài. Xem kết quả đã thực thi và giới hạn trong [QA_CANDIDATE.md](docs/QA_CANDIDATE.md).

## Các tài liệu vận hành

- [Bàn giao kiến trúc](CHATGPT_HANDOFF.md).
- [Mời thành viên và quản lý team](docs/TEAM_ONBOARDING.md).
- [API, Firebase Admin, AI và email](docs/BACKEND_READINESS.md).
- [Firestore v2 và trình tự chuyển đổi](docs/FIRESTORE_V2_ROLLOUT.md).
- [Chạy online với AI Studio, Firebase hiện tại và kho tệp private](docs/CLOUD_ONLY_DEPLOYMENT.md).
- [Các bước kiểm tra trước production](docs/PRODUCTION_PREPARATION.md).

**Không triển khai riêng rules v2 lên dữ liệu legacy.** Workspace chỉ đồng bộ sau khi chuyển đổi được kiểm tra và readiness marker được thiết lập theo runbook. Công cụ migration trong repository chỉ lập kế hoạch offline; không ghi lên Firebase thật.

Admin tạo lời mời riêng theo email, vai trò và quản lý, rồi chủ động chọn gửi email hoặc sao chép liên kết. Người nhận đăng nhập đúng email đã xác minh và nhận quyền trong transaction. Việc tạo lời mời không tự gửi email.

## Gói mã nguồn và production

`scripts/package-handoff.py` tạo lại hai ZIP trong `public/downloads/` từ source hiện tại. Docker build và CI chạy bước này trước Vite build để các nút tải mã nguồn dùng gói mới. Luôn chạy lại bước đóng gói khi lấy source từ Git; không coi ZIP có sẵn từ commit cũ là bản cập nhật tự động.

Dockerfile dùng Node 24, nhiều stage và user không phải root. Kiểm tra môi trường production chạy qua `npm run check:production` và trước `npm start`. Các secret, IAM, SMTP sender, model Gemini, Firebase Enterprise/indexes và tên miền thật cần được xác minh trong môi trường triển khai được duyệt. Tauri `.exe` chưa được build/ký trong candidate này.
