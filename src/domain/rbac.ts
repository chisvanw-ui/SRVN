import type { ModuleId, Permission, RoleId, UserAccount } from './types.ts';

export type AccessLevel = 'FULL' | 'WRITE' | 'APPROVE' | 'VIEW' | 'NONE';

export interface RoleMeta {
  vi: string;
  en: string;
  shortLabel: string;
  tier: number;
  descVi: string;
  descEn: string;
  canDoVi: string[];
  restrictedVi: string[];
  canDoEn: string[];
  restrictedEn: string[];
  badgeColor: string;
}

export const ROLE_LABELS: Record<RoleId, RoleMeta> = {
  super_admin: {
    vi: 'Admin (Quản trị hệ thống)',
    en: 'Admin (System)',
    shortLabel: 'Admin',
    tier: 5,
    descVi: 'Toàn quyền cấu hình hệ thống, phân quyền 5 cấp, kiểm toán, sao lưu và vận hành tất cả phân hệ.',
    descEn: 'Full system configuration, 5-tier RBAC governance, audit logs, backups, and all modules.',
    canDoVi: [
      'Quản lý tài khoản & thay đổi vai trò 5 cấp',
      'Cấu hình tỷ giá, ngưỡng biên LN & chính sách Maker-Checker',
      'Truy cập và chỉnh sửa toàn bộ 13 phân hệ',
      'Xem nhật ký kiểm toán & sao lưu toàn hệ thống',
    ],
    restrictedVi: ['Không bị giới hạn (mọi thao tác nhạy cảm đều ghi Audit Log)'],
    canDoEn: [
      'Manage users and assign all 5 core roles',
      'Configure FX rates, margin rules & Maker-Checker policy',
      'Full access across all 13 modules',
      'View immutable audit trail & export backups',
    ],
    restrictedEn: ['No functional restrictions (all sensitive actions are audited)'],
    badgeColor: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60',
  },
  executive_director: {
    vi: 'CEO (Giám đốc điều hành)',
    en: 'CEO (Executive Director)',
    shortLabel: 'CEO',
    tier: 4,
    descVi: 'Giám sát toàn bộ hoạt động kinh doanh, xem BI/Tài chính, phê duyệt lợi nhuận (Maker-Checker) và rà soát báo giá.',
    descEn: 'Oversees all business performance, BI, Finance, approves profit (Maker-Checker), and reviews quotes.',
    canDoVi: [
      'Xem toàn bộ Báo cáo BI, KPI, Tài chính & Nhật ký kiểm toán',
      'Phê duyệt lợi nhuận lô hàng (Maker-Checker: không tự duyệt lô mình phụ trách)',
      'Theo dõi, rà soát, duyệt biên LN báo giá và phân bổ nhân sự vào team Sale Manager',
      'Quản trị khách hàng, vận hành, chứng từ & phát thông báo toàn công ty',
    ],
    restrictedVi: [
      'Không tự sửa cấu hình kỹ thuật hệ thống / nâng quyền RBAC (thuộc Admin)',
      'Không trực tiếp chỉnh sửa bảng giá gốc hãng tàu (thuộc Pricing)',
    ],
    canDoEn: [
      'View company-wide BI, KPIs, Finance & Audit Logs',
      'Approve shipment profit (Maker-Checker: cannot self-approve own jobs)',
      'Monitor/approve quote margins and assign sales reps into Sale Manager teams',
      'Publish company-wide announcements & manage commercial ops',
    ],
    restrictedEn: [
      'Cannot alter system settings or escalate RBAC roles (Admin only)',
      'Cannot overwrite carrier cost rate cards (Pricing only)',
    ],
    badgeColor: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/60',
  },
  sales_manager: {
    vi: 'Sale Manager (Trưởng phòng Kinh doanh)',
    en: 'Sale Manager',
    shortLabel: 'Sale Manager',
    tier: 3,
    descVi: 'Quản lý team Sales được phân bổ, rà soát & duyệt biên lợi nhuận báo giá trong team, chuyển giao khách hàng nội bộ team và theo dõi KPI.',
    descEn: 'Manages assigned sales team, monitors/approves team quote margins, reassigns team accounts, and tracks KPIs.',
    canDoVi: [
      'Xem và quản lý toàn bộ khách hàng, báo giá, lô hàng của bản thân & nhân viên Sales thuộc team',
      'Chuyển người phụ trách khách hàng giữa các thành viên trong team mình',
      'Rà soát, ghi nhận và duyệt biên lợi nhuận báo giá của team',
      'Xem Báo cáo kinh doanh, tiến độ KPI quý & giao việc cho team',
    ],
    restrictedVi: [
      'Không xem hoặc sửa dữ liệu khách hàng / báo giá của team Sale Manager khác',
      'Không sửa Kho giá vốn gốc (Cost) của bộ phận Pricing',
      'Không truy cập Tài chính / Công nợ / Duyệt Profit lô hàng hay Admin',
    ],
    canDoEn: [
      'Manage customers, quotations, and shipments for self and assigned sales team',
      'Reassign customer ownership among members inside own team',
      'Create, review, and monitor team quotation margins',
      'View business reports, quarterly KPI attainment & assign team tasks',
    ],
    restrictedEn: [
      'Cannot view or edit records owned by another Sale Manager team',
      'Cannot modify Pricing cost rate cards',
      'No access to Finance AR/AP, shipment profit approval, or System Admin',
    ],
    badgeColor: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60',
  },
  pricing_ops: {
    vi: 'Pricing (Giá cước & Vận hành)',
    en: 'Pricing',
    shortLabel: 'Pricing',
    tier: 2,
    descVi: 'Quản lý độc quyền kho giá vốn (Cost) hãng tàu, xử lý RFQ bằng AI/thủ công, đặt Booking và cập nhật lô hàng.',
    descEn: 'Owns carrier cost rates, processes RFQs with AI/manual input, manages bookings, and shipment milestones.',
    canDoVi: [
      'Thêm, sửa, xóa Kho giá vốn (Cost) & phụ phí hãng tàu',
      'Dùng AI bóc tách tin nhắn báo giá & xử lý hàng đợi RFQ',
      'Tạo Booking, cập nhật tiến độ lô hàng & tải lên chứng từ B/L, Phiếu Trucking',
      'Xem thông tin khách hàng & báo giá để phối hợp kiểm tra giá',
    ],
    restrictedVi: [
      'Không tự lập giá bán / gửi báo giá thay Sales (Sales quyết định giá Sell)',
      'Không duyệt biên lợi nhuận báo giá hay chiết khấu',
      'Không truy cập Tài chính, Báo cáo BI lãnh đạo hay Admin',
    ],
    canDoEn: [
      'Create, edit, and delete carrier cost rate cards & surcharges',
      'Use AI quote message parser & process RFQ desk',
      'Manage bookings, shipment milestones & shipping documents',
      'Read-only access to CRM & quotations for rate coordination',
    ],
    restrictedEn: [
      'Does not set client sell prices or issue quotations (Sales owns Sell)',
      'Cannot approve quotation margins or discounts',
      'No access to Finance, executive BI, or System Admin',
    ],
    badgeColor: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60',
  },
  sales_executive: {
    vi: 'Sale Executive (Chuyên viên Kinh doanh)',
    en: 'Sale Executive',
    shortLabel: 'Sale Executive',
    tier: 1,
    descVi: 'Chăm sóc khách hàng, tra cứu giá tham khảo, lập báo giá 4 bước và xuất PDF gửi khách, theo dõi lô hàng.',
    descEn: 'Manages customers, views reference cost rates, creates 4-step PDF quotes, and tracks shipment progress.',
    canDoVi: [
      'Thêm và cập nhật thông tin khách hàng, lịch sử chăm sóc',
      'Xem Kho giá vốn (chỉ đọc) để chọn tuyến khi lập báo giá',
      'Tạo báo giá 4 bước, tự tính % Profit & xuất PDF theo template Sunrise',
      'Xem tiến độ lô hàng, chứng từ & trao đổi nội bộ cùng đội nhóm',
    ],
    restrictedVi: [
      'Không chỉnh sửa bảng giá gốc hãng tàu (Pricing)',
      'Không duyệt biên lợi nhuận hay tự chốt duyệt Profit lô hàng',
      'Không truy cập Tài chính / Công nợ, Báo cáo BI toàn công ty hay Admin',
    ],
    canDoEn: [
      'Add and update customer records and follow-up logs',
      'View reference carrier cost rates (read-only)',
      'Build 4-step quotations & export branded Sunrise PDF proposals',
      'Track shipment status, documents & team chat',
    ],
    restrictedEn: [
      'Cannot edit Pricing cost rates',
      'Cannot approve margins or shipment profit',
      'No access to Finance AR/AP, executive BI, or System Admin',
    ],
    badgeColor: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60',
  },
  finance_controller: {
    vi: 'Kế toán trưởng (Bổ trợ)',
    en: 'Finance Controller',
    shortLabel: 'Finance',
    tier: 3,
    descVi: 'Vai trò bổ trợ chuyên trách công nợ AR/AP, thanh toán, đối soát và phê duyệt lợi nhuận lô hàng.',
    descEn: 'Specialized role controlling AR/AP invoices, payments, reconciliation, and profit approvals.',
    canDoVi: [
      'Quản lý hóa đơn phải thu (AR), phải trả (AP) & ghi nhận thanh toán',
      'Phê duyệt lợi nhuận lô hàng (Maker-Checker)',
      'Xem báo cáo BI tài chính & nhật ký kiểm toán',
    ],
    restrictedVi: ['Không chỉnh sửa cấu hình hệ thống (Admin) hay bảng giá vốn Pricing'],
    canDoEn: [
      'Manage AR/AP invoices and record payments',
      'Approve shipment profit (Maker-Checker)',
      'View financial BI & audit logs',
    ],
    restrictedEn: ['Cannot modify System Admin settings or Pricing tariffs'],
    badgeColor: 'text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/60',
  },
};

/** Official 5-tier hierarchy ordered from highest governance authority to frontline */
export const CORE_5_ROLES: RoleId[] = [
  'super_admin',
  'executive_director',
  'sales_manager',
  'pricing_ops',
  'sales_executive',
];

export const ROLE_PERMISSIONS: Record<RoleId, Permission[]> = {
  super_admin: [
    'dashboard:view',
    'crm:view',
    'crm:write',
    'pricing:view',
    'pricing:write',
    'quotation:view',
    'quotation:write',
    'quotation:approve',
    'shipment:view',
    'shipment:write',
    'finance:view',
    'finance:write',
    'profit:approve',
    'bi:view',
    'team:view',
    'team:write',
    'documents:view',
    'documents:write',
    'ai:use',
    'admin:manage',
    'audit:view',
  ],
  executive_director: [
    'dashboard:view',
    'crm:view',
    'crm:write',
    'pricing:view',
    'quotation:view',
    'quotation:write',
    'quotation:approve',
    'shipment:view',
    'shipment:write',
    'finance:view',
    'profit:approve',
    'bi:view',
    'team:view',
    'team:write',
    'documents:view',
    'documents:write',
    'ai:use',
    'audit:view',
  ],
  sales_manager: [
    'dashboard:view',
    'crm:view',
    'crm:write',
    'pricing:view',
    'quotation:view',
    'quotation:write',
    'quotation:approve',
    'shipment:view',
    'bi:view',
    'team:view',
    'team:write',
    'documents:view',
    'documents:write',
    'ai:use',
  ],
  pricing_ops: [
    'dashboard:view',
    'crm:view',
    'pricing:view',
    'pricing:write',
    'quotation:view',
    'shipment:view',
    'shipment:write',
    'team:view',
    'team:write',
    'documents:view',
    'documents:write',
    'ai:use',
  ],
  sales_executive: [
    'dashboard:view',
    'crm:view',
    'crm:write',
    'pricing:view',
    'quotation:view',
    'quotation:write',
    'shipment:view',
    'team:view',
    'team:write',
    'documents:view',
    'documents:write',
    'ai:use',
  ],
  finance_controller: [
    'dashboard:view',
    'crm:view',
    'pricing:view',
    'quotation:view',
    'shipment:view',
    'finance:view',
    'finance:write',
    'profit:approve',
    'bi:view',
    'team:view',
    'documents:view',
    'documents:write',
    'ai:use',
    'audit:view',
  ],
};

/** Module-level access requirements (empty array = accessible to every authenticated role) */
export const MODULE_REQUIRED_PERMISSIONS: Record<ModuleId, Permission[]> = {
  dashboard: ['dashboard:view'],
  crm: ['crm:view'],
  pricing: ['pricing:view'],
  quotations: ['quotation:view'],
  email: [],
  shipments: ['shipment:view'],
  tracking: ['shipment:view', 'pricing:view'],
  documents: ['documents:view'],
  finance: ['finance:view'],
  bi: ['bi:view'],
  connect: [],
  team: ['team:view'],
  ai: ['ai:use'],
  admin: ['admin:manage', 'audit:view'],
  profile: [],
};

export function hasPermission(role: RoleId, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** True when a user holds at least one required permission to open the module */
export function canAccessModule(role: RoleId, moduleId: ModuleId): boolean {
  const required = MODULE_REQUIRED_PERMISSIONS[moduleId];
  if (!required || required.length === 0) return true;
  return required.some((perm) => hasPermission(role, perm));
}

export interface GovernanceMatrixRow {
  moduleId: ModuleId;
  labelVi: string;
  labelEn: string;
  noteVi: string;
  levels: Record<RoleId, AccessLevel>;
}

/** Human-readable governance matrix for Admin Settings & Onboarding */
export const GOVERNANCE_MATRIX_ROWS: GovernanceMatrixRow[] = [
  {
    moduleId: 'dashboard',
    labelVi: 'Trang chủ & Bản đồ khu vực',
    labelEn: 'Home & Hub Launcher',
    noteVi: 'Tất cả vai trò xem lối tắt phù hợp quyền hạn',
    levels: {
      super_admin: 'FULL',
      executive_director: 'VIEW',
      sales_manager: 'VIEW',
      pricing_ops: 'VIEW',
      sales_executive: 'VIEW',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'crm',
    labelVi: 'Khách hàng (CRM)',
    labelEn: 'Customers (CRM)',
    noteVi: 'Sale Manager chỉ xem/quản lý team mình; Sale chỉ xem KH mình; Pricing chỉ xem',
    levels: {
      super_admin: 'FULL',
      executive_director: 'WRITE',
      sales_manager: 'WRITE',
      pricing_ops: 'VIEW',
      sales_executive: 'WRITE',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'pricing',
    labelVi: 'Giá cước vốn & AI đọc tin (RFQ)',
    labelEn: 'Cost Rates & AI RFQ Parser',
    noteVi: 'Chỉ Pricing và Admin được sửa giá vốn gốc',
    levels: {
      super_admin: 'FULL',
      executive_director: 'VIEW',
      sales_manager: 'VIEW',
      pricing_ops: 'WRITE',
      sales_executive: 'VIEW',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'quotations',
    labelVi: 'Báo giá 4 bước & Xuất PDF',
    labelEn: '4-Step Quotations & PDF',
    noteVi: 'Sales lập báo giá cá nhân; Sale Manager rà soát/duyệt báo giá team mình; CEO duyệt toàn công ty',
    levels: {
      super_admin: 'FULL',
      executive_director: 'APPROVE',
      sales_manager: 'APPROVE',
      pricing_ops: 'VIEW',
      sales_executive: 'WRITE',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'shipments',
    labelVi: 'Lô hàng & Booking',
    labelEn: 'Shipments & Bookings',
    noteVi: 'Sale Manager theo dõi lô hàng team mình; Sale xem lô của mình; Pricing/Ops & CEO xem toàn bộ',
    levels: {
      super_admin: 'FULL',
      executive_director: 'WRITE',
      sales_manager: 'VIEW',
      pricing_ops: 'WRITE',
      sales_executive: 'VIEW',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'email',
    labelVi: 'Email công việc & Gửi báo giá',
    labelEn: 'Workspace Email & Quote Mailer',
    noteVi: 'Tất cả thành viên gửi email khách hàng và theo dõi hộp thư',
    levels: {
      super_admin: 'FULL',
      executive_director: 'WRITE',
      sales_manager: 'WRITE',
      pricing_ops: 'WRITE',
      sales_executive: 'WRITE',
      finance_controller: 'WRITE',
    },
  },
  {
    moduleId: 'documents',
    labelVi: 'Kho chứng từ (B/L, Phiếu Trucking, HĐ)',
    labelEn: 'Document Vault',
    noteVi: 'Lưu trữ và chia sẻ chứng từ theo lô hàng',
    levels: {
      super_admin: 'FULL',
      executive_director: 'WRITE',
      sales_manager: 'WRITE',
      pricing_ops: 'WRITE',
      sales_executive: 'WRITE',
      finance_controller: 'WRITE',
    },
  },
  {
    moduleId: 'finance',
    labelVi: 'Tài chính, Công nợ & Duyệt lãi',
    labelEn: 'Finance & Profit Approval',
    noteVi: 'CEO duyệt Maker-Checker; Admin toàn quyền',
    levels: {
      super_admin: 'FULL',
      executive_director: 'APPROVE',
      sales_manager: 'NONE',
      pricing_ops: 'NONE',
      sales_executive: 'NONE',
      finance_controller: 'APPROVE',
    },
  },
  {
    moduleId: 'bi',
    labelVi: 'Báo cáo Kinh doanh & KPI',
    labelEn: 'BI Reports & KPIs',
    noteVi: 'Mở cho Admin, CEO và Sale Manager',
    levels: {
      super_admin: 'FULL',
      executive_director: 'VIEW',
      sales_manager: 'VIEW',
      pricing_ops: 'NONE',
      sales_executive: 'NONE',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'connect',
    labelVi: 'Chat nội bộ & Công việc nhóm',
    labelEn: 'Team Chat & Tasks',
    noteVi: 'Phối hợp liên phòng ban theo hồ sơ nghiệp vụ',
    levels: {
      super_admin: 'FULL',
      executive_director: 'WRITE',
      sales_manager: 'WRITE',
      pricing_ops: 'WRITE',
      sales_executive: 'WRITE',
      finance_controller: 'VIEW',
    },
  },
  {
    moduleId: 'admin',
    labelVi: 'Cài đặt hệ thống & Phân quyền',
    labelEn: 'System Admin & Audit',
    noteVi: 'CEO chỉ xem Nhật ký kiểm toán; Admin toàn quyền',
    levels: {
      super_admin: 'FULL',
      executive_director: 'VIEW',
      sales_manager: 'NONE',
      pricing_ops: 'NONE',
      sales_executive: 'NONE',
      finance_controller: 'VIEW',
    },
  },
];

export const ACCESS_LEVEL_LABELS: Record<AccessLevel, { vi: string; en: string; className: string }> = {
  FULL: { vi: 'Toàn quyền', en: 'Full', className: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60' },
  APPROVE: { vi: 'Duyệt / Xem', en: 'Approve', className: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/60' },
  WRITE: { vi: 'Tạo & Sửa', en: 'Write', className: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60' },
  VIEW: { vi: 'Chỉ xem', en: 'Read-only', className: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800' },
  NONE: { vi: 'Khóa', en: 'Blocked', className: 'text-slate-400 dark:text-slate-600 bg-transparent' },
};

/**
 * Maker-checker enforcement for Shipment Profit Approval:
 * User must hold `profit:approve`, and when maker-checker is enabled, the sales owner cannot approve their own shipment.
 */
export function canApproveShipmentProfit(
  user: Pick<UserAccount, 'id' | 'role'>,
  shipmentSalesOwnerId: string,
  enforceMakerChecker: boolean
): { allowed: boolean; reason?: string } {
  if (!hasPermission(user.role, 'profit:approve')) {
    return { allowed: false, reason: 'Role lacks profit:approve permission' };
  }
  if (enforceMakerChecker && user.id === shipmentSalesOwnerId && user.role !== 'super_admin') {
    return {
      allowed: false,
      reason: 'Maker-checker policy prevents sales owner from self-approving shipment profit',
    };
  }
  return { allowed: true };
}

/* ---------- 4-Tier Commercial Org Hierarchy & Team Scoping ---------- */

export function canAssignManager(actor: Pick<UserAccount, 'role'>): boolean {
  return actor.role === 'super_admin' || actor.role === 'executive_director';
}

export function isValidManagerRole(targetRole: RoleId, managerRole: RoleId): boolean {
  return targetRole === 'sales_executive'
    ? managerRole === 'sales_manager'
    : targetRole === 'sales_manager' && (managerRole === 'executive_director' || managerRole === 'super_admin');
}

export function getSalesManagers(users: UserAccount[]): UserAccount[] {
  return users.filter((u) => u.role === 'sales_manager' && u.status === 'ACTIVE');
}

export function getDirectReportSales(managerId: string, users: UserAccount[]): UserAccount[] {
  return users.filter((u) => u.role === 'sales_executive' && u.managerId === managerId);
}

export function getUnassignedSalesReps(users: UserAccount[]): UserAccount[] {
  const validManagerIds = new Set(getSalesManagers(users).map((m) => m.id));
  return users.filter(
    (u) => u.role === 'sales_executive' && (!u.managerId || !validManagerIds.has(u.managerId))
  );
}

/**
 * Returns 'ALL' when the user has company-wide visibility over commercial records,
 * or the exact list of ownerIds (self + direct reports for sales_manager; self for sales_executive).
 */
export function getManagedSalesTeamIds(
  actor: Pick<UserAccount, 'id' | 'role'>,
  users: UserAccount[]
): string[] | 'ALL' {
  if (
    actor.role === 'super_admin' ||
    actor.role === 'executive_director' ||
    actor.role === 'pricing_ops' ||
    actor.role === 'finance_controller'
  ) {
    return 'ALL';
  }
  if (actor.role === 'sales_manager') {
    const reports = getDirectReportSales(actor.id, users).map((u) => u.id);
    return Array.from(new Set([actor.id, ...reports]));
  }
  return [actor.id];
}

export function canManageSalesRep(
  actor: Pick<UserAccount, 'id' | 'role'>,
  targetUser: Pick<UserAccount, 'id' | 'role' | 'managerId'>
): boolean {
  if (actor.role === 'super_admin' || actor.role === 'executive_director') {
    return targetUser.role === 'sales_executive' || targetUser.role === 'sales_manager';
  }
  if (actor.role === 'sales_manager') {
    return targetUser.id === actor.id || (targetUser.role === 'sales_executive' && targetUser.managerId === actor.id);
  }
  return targetUser.id === actor.id;
}

export function canAccessSalesScopedRecord(
  actor: Pick<UserAccount, 'id' | 'role'>,
  recordOwnerId: string | undefined,
  users: UserAccount[]
): boolean {
  const scope = getManagedSalesTeamIds(actor, users);
  if (scope === 'ALL') return true;
  if (!recordOwnerId) return false;
  return scope.includes(recordOwnerId);
}

export function canReassignCustomerOwner(
  actor: Pick<UserAccount, 'id' | 'role'>,
  currentOwnerId: string,
  newOwnerId: string,
  users: UserAccount[]
): boolean {
  if (actor.role === 'super_admin' || actor.role === 'executive_director') {
    return users.some((u) => u.id === newOwnerId && u.status === 'ACTIVE');
  }
  if (actor.role === 'sales_manager') {
    const scope = getManagedSalesTeamIds(actor, users);
    if (scope === 'ALL') return true;
    return scope.includes(currentOwnerId) && scope.includes(newOwnerId);
  }
  return false;
}

export function getAssignableOwnerOptions(
  actor: Pick<UserAccount, 'id' | 'role'>,
  users: UserAccount[]
): UserAccount[] {
  const active = users.filter((u) => u.status === 'ACTIVE');
  if (actor.role === 'super_admin' || actor.role === 'executive_director') {
    return active.filter((u) =>
      ['sales_executive', 'sales_manager', 'executive_director', 'super_admin'].includes(u.role)
    );
  }
  if (actor.role === 'sales_manager') {
    const scope = getManagedSalesTeamIds(actor, users);
    if (scope === 'ALL') return active;
    return active.filter((u) => scope.includes(u.id));
  }
  return active.filter((u) => u.id === actor.id);
}

export function getSalesScopeLabel(
  actor: Pick<UserAccount, 'id' | 'role'>,
  users: UserAccount[],
  lang: 'vi' | 'en' = 'vi'
): string {
  const scope = getManagedSalesTeamIds(actor, users);
  if (scope === 'ALL') {
    return lang === 'vi' ? 'Phạm vi: Toàn công ty' : 'Scope: Company-wide';
  }
  if (actor.role === 'sales_manager') {
    const count = Math.max(0, scope.length - 1);
    return lang === 'vi'
      ? `Phạm vi: Team của bạn (${count} Sale)`
      : `Scope: Your Team (${count} reps)`;
  }
  return lang === 'vi' ? 'Phạm vi: Cá nhân' : 'Scope: Personal';
}

