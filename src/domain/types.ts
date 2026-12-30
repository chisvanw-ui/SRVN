export type Language = 'vi' | 'en';
export type ThemeMode = 'light' | 'dark';
export type SeasonMode = 'default' | 'auto' | 'spring' | 'summer' | 'autumn' | 'winter';
export type ResolvedSeason = 'default' | 'spring' | 'summer' | 'autumn' | 'winter';
export type CurrencyCode = 'USD' | 'VND' | 'EUR' | 'CNY' | 'SGD' | 'JPY';
export type TransportMode = 'OCEAN_FCL' | 'OCEAN_LCL' | 'TRUCKING' | 'INLAND';
export type ContainerType = '20DC' | '40DC' | '40HC' | '45HC' | '20RF' | '40RF';

export type ModuleId =
  | 'dashboard'
  | 'crm'
  | 'email'
  | 'pricing'
  | 'quotations'
  | 'shipments'
  | 'tracking'
  | 'finance'
  | 'bi'
  | 'team'
  | 'connect'
  | 'documents'
  | 'ai'
  | 'admin'
  | 'profile';

export type RoleId =
  | 'super_admin'
  | 'executive_director'
  | 'sales_manager'
  | 'sales_executive'
  | 'pricing_ops'
  | 'finance_controller';

export type Permission =
  | 'dashboard:view'
  | 'crm:view'
  | 'crm:write'
  | 'pricing:view'
  | 'pricing:write'
  | 'quotation:view'
  | 'quotation:write'
  | 'quotation:approve'
  | 'shipment:view'
  | 'shipment:write'
  | 'finance:view'
  | 'finance:write'
  | 'profit:approve'
  | 'bi:view'
  | 'team:view'
  | 'team:write'
  | 'documents:view'
  | 'documents:write'
  | 'ai:use'
  | 'admin:manage'
  | 'audit:view';

export interface Department {
  id: string;
  code: string;
  name: string;
  headUserId: string;
  memberCount: number;
  monthlyTargetUsd: number;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: RoleId;
  departmentId: string;
  managerId?: string;
  title: string;
  avatarUrl?: string;
  phone: string;
  status: 'ACTIVE' | 'LOCKED' | 'INVITED';
  commissionRate: number; // e.g., 0.08 = 8% of Gross Profit
  lastLoginAt: string;
  mfaEnabled: boolean;
}

export interface ActiveSession {
  id: string;
  userId: string;
  device: string;
  ip: string;
  location: string;
  startedAt: string;
  current: boolean;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  role: RoleId;
  module: ModuleId | 'auth';
  action: string;
  entityId?: string;
  summary: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  ipAddress: string;
}

export type CustomerSegment = 'VIP' | 'ENTERPRISE' | 'GROWTH' | 'SMB';
export type LeadStage = 'NEW' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';

export interface CustomerContact {
  id: string;
  name: string;
  role: string;
  email: string;
  phone: string;
  primary: boolean;
}

export interface CustomerActivity {
  id: string;
  date: string;
  type: 'CALL' | 'EMAIL' | 'MEETING' | 'FOLLOW_UP' | 'CONTRACT';
  authorName: string;
  summary: string;
  nextFollowUpDate?: string;
}

export interface CustomerContract {
  id: string;
  contractNo: string;
  validFrom: string;
  validTo: string;
  creditLimitUsd: number;
  paymentTermDays: number;
  status: 'ACTIVE' | 'EXPIRING' | 'EXPIRED';
}

export interface Customer {
  id: string;
  code: string;
  companyName: string;
  taxCode: string;
  industry: string;
  country: string;
  city: string;
  segment: CustomerSegment;
  stage: LeadStage;
  isLead: boolean;
  ownerId: string;
  ownerName: string;
  creditLimitUsd: number;
  paymentTermDays: number;
  estimatedAnnualRevenueUsd: number;
  contacts: CustomerContact[];
  activities: CustomerActivity[];
  contracts: CustomerContract[];
  createdAt: string;
  nextFollowUpDate?: string;
}

export interface Carrier {
  id: string;
  code: string;
  name: string;
  type: 'OCEAN' | 'TRUCKING';
  scac: string;
  onTimeRate: number; // percentage 0-100
  rating: number; // 1-5
  contactEmail: string;
}

export interface SurchargeItem {
  code: string;
  name: string;
  basis: 'PER_CONTAINER' | 'PER_BL' | 'PER_CBM' | 'PER_KG' | 'FLAT';
  currency: CurrencyCode;
  buyAmount: number;
  sellAmount?: number;
}

export interface FreightRate {
  id: string;
  code: string;
  mode: TransportMode;
  carrierId: string;
  carrierName: string;
  pol: string; // Port/Airport of Loading
  pod: string; // Port/Airport of Discharge
  containerType?: ContainerType;
  transitDays: number;
  frequency: string;
  currency: CurrencyCode;
  baseBuyRate: number;
  baseSellRate?: number;
  surcharges: SurchargeItem[];
  localCharges: SurchargeItem[];
  validFrom: string;
  validTo: string;
  freeTimeDemDet: string;
  notes?: string;
}

export interface RfqRequest {
  id: string;
  rfqNo: string;
  customerId: string;
  customerName: string;
  mode: TransportMode;
  pol: string;
  pod: string;
  volumeSummary: string;
  targetPriceUsd: number;
  deadline: string;
  assignedPricingUser: string;
  status: 'OPEN' | 'QUOTED' | 'AWARDED' | 'CLOSED';
  createdAt: string;
}

export interface QuotationChargeLine {
  id: string;
  code: string;
  description: string;
  basis: 'PER_CONTAINER' | 'PER_BL' | 'PER_CBM' | 'PER_KG' | 'FLAT';
  quantity: number;
  currency: CurrencyCode;
  unitBuy: number;
  unitSell: number;
  category?: 'FREIGHT' | 'LOCAL';
}

export interface QuotationContainerMix {
  type: ContainerType;
  quantity: number;
}

export interface QuotationRouteOption {
  id: string;
  label: string;
  carrierName: string;
  pol: string;
  pod: string;
  transitDays: number;
  freeTime: string;
  containers: QuotationContainerMix[];
  chargeableWeightKg?: number;
  volumeCbm?: number;
  lines: QuotationChargeLine[];
  selected?: boolean;
}

export interface QuotationVersionSnapshot {
  version: number;
  savedAt: string;
  savedBy: string;
  changeNote: string;
  totalSellUsd: number;
  grossProfitUsd: number;
  netProfitUsd: number;
}

export type QuotationStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'SENT'
  | 'WON'
  | 'LOST'
  | 'REJECTED';

export interface Quotation {
  id: string;
  quoteNo: string;
  version: number;
  customerId: string;
  customerName: string;
  customerContactName?: string;
  customerEmail?: string;
  customerPhone?: string;
  mode: TransportMode;
  incoterm: 'FOB' | 'CIF' | 'EXW' | 'DDP' | 'CFR' | 'FCA';
  commodity: string;
  hsCode?: string;
  salesOwnerId: string;
  salesOwnerName: string;
  salesOwnerEmail?: string;
  salesOwnerPhone?: string;
  commissionRate: number; // e.g., 0.08
  discountType: 'PERCENT' | 'FIXED_USD';
  discountValue: number;
  overheadUsd: number;
  localChargeMode?: 'AUTO' | 'MANUAL';
  validUntil: string;
  validityNote?: string;
  paymentTerms?: string;
  notes?: string;
  status: QuotationStatus;
  options: QuotationRouteOption[];
  selectedOptionId: string;
  versions: QuotationVersionSnapshot[];
  approvalNote?: string;
  approvedBy?: string;
  approvedAt?: string;
  managerReviewedBy?: string;
  managerReviewedAt?: string;
  managerWatchNote?: string;
  convertedShipmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export type ShipmentStatus =
  | 'BOOKING_REQUESTED'
  | 'CONFIRMED'
  | 'GATE_IN'
  | 'DEPARTED'
  | 'IN_TRANSIT'
  | 'ARRIVED'
  | 'CUSTOMS_CLEARANCE'
  | 'DELIVERED'
  | 'CLOSED';

export interface ContainerRecord {
  id: string;
  containerNo: string;
  sealNo: string;
  type: ContainerType;
  grossWeightKg: number;
  vgmKg: number;
  volumeCbm: number;
}

export interface ShipmentMilestone {
  id: string;
  stage: ShipmentStatus;
  label: string;
  plannedDate: string;
  actualDate?: string;
  location: string;
  completed: boolean;
  notes?: string;
}

export interface ShipmentCostLine {
  id: string;
  category: 'FREIGHT' | 'SURCHARGE' | 'LOCAL' | 'CUSTOMS' | 'TRUCKING' | 'OTHER';
  description: string;
  vendorOrCustomer: string;
  currency: CurrencyCode;
  quotedBuy: number;
  actualBuy: number;
  quotedSell: number;
  actualSell: number;
}

export interface Shipment {
  id: string;
  jobNo: string;
  bookingNo: string;
  mblOrMawb: string;
  hblOrHawb: string;
  idempotencyKey: string;
  sourceQuoteId?: string;
  sourceQuoteNo?: string;
  customerId: string;
  customerName: string;
  salesOwnerId: string;
  salesOwnerName: string;
  opsOwnerName: string;
  mode: TransportMode;
  incoterm: string;
  carrierName: string;
  vesselOrFlight: string;
  voyageNo: string;
  pol: string;
  pod: string;
  etd: string;
  eta: string;
  atd?: string;
  ata?: string;
  status: ShipmentStatus;
  containers: ContainerRecord[];
  teu: number;
  chargeableWeightKg: number;
  volumeCbm: number;
  costLines: ShipmentCostLine[];
  commissionRate: number;
  /** Internal overhead snapshot in USD; absent on historical shipments means 0. */
  overheadUsd?: number;
  profitApproved: boolean;
  profitApprovedBy?: string;
  profitApprovedAt?: string;
  milestones: ShipmentMilestone[];
  createdAt: string;
}

export type InvoiceType = 'AR' | 'AP';
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export interface PaymentRecord {
  id: string;
  date: string;
  amountUsd: number;
  method: 'WIRE_TRANSFER' | 'LC' | 'CHECK' | 'CASH';
  referenceNo: string;
  recordedBy: string;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  type: InvoiceType;
  shipmentId: string;
  shipmentJobNo: string;
  counterpartyName: string;
  currency: CurrencyCode;
  amountOriginal: number;
  amountUsd: number;
  paidUsd: number;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  payments: PaymentRecord[];
}

export type ChatTaskCategory =
  | 'GENERAL'
  | 'PRICING_REQUEST'
  | 'BOOKING_REQUEST'
  | 'DOCUMENT_REQUEST'
  | 'COST_RECONCILIATION'
  | 'SUPPORT'
  | 'APPROVAL_REQUEST';

export interface TeamTask {
  id: string;
  title: string;
  description: string;
  assigneeId: string;
  assigneeName: string;
  departmentId: string;
  linkedEntity?: string;
  taskType?: ChatTaskCategory;
  sourceThreadId?: string;
  sourceMessageId?: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
  dueDate: string;
}

export type ChatLinkedEntityType =
  | 'CUSTOMER'
  | 'RFQ'
  | 'RATE'
  | 'QUOTATION'
  | 'BOOKING'
  | 'SHIPMENT'
  | 'PROFIT_APPROVAL'
  | 'TASK'
  | 'DOCUMENT'
  | 'INVOICE';

export interface ChatLinkedRef {
  type: ChatLinkedEntityType;
  entityId?: string;
  label: string;
  module: ModuleId;
}

export type ChatChannelKind =
  | 'COMPANY'
  | 'DEPARTMENT'
  | 'PROJECT'
  | 'GROUP'
  | 'DM'
  | 'CUSTOMER'
  | 'RFQ'
  | 'QUOTATION'
  | 'BOOKING'
  | 'SHIPMENT'
  | 'PROFIT_APPROVAL';

export interface ChatThreadMeta {
  id: string;
  type: 'CHANNEL' | 'DM';
  channelKind?: ChatChannelKind;
  name: string;
  description?: string;
  companyId?: string;
  departmentId?: string;
  visibility?: 'PUBLIC' | 'PRIVATE';
  participantIds?: string[];
  adminIds?: string[];
  linkedEntityType?: ChatLinkedEntityType;
  linkedEntityId?: string;
  linkedCode?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface ChatMessageEditRecord {
  editedAt: string;
  editedBy: string;
  previousText: string;
}

export interface PrivateFileReceipt {
  fileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  uploadedAt: string;
}

export interface ChatAttachment {
  id: string;
  documentId?: string;
  fileName: string;
  mimeType: string;
  fileSizeKb: number;
  category: DocumentCategory;
  accessLevel: DocumentRecord['accessLevel'];
  uploadStatus: 'UPLOADING' | 'UPLOADED' | 'FAILED';
  fileId?: string;
  sizeBytes?: number;
  checksumSha256?: string;
  uploadedAt?: string;
  retentionPolicyDays?: number;
  previewSnippet?: string;
  localDataBase64?: string;
}

export interface ChatMessage {
  id: string;
  clientMessageId?: string;
  channel: string;
  parentMessageId?: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  timestamp: string;
  replyToId?: string;
  replyPreview?: string;
  mentions?: string[];
  important?: boolean;
  editedAt?: string;
  editHistory?: ChatMessageEditRecord[];
  deletedAt?: string;
  deletedBy?: string;
  deliveryStatus?: 'SENDING' | 'SENT' | 'FAILED';
  readBy?: Record<string, string>;
  linkedRef?: ChatLinkedRef;
  attachments?: ChatAttachment[];
  pinned?: boolean;
  reactions?: Record<string, string[]>;
}

export interface NotificationPreferences {
  doNotDisturb: boolean;
  mutedThreads: string[];
  mentionsOnlyThreads: string[];
  readReceiptsEnabled: boolean;
}

export type NotificationCategory =
  | 'NEW_MESSAGE'
  | 'MENTION'
  | 'NEW_TASK'
  | 'PRICING_REPLY'
  | 'QUOTE_WON'
  | 'BOOKING_CONFIRMED'
  | 'SHIPMENT_STATUS'
  | 'PROFIT_PENDING'
  | 'MISSING_DOCUMENT'
  | 'OVERDUE_TASK'
  | 'SYSTEM';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  module: ModuleId;
  category?: NotificationCategory;
  threadId?: string;
  severity: 'INFO' | 'WARNING' | 'ALERT' | 'SUCCESS';
  timestamp: string;
  read: boolean;
}

export interface CalendarEvent {
  id: string;
  date: string;
  time: string;
  title: string;
  category: 'ETD_CUTOFF' | 'CUSTOMER_MEETING' | 'FINANCE_CLOSING' | 'INTERNAL';
  ownerName: string;
}

export type DocumentCategory =
  | 'BILL_OF_LADING'
  | 'AIR_WAYBILL'
  | 'COMMERCIAL_INVOICE'
  | 'PACKING_LIST'
  | 'CERT_OF_ORIGIN'
  | 'CUSTOMS_DECLARATION'
  | 'QUOTATION_PDF'
  | 'CONTRACT';

export interface DocumentVersion {
  version: number;
  uploadedAt: string;
  uploadedBy: string;
  fileSizeKb: number;
  checksumSha256: string;
  notes: string;
  fileId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface DocumentRecord {
  id: string;
  name: string;
  category: DocumentCategory;
  linkedType: 'SHIPMENT' | 'QUOTATION' | 'CUSTOMER' | 'INTERNAL';
  linkedRef: string;
  accessLevel: 'PUBLIC_TEAM' | 'DEPARTMENT' | 'FINANCE_ONLY' | 'CONFIDENTIAL';
  mimeType: string;
  currentVersion: number;
  versions: DocumentVersion[];
  contentPreview?: string;
  createdAt: string;
}

export interface PortMaster {
  code: string;
  name: string;
  country: string;
  type: 'SEA' | 'TRUCKING' | 'INLAND';
}

export interface KpiTarget {
  id: string;
  period: string; // e.g., '2026-Q4'
  ownerName: string;
  departmentName: string;
  revenueTargetUsd: number;
  profitTargetUsd: number;
  teuTarget: number;
}

export interface CompanySettings {
  companyName: string;
  legalName: string;
  taxCode: string;
  headquarters: string;
  baseCurrency: CurrencyCode;
  displayCurrency: CurrencyCode;
  minMarginApprovalPct: number;
  maxDiscountNoApprovalPct: number;
  enforceMakerCheckerProfit: boolean;
  exchangeRatesToUsd: Record<CurrencyCode, number>; // 1 unit of Currency -> USD (for VND: 1/25400)
  usdToCurrency: Record<CurrencyCode, number>; // 1 USD -> Currency
}

export type EmailFolder = 'INBOX' | 'SENT' | 'DRAFT' | 'ARCHIVED';

export interface WorkspaceEmailMessage {
  id: string;
  folder: EmailFolder;
  subject: string;
  fromName: string;
  fromEmail: string;
  to: string[];
  cc?: string[];
  body: string;
  createdAt: string;
  isRead: boolean;
  isStarred: boolean;
  category: 'QUOTATION' | 'PRICING' | 'OPERATIONS' | 'CUSTOMER' | 'INTERNAL';
  linkedQuoteId?: string;
  linkedCustomerId?: string;
  linkedShipmentId?: string;
  deliveryMode?: 'SMTP' | 'DRAFT' | 'MAILTO_FALLBACK' | 'INBOUND';
  smtpMessageId?: string;
}

export interface EmailComposeSeed {
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
  category?: WorkspaceEmailMessage['category'];
  linkedQuoteId?: string;
  linkedCustomerId?: string;
  linkedShipmentId?: string;
}

export interface BusinessOsState {
  currentUserId: string;
  isAuthenticated: boolean;
  sessionToken: string | null;
  company: CompanySettings;
  departments: Department[];
  users: UserAccount[];
  sessions: ActiveSession[];
  auditLogs: AuditLog[];
  customers: Customer[];
  carriers: Carrier[];
  rates: FreightRate[];
  rfqs: RfqRequest[];
  quotations: Quotation[];
  shipments: Shipment[];
  invoices: Invoice[];
  tasks: TeamTask[];
  chatThreads?: ChatThreadMeta[];
  chatMessages: ChatMessage[];
  chatReadAt?: Record<string, string>;
  notificationPrefs?: NotificationPreferences;
  notifications: NotificationItem[];
  calendarEvents: CalendarEvent[];
  documents: DocumentRecord[];
  ports: PortMaster[];
  kpiTargets: KpiTarget[];
  emails?: WorkspaceEmailMessage[];
}
