import {
  Bot,
  BriefcaseBusiness,
  CheckSquare,
  Container,
  FileText,
  FolderOpen,
  Landmark,
  LayoutDashboard,
  Mail,
  MessagesSquare,
  PieChart,
  Radar,
  Route,
  ShieldCheck,
  Truck,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import type React from 'react';
import type { Language, ModuleId } from './types';

export type HubId = 'commercial' | 'execution' | 'finance' | 'collaboration' | 'settings';

export interface HubModuleMeta {
  id: ModuleId;
  icon: React.ComponentType<{ className?: string }>;
  label: { vi: string; en: string };
  shortLabel: { vi: string; en: string };
  desc: { vi: string; en: string };
}

export interface NavigationHub {
  id: HubId;
  icon: React.ComponentType<{ className?: string }>;
  title: { vi: string; en: string };
  subtitle: { vi: string; en: string };
  accentBg: string;
  accentText: string;
  isSequentialFlow?: boolean;
  modules: HubModuleMeta[];
}

export const HOME_MODULE: HubModuleMeta = {
  id: 'dashboard',
  icon: LayoutDashboard,
  label: { vi: 'Tổng quan', en: 'Overview' },
  shortLabel: { vi: 'Tổng quan', en: 'Home' },
  desc: {
    vi: 'Biểu đồ biến động giá, hiệu suất sale, thị trường & lối tắt nhanh.',
    en: 'Rate trends, sales performance, market share & quick shortcuts.',
  },
};

export const NAVIGATION_HUBS: NavigationHub[] = [
  {
    id: 'commercial',
    icon: BriefcaseBusiness,
    title: { vi: 'Kinh doanh & Khách hàng', en: 'Sales & Customers' },
    subtitle: {
      vi: 'Khách hàng → Giá cước Trucking/Biển → Báo giá → Gửi Email',
      en: 'Clients → Ocean/Trucking Rates → Quotes → Email',
    },
    accentBg: 'bg-blue-50 dark:bg-blue-950/55',
    accentText: 'text-blue-600 dark:text-blue-400',
    isSequentialFlow: true,
    modules: [
      {
        id: 'crm',
        icon: Users,
        label: { vi: 'Khách hàng (CRM)', en: 'Customers' },
        shortLabel: { vi: 'Khách hàng', en: 'Clients' },
        desc: {
          vi: 'Hồ sơ doanh nghiệp, người liên hệ & lịch sử chăm sóc.',
          en: 'Company accounts, PICs & contact logs.',
        },
      },
      {
        id: 'pricing',
        icon: Truck,
        label: { vi: 'Giá cước & Phụ phí', en: 'Rates & Surcharges' },
        shortLabel: { vi: 'Giá cước', en: 'Rates' },
        desc: {
          vi: 'Giá Biển FCL/LCL, Trucking kéo cont & phụ phí VN.',
          en: 'Ocean FCL/LCL, container Trucking & VN surcharges.',
        },
      },
      {
        id: 'quotations',
        icon: FileText,
        label: { vi: 'Báo giá 4 bước', en: 'Quotations' },
        shortLabel: { vi: 'Báo giá', en: 'Quotes' },
        desc: {
          vi: 'Tự tính lợi nhuận, phụ phí Trucking & xuất PDF.',
          en: 'Live margin calc, Trucking fees & PDF export.',
        },
      },
      {
        id: 'email',
        icon: Mail,
        label: { vi: 'Email nội bộ & Khách', en: 'Email Workspace' },
        shortLabel: { vi: 'Email', en: 'Email' },
        desc: {
          vi: 'Hộp thư đến/đi, mẫu báo giá & gửi khách trực tiếp.',
          en: 'Inbox/Sent, quote templates & direct client mail.',
        },
      },
    ],
  },
  {
    id: 'execution',
    icon: Route,
    title: { vi: 'Vận hành & Chứng từ', en: 'Operations & Docs' },
    subtitle: {
      vi: 'Điều phối cont, theo dõi hành trình và hồ sơ lô hàng',
      en: 'Container dispatch, tracking and shipment files',
    },
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/55',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    isSequentialFlow: true,
    modules: [
      {
        id: 'shipments',
        icon: Container,
        label: { vi: 'Lô hàng & Vận tải', en: 'Shipments' },
        shortLabel: { vi: 'Lô hàng', en: 'Shipments' },
        desc: {
          vi: 'Hành trình Biển & Trucking, container & chi phí thực.',
          en: 'Ocean & Trucking milestones, containers & costs.',
        },
      },
      {
        id: 'tracking',
        icon: Radar,
        label: { vi: 'Lịch tàu & Tracking', en: 'Schedules & Tracking' },
        shortLabel: { vi: 'Lịch & Track', en: 'Tracking' },
        desc: {
          vi: 'Tra cứu lịch tàu, vị trí tàu AIS & hành trình container.',
          en: 'Sailing schedules, live vessel AIS & container tracking.',
        },
      },
      {
        id: 'documents',
        icon: FolderOpen,
        label: { vi: 'Kho chứng từ', en: 'Documents' },
        shortLabel: { vi: 'Chứng từ', en: 'Docs' },
        desc: {
          vi: 'B/L, Phiếu Trucking, Hóa đơn, C/O & phiên bản.',
          en: 'B/Ls, Trucking notes, invoices, C/Os & versions.',
        },
      },
    ],
  },
  {
    id: 'finance',
    icon: Wallet,
    title: { vi: 'Tài chính & Phân tích', en: 'Finance & Analytics' },
    subtitle: {
      vi: 'Thu chi công nợ, biểu đồ giá, hiệu suất sale & thị trường',
      en: 'AR/AP invoices, pricing curves, sales & market charts',
    },
    accentBg: 'bg-amber-50 dark:bg-amber-950/55',
    accentText: 'text-amber-600 dark:text-amber-400',
    modules: [
      {
        id: 'finance',
        icon: Landmark,
        label: { vi: 'Công nợ & Duyệt lãi', en: 'Finance & Profit' },
        shortLabel: { vi: 'Tài chính', en: 'Finance' },
        desc: {
          vi: 'Hóa đơn AR/AP, thu tiền & duyệt Profit Maker-Checker.',
          en: 'AR/AP invoices, payments & profit approval.',
        },
      },
      {
        id: 'bi',
        icon: PieChart,
        label: { vi: 'Phân tích Giá & Thị trường', en: 'Pricing & Market BI' },
        shortLabel: { vi: 'Phân tích BI', en: 'Analytics' },
        desc: {
          vi: 'Biểu đồ giá, phụ phí Trucking, KPI Sales & thị phần.',
          en: 'Rate curves, Trucking fees, sales KPIs & share.',
        },
      },
    ],
  },
  {
    id: 'collaboration',
    icon: MessagesSquare,
    title: { vi: 'Phối hợp & Trợ lý AI', en: 'Team & AI' },
    subtitle: {
      vi: 'Trao đổi nhanh, quản lý đầu việc và hỗ trợ soạn thảo AI',
      en: 'Internal messaging, team tasks, and AI drafting',
    },
    accentBg: 'bg-violet-50 dark:bg-violet-950/55',
    accentText: 'text-violet-600 dark:text-violet-400',
    modules: [
      {
        id: 'connect',
        icon: MessagesSquare,
        label: { vi: 'Chat nội bộ', en: 'Team Chat' },
        shortLabel: { vi: 'Chat', en: 'Chat' },
        desc: {
          vi: 'Kênh phòng ban gắn trực tiếp báo giá & lô hàng.',
          en: 'Channels linked to quotes & shipments.',
        },
      },
      {
        id: 'team',
        icon: CheckSquare,
        label: { vi: 'Công việc & Cut-off', en: 'Tasks & Cut-off' },
        shortLabel: { vi: 'Công việc', en: 'Tasks' },
        desc: {
          vi: 'Bảng Kanban giao việc, hạn chót & lịch cut-off vận hành.',
          en: 'Kanban task board, deadlines & operations cut-off calendar.',
        },
      },
      {
        id: 'ai',
        icon: Bot,
        label: { vi: 'Trợ lý AI', en: 'AI Assistant' },
        shortLabel: { vi: 'Trợ lý AI', en: 'AI' },
        desc: {
          vi: 'Phân tích báo giá, rà rủi ro & hỗ trợ email.',
          en: 'Analyze quotes, spot risks & draft replies.',
        },
      },
    ],
  },
  {
    id: 'settings',
    icon: ShieldCheck,
    title: { vi: 'Quản trị & Cá nhân', en: 'Admin & Account' },
    subtitle: {
      vi: 'Phân quyền, tỷ giá ngoại tệ và tùy chỉnh giao diện',
      en: 'Roles, FX rates, and personal preferences',
    },
    accentBg: 'bg-slate-100 dark:bg-slate-800/80',
    accentText: 'text-slate-600 dark:text-slate-300',
    modules: [
      {
        id: 'admin',
        icon: ShieldCheck,
        label: { vi: 'Cài đặt hệ thống', en: 'System Settings' },
        shortLabel: { vi: 'Quản trị', en: 'Admin' },
        desc: {
          vi: 'Tài khoản, quyền hạn, tỷ giá & nhật ký kiểm toán.',
          en: 'Users, RBAC roles, FX rates & audit logs.',
        },
      },
      {
        id: 'profile',
        icon: UserCog,
        label: { vi: 'Tài khoản của tôi', en: 'My Profile' },
        shortLabel: { vi: 'Cá nhân', en: 'Profile' },
        desc: {
          vi: 'Giao diện Sáng/Tối, 4 mùa & phiên đăng nhập.',
          en: 'Themes, seasonal style & active sessions.',
        },
      },
    ],
  },
];

export const WORKSPACE_HUBS = NAVIGATION_HUBS.filter((h) => h.id !== 'settings');
export const SETTINGS_HUB = NAVIGATION_HUBS.find((h) => h.id === 'settings')!;

export function findHubByModule(moduleId: ModuleId): NavigationHub | undefined {
  return NAVIGATION_HUBS.find((hub) => hub.modules.some((m) => m.id === moduleId));
}

export function getHubModuleMeta(moduleId: ModuleId): HubModuleMeta {
  if (moduleId === 'dashboard') return HOME_MODULE;
  for (const hub of NAVIGATION_HUBS) {
    const found = hub.modules.find((m) => m.id === moduleId);
    if (found) return found;
  }
  return HOME_MODULE;
}

export function getHubTitle(hubId: HubId | 'home', lang: Language): string {
  if (hubId === 'home') return HOME_MODULE.label[lang];
  const hub = NAVIGATION_HUBS.find((h) => h.id === hubId);
  return hub ? hub.title[lang] : HOME_MODULE.label[lang];
}
