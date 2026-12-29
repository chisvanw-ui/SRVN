import type { Language, ModuleId } from './types';

export interface GuideStep {
  id: string;
  title: string;
  detail: string;
  tip?: string;
  targetModule?: ModuleId;
  actionLabel?: string;
}

export interface ModuleGuide {
  id: ModuleId;
  audience: string;
  purpose: string;
  quickLabel: string;
  steps: GuideStep[];
}

export interface GlossaryItem {
  term: string;
  meaning: string;
}

const VI_GUIDES: Record<ModuleId, ModuleGuide> = {
  dashboard: {
    id: 'dashboard',
    audience: 'Tất cả nhân viên & Ban quản lý',
    purpose: 'Xem nhanh bức tranh kinh doanh, cảnh báo gấp và chọn ngay việc cần làm hôm nay.',
    quickLabel: 'Bắt đầu nhanh từ Tổng quan',
    steps: [
      {
        id: 'dash-1',
        title: 'Chọn kỳ xem báo cáo',
        detail: 'Dùng nút Q4 2026 hoặc H2 2026 ở góc trên bên phải để xem doanh thu và lợi nhuận theo giai đoạn.',
      },
      {
        id: 'dash-2',
        title: 'Dùng thanh Bắt đầu nhanh',
        detail: 'Nhấn vào 1 trong 4 lối tắt công việc (Khách hàng, Giá cước & AI, Báo giá, Lô hàng) để đi thẳng tới thao tác chính.',
      },
      {
        id: 'dash-3',
        title: 'Kiểm tra mục Cảnh báo cần xử lý',
        detail: 'Ưu tiên xử lý báo giá cần theo dõi lợi nhuận, hóa đơn quá hạn hoặc biểu giá sắp hết hạn trước.',
        tip: 'Nhấn nút hành động cạnh mỗi cảnh báo để mở đúng phân hệ liên quan.',
      },
    ],
  },
  crm: {
    id: 'crm',
    audience: 'Sales & Chăm sóc khách hàng',
    purpose: 'Lưu thông tin doanh nghiệp khách hàng, người liên hệ (PIC), lịch sử trao đổi và hạn mức công nợ.',
    quickLabel: 'Quản lý khách hàng trong 3 bước',
    steps: [
      {
        id: 'crm-1',
        title: 'Tìm hoặc thêm khách hàng mới',
        detail: 'Gõ tên công ty hoặc mã khách ở ô tìm kiếm. Nếu chưa có, bấm Thêm khách hàng để tạo hồ sơ.',
      },
      {
        id: 'crm-2',
        title: 'Cập nhật người liên hệ chính (PIC)',
        detail: 'Điền tên, email, SĐT và số ngày công nợ — dữ liệu này sẽ tự điền khi bạn lập báo giá.',
        tip: 'Thiết lập đúng Payment Terms (Net 15/30) giúp tiết kiệm thời gian ở bước Báo giá.',
      },
      {
        id: 'crm-3',
        title: 'Ghi chú lịch sử chăm sóc',
        detail: 'Ghi lại cuộc gọi, email hoặc ngày hẹn gọi lại để đồng nghiệp cùng nắm tiến độ.',
      },
    ],
  },
  pricing: {
    id: 'pricing',
    audience: 'Nhân viên Pricing & Sales',
    purpose: 'Quản lý kho giá vốn (Cost) trực quan, so sánh hãng tàu và tiếp nhận yêu cầu hỏi giá (RFQ).',
    quickLabel: 'Nhập giá Cost bằng AI hoặc thủ công',
    steps: [
      {
        id: 'pr-1',
        title: 'Tra cứu trên Kho giá trực quan',
        detail: 'Chuyển giữa chế độ Thẻ trực quan và Bảng. Nhìn thanh màu trên đầu thẻ để biết giá còn hạn hay sắp hết hạn.',
      },
      {
        id: 'pr-2',
        title: 'Dán tin nhắn để AI tự bóc tách',
        detail: 'Bấm Phân tích AI, dán tin nhắn Zalo/WhatsApp/Email từ hãng tàu hoặc khách hỏi giá (RFQ). AI sẽ tự tách tuyến, giá cost, phụ phí và local charge.',
        tip: 'Bạn có thể đổ kết quả sang form nhập tay để rà soát trước khi lưu.',
      },
      {
        id: 'pr-3',
        title: 'So sánh nhiều hãng trên cùng tuyến',
        detail: 'Bấm So sánh tuyến trên bất kỳ thẻ giá nào để xếp hạng All-In Cost (USD) từ thấp nhất đến cao nhất.',
      },
      {
        id: 'pr-4',
        title: 'Quản lý hàng đợi RFQ',
        detail: 'Chuyển sang tab RFQ Desk để xem yêu cầu đang chờ giá, đánh dấu Đã báo giá hoặc Chốt RFQ.',
      },
    ],
  },
  quotations: {
    id: 'quotations',
    audience: 'Sales & Quản lý kinh doanh',
    purpose: 'Tạo báo giá chuyên nghiệp theo 4 bước, tự động tính % Profit, xuất PDF/Excel và gửi email cho khách.',
    quickLabel: 'Lập báo giá chuẩn theo 4 bước',
    steps: [
      {
        id: 'qt-1',
        title: 'Bước 1 — Nhập khách hàng, người báo giá, tên hàng & HS Code',
        detail: 'Chọn khách hàng từ CRM (tự điền PIC/Email), chọn người báo giá, điền tên hàng hóa, mã HS và tuyến POL → POD.',
      },
      {
        id: 'qt-2',
        title: 'Bước 2 — Nhập giá cước & xem % Profit tự động',
        detail: 'Chọn nhanh biểu giá từ Kho giá hoặc tự nhập Buy/Sell. Hệ thống tự tính ngay % Gross Profit và % Net Profit theo thời gian thực.',
        tip: 'Có thể bấm nút +10%, +15%, +20% để tính nhanh giá Sell từ giá Buy.',
      },
      {
        id: 'qt-3',
        title: 'Bước 3 — Chọn Local Charge tự động hoặc thủ công',
        detail: 'Chế độ Tự động kéo phí từ biểu giá/bộ phí chuẩn; chuyển sang Thủ công nếu cần thêm/sửa từng dòng phí.',
      },
      {
        id: 'qt-4',
        title: 'Bước 4 — Ghi chú hiệu lực, thanh toán & lưu báo giá',
        detail: 'Kiểm tra ngày hết hạn (Valid), quy định thanh toán, free time và điều khoản loại trừ rồi bấm Hoàn tất & Lưu báo giá.',
      },
    ],
  },
  shipments: {
    id: 'shipments',
    audience: 'Docs, Operations & CS',
    purpose: 'Theo dõi lô hàng từ lúc đặt Booking, Gate-in, khởi hành (ETD) đến khi giao hàng (Delivered) và đóng hồ sơ.',
    quickLabel: 'Theo dõi hành trình lô hàng',
    steps: [
      {
        id: 'sh-1',
        title: 'Tìm lô hàng theo Job / Booking / B/L',
        detail: 'Chọn một lô hàng ở danh sách để xem tuyến đường, số container, seal và thông tin hãng vận tải.',
      },
      {
        id: 'sh-2',
        title: 'Cập nhật trạng thái vận chuyển',
        detail: 'Cập nhật đúng mốc tiến độ thực tế (Booking → Gate-In → Departed → Arrived → Delivered) để toàn đội cùng theo dõi.',
      },
      {
        id: 'sh-3',
        title: 'Đối chiếu chi phí thực tế trước khi đóng lô',
        detail: 'Kiểm tra bảng doanh thu / chi phí phát sinh và đảm bảo đủ chứng từ trước khi chuyển sang bộ phận Kế toán duyệt Profit.',
      },
    ],
  },
  finance: {
    id: 'finance',
    audience: 'Kế toán & Ban giám đốc',
    purpose: 'Quản lý công nợ phải thu (AR), phải trả (AP), đối soát lợi nhuận lô hàng và phê duyệt Profit (Maker-Checker).',
    quickLabel: 'Đối soát công nợ & duyệt Profit',
    steps: [
      {
        id: 'fi-1',
        title: 'Theo dõi hóa đơn AR / AP quá hạn',
        detail: 'Ưu tiên lọc các khoản công nợ quá hạn để nhắc thu hồi kịp thời và giữ dòng tiền ổn định.',
      },
      {
        id: 'fi-2',
        title: 'Rà soát chênh lệch lợi nhuận',
        detail: 'So sánh lợi nhuận ước tính từ báo giá với chi phí thực tế của lô hàng để phát hiện khoản phát sinh bất thường.',
      },
      {
        id: 'fi-3',
        title: 'Phê duyệt Profit theo quy trình Maker-Checker',
        detail: 'Người lập và người duyệt phải tách biệt. Chỉ duyệt khi chứng từ và số liệu đã khớp hoàn toàn.',
      },
    ],
  },
  bi: {
    id: 'bi',
    audience: 'Ban giám đốc & Trưởng phòng',
    purpose: 'Phân tích doanh thu, biên lợi nhuận, sản lượng theo tuyến và tiến độ hoàn thành KPI.',
    quickLabel: 'Đọc báo cáo BI & KPI',
    steps: [
      {
        id: 'bi-1',
        title: 'Xem hiệu suất theo tuyến vận chuyển',
        detail: 'So sánh biên lợi nhuận giữa các tuyến (VNSGN → USLAX, NLRTM, DEHAM...) để tập trung nguồn lực vào tuyến hiệu quả nhất.',
      },
      {
        id: 'bi-2',
        title: 'Theo dõi KPI từng nhân sự / phòng ban',
        detail: 'Rà soát doanh thu và lợi nhuận thực đạt so với mục tiêu quý để hỗ trợ đội kinh doanh kịp thời.',
      },
    ],
  },
  connect: {
    id: 'connect',
    audience: 'Tất cả phòng ban',
    purpose: 'Trao đổi nội bộ gắn liền với mã hồ sơ khách hàng, RFQ, báo giá, lô hàng và giao việc trực tiếp trong khung chat.',
    quickLabel: 'Cộng tác nhanh trên Sunrise Connect',
    steps: [
      {
        id: 'cn-1',
        title: 'Chọn kênh làm việc hoặc nhắn riêng (DM)',
        detail: 'Dùng thanh tìm kiếm ở cột trái để mở kênh phòng ban, kênh theo lô hàng hoặc chat trực tiếp với đồng nghiệp.',
      },
      {
        id: 'cn-2',
        title: 'Đính kèm thẻ hồ sơ nghiệp vụ',
        detail: 'Gắn trực tiếp thẻ Báo giá, Lô hàng hoặc Khách hàng vào tin nhắn để người đọc bấm mở đúng hồ sơ ngay.',
      },
      {
        id: 'cn-3',
        title: 'Mở khung Chi tiết & AI bên phải',
        detail: 'Dùng nút Chi tiết & AI để xem công việc liên quan, trả lời theo chuỗi (Thread) hoặc nhờ Gemini tóm tắt hội thoại.',
      },
    ],
  },
  team: {
    id: 'team',
    audience: 'Tất cả nhân viên',
    purpose: 'Quản lý danh sách công việc, hạn hoàn thành, mức độ ưu tiên và phối hợp giữa các bộ phận.',
    quickLabel: 'Theo dõi & hoàn thành công việc',
    steps: [
      {
        id: 'tm-1',
        title: 'Tạo hoặc nhận công việc mới',
        detail: 'Mỗi công việc cần có người phụ trách, hạn chót (deadline), mức ưu tiên và mã hồ sơ liên quan.',
      },
      {
        id: 'tm-2',
        title: 'Cập nhật trạng thái đúng thực tế',
        detail: 'Chuyển trạng thái từ Chờ xử lý → Đang làm → Hoàn thành để bảng tiến độ tự động cập nhật.',
      },
    ],
  },
  documents: {
    id: 'documents',
    audience: 'Docs, Sales & Kế toán',
    purpose: 'Lưu trữ tập trung B/L, Phiếu Trucking/EIR, Invoice, Packing List, C/O, tờ khai hải quan và báo giá PDF theo quyền truy cập.',
    quickLabel: 'Quản lý kho chứng từ an toàn',
    steps: [
      {
        id: 'doc-1',
        title: 'Tìm theo loại chứng từ hoặc mã lô hàng',
        detail: 'Dùng bộ lọc để nhanh chóng tìm đúng vận đơn, hóa đơn hoặc hợp đồng liên kết.',
      },
      {
        id: 'doc-2',
        title: 'Tải lên phiên bản mới khi có chỉnh sửa',
        detail: 'Giữ lại lịch sử phiên bản để dễ đối chiếu khi phát sinh sửa đổi B/L hoặc chứng từ.',
      },
    ],
  },
  email: {
    id: 'email',
    audience: 'Sales, Pricing & CSKH',
    purpose: 'Quản lý hộp thư khách hàng, chèn nhanh báo giá và phụ phí Trucking, lưu lịch sử trao đổi ngay trong phần mềm.',
    quickLabel: 'Gửi email & báo giá tập trung',
    steps: [
      { id: 'em-1', title: 'Chọn mẫu hoặc chèn từ Báo giá', detail: 'Tự động điền người nhận, tuyến hàng, cước và phụ phí Trucking vào nội dung email.' },
      { id: 'em-2', title: 'Gửi qua SMTP hoặc Gmail/Mail', detail: 'Khi gắn SMTP server email sẽ gửi trực tiếp; nếu chưa cấu hình có thể mở Gmail/Mail ngay.' },
    ],
  },
  ai: {
    id: 'ai',
    audience: 'Tất cả nhân viên',
    purpose: 'Hỏi đáp, tóm tắt số liệu, rà soát rủi ro và soạn thảo nội dung dựa trên dữ liệu thực tế trong hệ thống.',
    quickLabel: 'Sử dụng trợ lý AI hiệu quả',
    steps: [
      {
        id: 'ai-1',
        title: 'Chọn câu hỏi gợi ý hoặc nhập yêu cầu cụ thể',
        detail: 'Ví dụ: “Tóm tắt các lô hàng đang chờ duyệt Profit” hoặc “Liệt kê hóa đơn AR quá hạn”.',
      },
      {
        id: 'ai-2',
        title: 'Luôn kiểm tra lại trước khi thực hiện thao tác',
        detail: 'AI chỉ phân tích và tư vấn — không tự ý duyệt báo giá, sửa booking hay ghi nhận thanh toán.',
      },
    ],
  },
  admin: {
    id: 'admin',
    audience: 'Quản trị viên (Admin)',
    purpose: 'Quản lý tài khoản, phân quyền RBAC, chính sách lợi nhuận, tỷ giá quy đổi và nhật ký bảo mật (Audit Log).',
    quickLabel: 'Thiết lập & bảo mật hệ thống',
    steps: [
      {
        id: 'ad-1',
        title: 'Kiểm tra phân quyền vai trò (RBAC)',
        detail: 'Đảm bảo mỗi nhân viên chỉ thấy đúng phân hệ và thao tác được phép theo bộ phận.',
      },
      {
        id: 'ad-2',
        title: 'Cập nhật tỷ giá & ngưỡng cảnh báo lợi nhuận',
        detail: 'Tỷ giá USD/VND và ngưỡng GP% ảnh hưởng trực tiếp tới màn hình Báo giá và Kho giá.',
      },
      {
        id: 'ad-3',
        title: 'Theo dõi Nhật ký hệ thống (Audit Log)',
        detail: 'Mọi thay đổi quan trọng về giá, báo giá, quyền truy cập và duyệt Profit đều được ghi nhận.',
      },
    ],
  },
  profile: {
    id: 'profile',
    audience: 'Mỗi cá nhân',
    purpose: 'Tùy chỉnh ngôn ngữ, giao diện sáng/tối, chủ đề mặc định hoặc 4 mùa, khả năng tiếp cận và phiên đăng nhập.',
    quickLabel: 'Cá nhân hóa không gian làm việc',
    steps: [
      {
        id: 'pf-1',
        title: 'Chọn giao diện thoải mái cho mắt',
        detail: 'Chọn Mặc định (gọn nhẹ, không hiệu ứng) hoặc 1 trong 4 mùa Việt Nam cùng chế độ Sáng / Tối.',
      },
      {
        id: 'pf-2',
        title: 'Bật hỗ trợ tiếp cận khi cần',
        detail: 'Bạn có thể bật Tương phản cao hoặc Giảm chuyển động để dễ đọc và thao tác hơn.',
      },
    ],
  },
  tracking: {
    id: 'tracking',
    audience: 'Kinh doanh, Chứng từ - Điều độ, Pricing',
    purpose: 'Tra cứu lịch tàu, vị trí tàu AIS và hành trình container/MBL tập trung tại một màn hình duy nhất.',
    quickLabel: 'Kiểm tra lịch tàu hoặc tracking lô hàng',
    steps: [
      { id: 'trk-1', title: 'Tra cứu lịch tàu', detail: 'Nhập POL, POD và hãng tàu để xem ETD/ETA và thời gian vận chuyển dự kiến ngay trong ứng dụng.' },
      { id: 'trk-2', title: 'Tracking Tàu (AIS)', detail: 'Tìm theo tên tàu/IMO/MMSI để xem thông số, tọa độ và các lô hàng nội bộ đang đi trên tàu.' },
      { id: 'trk-3', title: 'Tracking Hàng & Container', detail: 'Nhập số Container/MBL/Booking để khớp ngay dữ liệu nội bộ kèm tra cứu công khai.' },
    ],
  },
};

const EN_GUIDES: Record<ModuleId, ModuleGuide> = {
  dashboard: {
    id: 'dashboard',
    audience: 'All Staff & Executives',
    purpose: 'See a calm overview of business health, urgent alerts, and jump straight into today’s tasks.',
    quickLabel: 'Start fast from the dashboard',
    steps: [
      {
        id: 'dash-1',
        title: 'Choose reporting period',
        detail: 'Toggle Q4 2026 or H2 2026 at the top right to review revenue and margin trends.',
      },
      {
        id: 'dash-2',
        title: 'Use the Quick Start bar',
        detail: 'Click any of the 4 workflow shortcuts (Customers, Pricing & AI, Quotations, Shipments) to begin.',
      },
      {
        id: 'dash-3',
        title: 'Review Action Alerts',
        detail: 'Prioritize margin-watch quotes, overdue AR invoices, and expiring carrier rates first.',
      },
    ],
  },
  crm: {
    id: 'crm',
    audience: 'Sales & Account Managers',
    purpose: 'Keep customer profiles, primary contacts (PIC), credit limits, and follow-up history in one place.',
    quickLabel: 'Manage customers in 3 steps',
    steps: [
      {
        id: 'crm-1',
        title: 'Search or add a customer',
        detail: 'Find existing accounts by name or code, or add a new company record.',
      },
      {
        id: 'crm-2',
        title: 'Keep primary contact & payment terms updated',
        detail: 'These details automatically pre-fill whenever you create a new quotation.',
      },
      {
        id: 'crm-3',
        title: 'Log follow-up notes',
        detail: 'Record calls, emails, and reminders so teammates stay aligned.',
      },
    ],
  },
  pricing: {
    id: 'pricing',
    audience: 'Pricing & Sales Teams',
    purpose: 'Manage visual cost rates, compare carriers side by side, and process RFQs with AI assistance.',
    quickLabel: 'Manage cost rates & AI parsing',
    steps: [
      {
        id: 'pr-1',
        title: 'Browse the visual rate repository',
        detail: 'Switch between visual Cards and Table views. Top color bars highlight expiring rates immediately.',
      },
      {
        id: 'pr-2',
        title: 'Paste carrier quotes or RFQs into AI',
        detail: 'Click AI Parse and paste WhatsApp/Zalo/Email messages to extract lanes, cost rates, surcharges, and local charges.',
      },
      {
        id: 'pr-3',
        title: 'Compare carriers on a lane',
        detail: 'Click Compare Lane on any card to rank All-In Cost (USD) from lowest to highest.',
      },
      {
        id: 'pr-4',
        title: 'Track RFQs to completion',
        detail: 'Open RFQ Desk to monitor Open, Quoted, and Awarded requests.',
      },
    ],
  },
  quotations: {
    id: 'quotations',
    audience: 'Sales & Commercial Managers',
    purpose: 'Create accurate quotations in 4 guided steps with live % Profit, local charges, PDF, and Email output.',
    quickLabel: 'Build a quote in 4 guided steps',
    steps: [
      {
        id: 'qt-1',
        title: 'Step 1 — Client, Quoter, Cargo & HS Code',
        detail: 'Pick the customer and quoter, then fill commodity name, HS Code, and POL → POD lane.',
      },
      {
        id: 'qt-2',
        title: 'Step 2 — Freight Pricing & Live % Profit',
        detail: 'Pull a rate card or enter Buy/Sell lines. % Gross Profit and % Net Profit update automatically.',
      },
      {
        id: 'qt-3',
        title: 'Step 3 — Auto or Manual Local Charges',
        detail: 'Keep Auto mode to pull from tariffs/presets, or switch to Manual to customize every line.',
      },
      {
        id: 'qt-4',
        title: 'Step 4 — Validity, Payment Terms & Notes',
        detail: 'Verify valid-until date, payment terms, free time, and exclusions before saving.',
      },
    ],
  },
  shipments: {
    id: 'shipments',
    audience: 'Docs, Operations & CS',
    purpose: 'Track bookings, containers, ETAs, and operational milestones from booking confirmation to delivery.',
    quickLabel: 'Track shipments end to end',
    steps: [
      { id: 'sh-1', title: 'Select a shipment job', detail: 'Search by Job No, Booking No, or B/L to inspect routing and containers.' },
      { id: 'sh-2', title: 'Update real milestones', detail: 'Advance status accurately (Booking → Gate-In → Departed → Arrived → Delivered).' },
      { id: 'sh-3', title: 'Confirm actual costs', detail: 'Verify charges and documents before handing off to Finance for Profit approval.' },
    ],
  },
  finance: {
    id: 'finance',
    audience: 'Accounting & Executives',
    purpose: 'Track AR/AP invoices, reconcile actual shipment profit, and run Maker-Checker profit approval.',
    quickLabel: 'Reconcile invoices & profit',
    steps: [
      { id: 'fi-1', title: 'Prioritize overdue AR/AP', detail: 'Filter overdue invoices first to protect cash flow.' },
      { id: 'fi-2', title: 'Review profit variance', detail: 'Compare quoted profit against actual job costs before approving.' },
      { id: 'fi-3', title: 'Approve via Maker-Checker', detail: 'Keep preparer and approver separated for strong financial control.' },
    ],
  },
  bi: {
    id: 'bi',
    audience: 'Leadership & Department Heads',
    purpose: 'Analyze trade lane profitability, revenue growth, and team KPI attainment.',
    quickLabel: 'Read BI & KPI reports',
    steps: [
      { id: 'bi-1', title: 'Compare lane profitability', detail: 'Focus commercial effort on trade lanes with the strongest margins.' },
      { id: 'bi-2', title: 'Track team KPI progress', detail: 'Compare live revenue and gross profit against quarterly targets.' },
    ],
  },
  connect: {
    id: 'connect',
    audience: 'All Departments',
    purpose: 'Chat internally with direct links to customers, RFQs, quotations, shipments, and tasks.',
    quickLabel: 'Collaborate inside Sunrise Connect',
    steps: [
      { id: 'cn-1', title: 'Pick a channel or direct message', detail: 'Search channels, linked job threads, or colleagues on the left.' },
      { id: 'cn-2', title: 'Attach business cards', detail: 'Link live quote, shipment, or customer records directly in chat.' },
      { id: 'cn-3', title: 'Use Context & AI drawer', detail: 'Open the right drawer to manage linked tasks, threads, or Gemini summaries.' },
    ],
  },
  team: {
    id: 'team',
    audience: 'All Staff',
    purpose: 'Coordinate tasks with clear owners, due dates, priorities, and linked records.',
    quickLabel: 'Keep tasks moving',
    steps: [
      { id: 'tm-1', title: 'Assign clear ownership & deadline', detail: 'Attach every task to the right record and due date.' },
      { id: 'tm-2', title: 'Update real status', detail: 'Move tasks from Pending → In Progress → Done so dashboards stay accurate.' },
    ],
  },
  documents: {
    id: 'documents',
    audience: 'Docs, Sales & Accounting',
    purpose: 'Store B/Ls, Trucking/EIR slips, invoices, packing lists, C/Os, and quotation PDFs with role-based access.',
    quickLabel: 'Organize shipping documents',
    steps: [
      { id: 'doc-1', title: 'Filter by type or job ref', detail: 'Locate the latest bill of lading or invoice in seconds.' },
      { id: 'doc-2', title: 'Keep version history clean', detail: 'Upload revisions so earlier versions remain traceable.' },
    ],
  },
  email: {
    id: 'email',
    audience: 'Sales, Pricing & CS',
    purpose: 'Manage client correspondence, insert quotations and Trucking surcharges, and track email activity directly inside the app.',
    quickLabel: 'Send quotes & emails in one place',
    steps: [
      { id: 'em-1', title: 'Insert from a Quotation or template', detail: 'Auto-fill recipient, lane, pricing, and Trucking surcharges cleanly.' },
      { id: 'em-2', title: 'Send via SMTP or Gmail/Mail handoff', detail: 'Dispatch directly when SMTP env vars are set, or launch Gmail/Mail app with one click.' },
    ],
  },
  ai: {
    id: 'ai',
    audience: 'All Staff',
    purpose: 'Ask questions, summarize workspace status, and draft communications using real records.',
    quickLabel: 'Work faster with Gemini AI',
    steps: [
      { id: 'ai-1', title: 'Pick a suggested prompt or ask naturally', detail: 'Ask for overdue AR, pending profit approvals, or executive briefs.' },
      { id: 'ai-2', title: 'Review before acting', detail: 'AI advises read-only and never approves quotes or payments automatically.' },
    ],
  },
  admin: {
    id: 'admin',
    audience: 'Administrators',
    purpose: 'Configure users, RBAC roles, exchange rates, margin thresholds, and audit logs.',
    quickLabel: 'Administer roles & settings',
    steps: [
      { id: 'ad-1', title: 'Audit RBAC roles', detail: 'Verify each user only accesses the modules required for their role.' },
      { id: 'ad-2', title: 'Maintain FX & margin rules', detail: 'FX rates and GP% thresholds drive live calculations across the app.' },
      { id: 'ad-3', title: 'Review Audit Logs', detail: 'Track critical pricing, quote, permission, and profit changes.' },
    ],
  },
  profile: {
    id: 'profile',
    audience: 'Personal Settings',
    purpose: 'Switch language, light/dark appearance, Default or 4-season themes, and accessibility options.',
    quickLabel: 'Personalize your workspace',
    steps: [
      { id: 'pf-1', title: 'Pick a comfortable theme', detail: 'Use Default (no effects) or one of the 4 Vietnam seasonal themes.' },
      { id: 'pf-2', title: 'Enable accessibility controls', detail: 'Toggle High Contrast or Reduced Motion whenever needed.' },
    ],
  },
  tracking: {
    id: 'tracking',
    audience: 'Sales, Operations & Pricing',
    purpose: 'Check sailing schedules, vessel AIS positions, and container/B/L cargo milestones in one unified hub.',
    quickLabel: 'Check schedules or track cargo',
    steps: [
      { id: 'trk-1', title: 'Search sailing schedules', detail: 'Enter POL, POD, and optional carrier to view ETD/ETA and transit times directly in-app.' },
      { id: 'trk-2', title: 'Track vessels (AIS)', detail: 'Search by vessel name, IMO, or MMSI to review specs, coordinates, and matched internal jobs.' },
      { id: 'trk-3', title: 'Track cargo & containers', detail: 'Search container, MBL, or booking numbers to match internal milestones and public lookups.' },
    ],
  },
};

export function getModuleGuide(moduleId: ModuleId, lang: Language): ModuleGuide {
  return lang === 'vi' ? VI_GUIDES[moduleId] : EN_GUIDES[moduleId];
}

export function getQuickStartPath(lang: Language): GuideStep[] {
  if (lang === 'vi') {
    return [
      {
        id: 'qs-1',
        title: '01. Tạo hoặc kiểm tra hồ sơ khách hàng',
        detail: 'Vào CRM để đảm bảo có tên công ty, người liên hệ (PIC), email và điều khoản công nợ.',
        targetModule: 'crm',
        actionLabel: 'Mở CRM',
      },
      {
        id: 'qs-2',
        title: '02. Nhập giá Cost hoặc dùng AI bóc tách tin nhắn',
        detail: 'Vào Giá cước & RFQ để lưu giá vốn hãng tàu, so sánh All-In Cost hoặc tiếp nhận RFQ.',
        targetModule: 'pricing',
        actionLabel: 'Mở Kho giá',
      },
      {
        id: 'qs-3',
        title: '03. Lập báo giá theo 4 bước',
        detail: 'Điền thông tin & HS Code → Giá cước (% Profit tự tính) → Local Charge → Hiệu lực & Thanh toán.',
        targetModule: 'quotations',
        actionLabel: 'Mở Báo giá',
      },
      {
        id: 'qs-4',
        title: '04. Chuyển thành Lô hàng & theo dõi vận chuyển',
        detail: 'Sau khi khách chốt báo giá, theo dõi Booking, container và tiến độ giao hàng tại Lô hàng.',
        targetModule: 'shipments',
        actionLabel: 'Mở Lô hàng',
      },
      {
        id: 'qs-5',
        title: '05. Đối soát Profit & quản lý công nợ',
        detail: 'Kiểm tra chi phí thực tế, duyệt Profit theo Maker-Checker và theo dõi hóa đơn AR/AP.',
        targetModule: 'finance',
        actionLabel: 'Mở Tài chính',
      },
    ];
  }
  return [
    {
      id: 'qs-1',
      title: '01. Add or verify customer profile',
      detail: 'Open CRM to ensure company name, contact (PIC), email, and payment terms are set.',
      targetModule: 'crm',
      actionLabel: 'Open CRM',
    },
    {
      id: 'qs-2',
      title: '02. Add Cost rates or parse quotes with AI',
      detail: 'Use Pricing & RFQ to maintain carrier cost rates, compare lanes, and log RFQs.',
      targetModule: 'pricing',
      actionLabel: 'Open Pricing',
    },
    {
      id: 'qs-3',
      title: '03. Create a 4-step Quotation',
      detail: 'Fill client & HS Code → Freight (% Profit auto) → Local Charges → Validity & Payment terms.',
      targetModule: 'quotations',
      actionLabel: 'Open Quotations',
    },
    {
      id: 'qs-4',
      title: '04. Convert to Shipment & track milestones',
      detail: 'Track booking confirmation, containers, departures, and deliveries in Shipments.',
      targetModule: 'shipments',
      actionLabel: 'Open Shipments',
    },
    {
      id: 'qs-5',
      title: '05. Reconcile Profit & AR/AP invoices',
      detail: 'Check actual costs, approve profit (Maker-Checker), and follow up overdue invoices.',
      targetModule: 'finance',
      actionLabel: 'Open Finance',
    },
  ];
}

export function getLogisticsGlossary(lang: Language): GlossaryItem[] {
  if (lang === 'vi') {
    return [
      { term: 'POL / POD', meaning: 'Cảng đi (Port of Loading) / Cảng đến (Port of Discharge), dùng mã chuẩn như VNSGN, USLAX, DEHAM.' },
      { term: 'FCL / LCL', meaning: 'Hàng nguyên container (FCL: 20DC, 40HC...) / Hàng lẻ đóng ghép (LCL tính theo CBM).' },
      { term: 'Cost (Buy) / Sell', meaning: 'Giá vốn mua từ hãng tàu (do Pricing nhập) / Giá bán chào khách (do Sales quyết định).' },
      { term: 'Local Charge', meaning: 'Phụ phí phát sinh tại cảng/sân bay như THC, DOC, SEAL, Telex Release, Handling.' },
      { term: 'GP% & Net%', meaning: 'Tỷ suất lợi nhuận gộp (sau giá vốn) và lợi nhuận ròng (sau hoa hồng & chi phí quản lý).' },
      { term: 'RFQ', meaning: 'Yêu cầu hỏi giá (Request For Quotation) gửi tới bộ phận Pricing để tìm giá tốt nhất.' },
      { term: 'Maker-Checker', meaning: 'Cơ chế kiểm soát: người lập hồ sơ Profit không được tự phê duyệt chính hồ sơ đó.' },
      { term: 'Ctrl+K / Ctrl+Shift+M', meaning: 'Phím tắt tìm kiếm toàn hệ thống và mở nhanh khung tin nhắn nội bộ.' },
    ];
  }
  return [
    { term: 'POL / POD', meaning: 'Port of Loading / Port of Discharge using UN/LOCODE codes like VNSGN, USLAX, DEHAM.' },
    { term: 'FCL / LCL', meaning: 'Full Container Load (20DC, 40HC...) / Less than Container Load (billed per CBM).' },
    { term: 'Cost (Buy) / Sell', meaning: 'Carrier cost rate maintained by Pricing vs. customer sell rate set by Sales.' },
    { term: 'Local Charge', meaning: 'Origin/destination port fees such as THC, DOC, SEAL, Telex, and Handling.' },
    { term: 'GP% & Net%', meaning: 'Gross Profit margin (after cost) and Net Profit margin (after commission & overhead).' },
    { term: 'RFQ', meaning: 'Request For Quotation sent to the Pricing team to source competitive carrier rates.' },
    { term: 'Maker-Checker', meaning: 'Control rule preventing the preparer of a profit record from approving it.' },
    { term: 'Ctrl+K / Ctrl+Shift+M', meaning: 'Shortcuts for global search and toggling the quick chat rail.' },
  ];
}
