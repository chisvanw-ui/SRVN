import { hasPermission } from './rbac.ts';
import { calculateQuotationOptionFinancials, calculateShipmentReconciliation } from './logisticsEngine.ts';
import type {
  BusinessOsState,
  ChatAttachment,
  ChatLinkedEntityType,
  ChatLinkedRef,
  ChatMessage,
  ChatThreadMeta,
  TeamTask,
  UserAccount,
} from './types.ts';

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/csv',
]);

export const MAX_ATTACHMENT_SIZE_KB = 10240; // 10 MB

export const COMPANY_TENANT_ID = 'sunrise-vn';

/** A repeated failed flush must not create another render/flush cycle by itself. */
export function applyChatDeliveryReceipts(messages: ChatMessage[], acknowledged: ReadonlySet<string>, failed: ReadonlySet<string>): ChatMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    const deliveryStatus = acknowledged.has(message.id) ? 'SENT' : failed.has(message.id) ? 'FAILED' : undefined;
    if (!deliveryStatus || message.deliveryStatus === deliveryStatus) return message;
    changed = true;
    return { ...message, deliveryStatus: deliveryStatus as 'SENT' | 'FAILED' };
  });
  return changed ? next : messages;
}

/**
 * Strip unsafe control characters and neutralize dangerous URI protocols without mangling normal business text.
 * React text bindings already escape HTML entities; this defends against scheme injection or control spoofing.
 */
export function sanitizeChatText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\bjavascript\s*:/gi, '[blocked-uri]:')
    .replace(/\bdata\s*:\s*text\/html/gi, '[blocked-data-uri]')
    .trim()
    .slice(0, 4000);
}

export function validateAttachmentUpload(
  fileName: string,
  mimeType: string,
  sizeBytes: number
): { valid: boolean; reason?: string } {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_ATTACHMENT_SIZE_KB * 1024) {
    return { valid: false, reason: `File must contain 1 byte to ${MAX_ATTACHMENT_SIZE_KB} KB.` };
  }
  const lower = fileName.toLowerCase();
  const forbiddenExt = ['.exe', '.bat', '.cmd', '.sh', '.msi', '.js', '.html', '.htm', '.svg', '.php'];
  if (forbiddenExt.some((ext) => lower.endsWith(ext))) {
    return { valid: false, reason: `File extension is blocked by Sunrise security policy (${fileName})` };
  }
  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
    return { valid: false, reason: `Unsupported file type: ${mimeType || 'unknown'}` };
  }
  const sizeKb = Math.ceil(sizeBytes / 1024);
  if (sizeKb <= 0 || sizeKb > MAX_ATTACHMENT_SIZE_KB) {
    return { valid: false, reason: `File size (${sizeKb} KB) exceeds ${MAX_ATTACHMENT_SIZE_KB} KB limit` };
  }
  return { valid: true };
}

export function extractMentionsFromText(text: string, users: UserAccount[]): string[] {
  const lower = text.toLowerCase();
  const mentioned = new Set<string>();
  for (const u of users) {
    const emailPrefix = u.email.split('@')[0].toLowerCase();
    const shortName = u.name.split(' ').slice(-1)[0].toLowerCase();
    const fullUnderscore = u.name.toLowerCase().replace(/\s+/g, '_');
    if (
      lower.includes(`@${u.name.toLowerCase()}`) ||
      lower.includes(`@${emailPrefix}`) ||
      lower.includes(`@${fullUnderscore}`) ||
      lower.includes(`@${shortName}`)
    ) {
      mentioned.add(u.id);
    }
  }
  return Array.from(mentioned);
}

export function canUserAccessThread(user: UserAccount, thread: ChatThreadMeta): boolean {
  if (thread.companyId && thread.companyId !== COMPANY_TENANT_ID) {
    return false;
  }

  // Strict 1-on-1 DM privacy: only the two participants may read/write
  if (thread.type === 'DM' || thread.id.startsWith('dm:')) {
    const ids =
      thread.participantIds && thread.participantIds.length > 0
        ? thread.participantIds
        : thread.id.replace(/^dm:/, '').split(':');
    return ids.includes(user.id);
  }

  // Business-entity RBAC gates
  if (thread.linkedEntityType === 'PROFIT_APPROVAL' || thread.channelKind === 'PROFIT_APPROVAL') {
    if (!hasPermission(user.role, 'finance:view') && !hasPermission(user.role, 'profit:approve')) {
      return false;
    }
  }
  if (thread.linkedEntityType === 'QUOTATION' && !hasPermission(user.role, 'quotation:view')) {
    return false;
  }
  if (thread.linkedEntityType === 'SHIPMENT' && !hasPermission(user.role, 'shipment:view')) {
    return false;
  }
  if (thread.linkedEntityType === 'RFQ' && !hasPermission(user.role, 'pricing:view')) {
    return false;
  }
  if (thread.linkedEntityType === 'CUSTOMER' && !hasPermission(user.role, 'crm:view')) {
    return false;
  }

  if (thread.visibility === 'PRIVATE') {
    const isMember = thread.participantIds?.includes(user.id) ?? false;
    const isAdmin = thread.adminIds?.includes(user.id) ?? false;
    const isDeptMatch = Boolean(thread.departmentId && thread.departmentId === user.departmentId);
    if (!isMember && !isAdmin && !isDeptMatch && user.role !== 'super_admin' && user.role !== 'executive_director') {
      return false;
    }
  }

  return true;
}

export function canUserManageThread(user: UserAccount, thread: ChatThreadMeta): boolean {
  if (thread.type === 'DM') return false;
  if (user.role === 'super_admin' || user.role === 'executive_director') return true;
  if (thread.adminIds?.includes(user.id)) return true;
  return thread.createdBy === user.id;
}

export function canUserViewEntityType(user: UserAccount, entityType: ChatLinkedEntityType): boolean {
  switch (entityType) {
    case 'CUSTOMER':
      return hasPermission(user.role, 'crm:view');
    case 'RFQ':
    case 'RATE':
      return hasPermission(user.role, 'pricing:view');
    case 'QUOTATION':
      return hasPermission(user.role, 'quotation:view');
    case 'BOOKING':
    case 'SHIPMENT':
      return hasPermission(user.role, 'shipment:view');
    case 'PROFIT_APPROVAL':
    case 'INVOICE':
      return hasPermission(user.role, 'finance:view') || hasPermission(user.role, 'profit:approve');
    case 'TASK':
      return hasPermission(user.role, 'team:view');
    case 'DOCUMENT':
      return hasPermission(user.role, 'documents:view');
    default:
      return false;
  }
}

export function canUserAccessAttachment(user: UserAccount, attachment: ChatAttachment): boolean {
  if (!hasPermission(user.role, 'documents:view')) return false;
  if (attachment.accessLevel === 'FINANCE_ONLY') {
    return hasPermission(user.role, 'finance:view') || user.role === 'super_admin' || user.role === 'executive_director';
  }
  if (attachment.accessLevel === 'CONFIDENTIAL') {
    return ['super_admin', 'executive_director', 'sales_manager', 'finance_controller'].includes(user.role);
  }
  return true;
}

export interface LiveBusinessCardSnapshot {
  restricted: boolean;
  code: string;
  title: string;
  customerName: string;
  status: string;
  department: string;
  progressPct: number;
  nextStep: string;
  metricSummary: string;
  module: ChatLinkedRef['module'];
}

export function buildBusinessCardSnapshot(
  ref: ChatLinkedRef,
  state: BusinessOsState,
  user: UserAccount,
  lang: 'vi' | 'en'
): LiveBusinessCardSnapshot {
  if (!canUserViewEntityType(user, ref.type)) {
    return {
      restricted: true,
      code: ref.label.split(' ')[0] || ref.type,
      title: lang === 'vi' ? 'Nội dung bị giới hạn bởi phân quyền RBAC' : 'Restricted by RBAC Access Policy',
      customerName: '—',
      status: 'RESTRICTED',
      department: 'Security Policy',
      progressPct: 0,
      nextStep: lang === 'vi' ? 'Liên hệ Quản trị viên để được cấp quyền' : 'Contact Admin for access',
      metricSummary: '—',
      module: ref.module,
    };
  }

  const codeToken = ref.label.split(/[·(\s]/)[0].trim();

  if (ref.type === 'QUOTATION') {
    const qt =
      state.quotations.find((q) => q.id === ref.entityId || q.quoteNo === codeToken || ref.label.includes(q.quoteNo)) ||
      state.quotations[0];
    if (qt) {
      const opt = qt.options.find((o) => o.id === qt.selectedOptionId) || qt.options[0];
      const fin = calculateQuotationOptionFinancials(opt, qt, state.company);
      const prog = qt.status === 'WON' ? 100 : qt.status === 'SENT' ? 65 : qt.status === 'APPROVED' ? 80 : 35;
      return {
        restricted: false,
        code: qt.quoteNo,
        title: `${opt.pol} → ${opt.pod} · ${opt.carrierName}`,
        customerName: qt.customerName,
        status: qt.status,
        department: lang === 'vi' ? 'Kinh doanh & Pricing' : 'Sales & Pricing',
        progressPct: prog,
        nextStep: qt.convertedShipmentId
          ? lang === 'vi' ? 'Đã chuyển thành Lô hàng' : 'Converted to Shipment'
          : qt.status === 'WON'
          ? lang === 'vi' ? 'Tạo Booking / Lô hàng' : 'Convert to Shipment'
          : lang === 'vi' ? 'Theo dõi phản hồi khách & biên LN' : 'Follow up & monitor margin',
        metricSummary: `Sell $${fin.netSellUsd.toLocaleString()} · GP ${fin.grossMarginPct.toFixed(1)}%`,
        module: 'quotations',
      };
    }
  }

  if (ref.type === 'SHIPMENT' || ref.type === 'BOOKING') {
    const shp =
      state.shipments.find((s) => s.id === ref.entityId || s.jobNo === codeToken || ref.label.includes(s.jobNo)) ||
      state.shipments[0];
    if (shp) {
      const done = shp.milestones.filter((m) => m.completed).length;
      const total = Math.max(1, shp.milestones.length);
      const nextMs = shp.milestones.find((m) => !m.completed);
      return {
        restricted: false,
        code: ref.type === 'BOOKING' ? shp.bookingNo : shp.jobNo,
        title: `${shp.pol} → ${shp.pod} · ${shp.vesselOrFlight}`,
        customerName: shp.customerName,
        status: shp.status,
        department: lang === 'vi' ? 'Khai thác & Vận hành (Ops)' : 'Operations Desk',
        progressPct: Math.round((done / total) * 100),
        nextStep: nextMs ? nextMs.label : lang === 'vi' ? 'Hoàn tất giao hàng' : 'Delivery completed',
        metricSummary: `${shp.teu} TEU · ETD ${shp.etd}`,
        module: 'shipments',
      };
    }
  }

  if (ref.type === 'PROFIT_APPROVAL' || ref.type === 'INVOICE') {
    const shp = state.shipments.find((s) => s.id === ref.entityId || ref.label.includes(s.jobNo));
    if (shp && ref.type === 'PROFIT_APPROVAL') {
      const rec = calculateShipmentReconciliation(shp, state.company.usdToCurrency);
      return {
        restricted: false,
        code: shp.jobNo,
        title: lang === 'vi' ? 'Hồ sơ đối soát & phê duyệt Profit' : 'Profit Reconciliation & Approval',
        customerName: shp.customerName,
        status: shp.profitApproved ? 'APPROVED' : 'PENDING_PROFIT',
        department: lang === 'vi' ? 'Tài chính & Kế toán' : 'Finance & Accounting',
        progressPct: shp.profitApproved ? 100 : 60,
        nextStep: shp.profitApproved
          ? lang === 'vi' ? 'Đã mở chốt hoa hồng Sales' : 'Commission unlocked'
          : lang === 'vi' ? 'Chờ Kiểm soát Tài chính duyệt Profit (Maker-Checker)' : 'Awaiting Maker-Checker Profit Approval',
        metricSummary: `Actual GP $${rec.actualGrossProfitUsd.toLocaleString()} (Var $${rec.varianceUsd})`,
        module: 'finance',
      };
    }
    const inv = state.invoices.find((i) => i.id === ref.entityId || ref.label.includes(i.invoiceNo)) || state.invoices[0];
    if (inv) {
      return {
        restricted: false,
        code: inv.invoiceNo,
        title: `${inv.type} Invoice · ${inv.shipmentJobNo}`,
        customerName: inv.counterpartyName,
        status: inv.status,
        department: lang === 'vi' ? 'Tài chính & Kế toán' : 'Finance & Accounting',
        progressPct: inv.amountUsd > 0 ? Math.round((inv.paidUsd / inv.amountUsd) * 100) : 0,
        nextStep: inv.status === 'PAID' ? (lang === 'vi' ? 'Đã tất toán' : 'Settled') : (lang === 'vi' ? 'Theo dõi thu/chi công nợ' : 'Collect / Reconcile'),
        metricSummary: `$${inv.paidUsd.toLocaleString()} / $${inv.amountUsd.toLocaleString()}`,
        module: 'finance',
      };
    }
  }

  if (ref.type === 'CUSTOMER') {
    const cust = state.customers.find((c) => c.id === ref.entityId || ref.label.includes(c.code)) || state.customers[0];
    if (cust) {
      return {
        restricted: false,
        code: cust.code,
        title: `${cust.industry} · ${cust.segment}`,
        customerName: cust.companyName,
        status: cust.stage,
        department: lang === 'vi' ? 'Kinh doanh (CRM)' : 'Commercial CRM',
        progressPct: cust.stage === 'WON' ? 100 : cust.stage === 'NEGOTIATION' ? 75 : 50,
        nextStep: cust.nextFollowUpDate ? `Follow-up ${cust.nextFollowUpDate}` : (lang === 'vi' ? 'Chăm sóc tài khoản' : 'Account review'),
        metricSummary: `Credit $${cust.creditLimitUsd.toLocaleString()} · Net ${cust.paymentTermDays}d`,
        module: 'crm',
      };
    }
  }

  if (ref.type === 'RFQ') {
    const rfq = state.rfqs.find((r) => r.id === ref.entityId || ref.label.includes(r.rfqNo)) || state.rfqs[0];
    if (rfq) {
      return {
        restricted: false,
        code: rfq.rfqNo,
        title: `${rfq.pol} → ${rfq.pod} (${rfq.volumeSummary})`,
        customerName: rfq.customerName,
        status: rfq.status,
        department: lang === 'vi' ? 'Định giá (Pricing)' : 'Pricing Desk',
        progressPct: rfq.status === 'AWARDED' ? 100 : rfq.status === 'QUOTED' ? 70 : 30,
        nextStep: rfq.status === 'OPEN' ? (lang === 'vi' ? 'Cập nhật giá Buy hãng tàu' : 'Quote carrier rate') : (lang === 'vi' ? 'Chốt phương án với Sales' : 'Finalize with Sales'),
        metricSummary: `Target $${rfq.targetPriceUsd.toLocaleString()} · Due ${rfq.deadline}`,
        module: 'pricing',
      };
    }
  }

  if (ref.type === 'RATE') {
    const rate = state.rates.find((r) => r.id === ref.entityId || ref.label.includes(r.code)) || state.rates[0];
    if (rate) {
      return {
        restricted: false,
        code: rate.code,
        title: `${rate.pol} → ${rate.pod} · ${rate.carrierName}`,
        customerName: rate.containerType || rate.mode,
        status: rate.validTo >= '2026-12-17' ? 'ACTIVE' : 'EXPIRING',
        department: lang === 'vi' ? 'Định giá (Pricing)' : 'Pricing Desk',
        progressPct: 100,
        nextStep: `Valid until ${rate.validTo}`,
        metricSummary: `Cost ${rate.baseBuyRate.toLocaleString()} ${rate.currency}`,
        module: 'pricing',
      };
    }
  }

  if (ref.type === 'TASK') {
    const tsk = state.tasks.find((t) => t.id === ref.entityId || ref.label.includes(t.title.slice(0, 12))) || state.tasks[0];
    if (tsk) {
      return {
        restricted: false,
        code: tsk.linkedEntity || tsk.id.toUpperCase(),
        title: tsk.title,
        customerName: tsk.assigneeName,
        status: tsk.status,
        department: state.departments.find((d) => d.id === tsk.departmentId)?.name || 'Operations',
        progressPct: tsk.status === 'DONE' ? 100 : tsk.status === 'REVIEW' ? 80 : tsk.status === 'IN_PROGRESS' ? 50 : 15,
        nextStep: `Due ${tsk.dueDate}`,
        metricSummary: `Priority: ${tsk.priority}`,
        module: 'team',
      };
    }
  }

  if (ref.type === 'DOCUMENT') {
    const doc = state.documents.find((d) => d.id === ref.entityId || ref.label.includes(d.name)) || state.documents[0];
    if (doc) {
      return {
        restricted: false,
        code: doc.linkedRef,
        title: doc.name,
        customerName: doc.category,
        status: `v${doc.currentVersion}`,
        department: lang === 'vi' ? 'Kho chứng từ' : 'Document Vault',
        progressPct: 100,
        nextStep: doc.accessLevel,
        metricSummary: `${doc.versions[doc.versions.length - 1]?.fileSizeKb || 0} KB`,
        module: 'documents',
      };
    }
  }

  return {
    restricted: false,
    code: codeToken || ref.type,
    title: ref.label,
    customerName: 'Sunrise Workspace',
    status: 'LINKED',
    department: 'Sunrise NEXT',
    progressPct: 50,
    nextStep: lang === 'vi' ? 'Mở module để xem' : 'Open linked module',
    metricSummary: ref.type,
    module: ref.module,
  };
}

export interface WorkflowStageItem {
  key:
    | 'REQUEST_RECEIVED'
    | 'DEPT_RESPONDED'
    | 'TASKS_ASSIGNED'
    | 'IN_PROGRESS'
    | 'AWAITING_PREREQUISITE'
    | 'REWORK_REQUIRED'
    | 'COMPLETED'
    | 'HANDOVER_COMPLETE';
  labelVi: string;
  labelEn: string;
  completed: boolean;
  active: boolean;
}

export function computeThreadWorkflowProgress(
  thread: ChatThreadMeta,
  messages: ChatMessage[],
  state: BusinessOsState
): {
  overallPct: number;
  stages: WorkflowStageItem[];
  blockerReason?: string;
} {
  const threadMsgs = messages.filter((m) => m.channel === thread.id && !m.deletedAt);
  const uniqueSenders = new Set(threadMsgs.map((m) => m.senderId));
  const linkedTasks = state.tasks.filter(
    (t) => t.sourceThreadId === thread.id || (thread.linkedCode && t.linkedEntity === thread.linkedCode)
  );

  const doneTasks = linkedTasks.filter((t) => t.status === 'DONE');
  const activeTasks = linkedTasks.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'REVIEW');
  const overdueTasks = linkedTasks.filter((t) => t.status !== 'DONE' && t.dueDate < '2026-12-17');

  const linkedShipment = thread.linkedCode
    ? state.shipments.find((s) => s.jobNo === thread.linkedCode || s.bookingNo === thread.linkedCode)
    : undefined;
  const linkedQuote = thread.linkedCode
    ? state.quotations.find((q) => q.quoteNo === thread.linkedCode)
    : undefined;

  // Reading messages NEVER completes workflow; compute purely from real records & tasks
  const requestReceived = threadMsgs.length > 0 || Boolean(thread.linkedCode);
  const deptResponded = uniqueSenders.size >= 2;
  const tasksAssigned = linkedTasks.length > 0;
  const inProgress = activeTasks.length > 0 || doneTasks.length > 0;

  let awaitingPrereq = false;
  let blockerReason: string | undefined;
  if (linkedShipment && !linkedShipment.profitApproved) {
    awaitingPrereq = true;
    blockerReason = `Chờ duyệt Profit (Maker-Checker) cho ${linkedShipment.jobNo}`;
  } else if (linkedQuote && !linkedQuote.convertedShipmentId && linkedQuote.status !== 'WON') {
    awaitingPrereq = true;
    blockerReason = `Chờ chốt đơn / chuyển đổi Booking từ ${linkedQuote.quoteNo}`;
  }

  const reworkRequired = overdueTasks.length > 0 || (linkedShipment ? calculateShipmentReconciliation(linkedShipment, state.company.usdToCurrency).varianceUsd < 0 && !linkedShipment.profitApproved : false);
  const completed =
    linkedTasks.length > 0 && doneTasks.length === linkedTasks.length && !awaitingPrereq;
  const handoverComplete = Boolean(
    (linkedQuote && linkedQuote.convertedShipmentId) ||
      (linkedShipment && linkedShipment.profitApproved && ['DELIVERED', 'CLOSED'].includes(linkedShipment.status))
  );

  const stageDefs: Omit<WorkflowStageItem, 'active'>[] = [
    { key: 'REQUEST_RECEIVED', labelVi: 'Yêu cầu đã tiếp nhận', labelEn: 'Request Received', completed: requestReceived },
    { key: 'DEPT_RESPONDED', labelVi: 'Bộ phận đã phản hồi', labelEn: 'Department Responded', completed: deptResponded },
    { key: 'TASKS_ASSIGNED', labelVi: 'Công việc đã giao', labelEn: 'Tasks Assigned', completed: tasksAssigned },
    { key: 'IN_PROGRESS', labelVi: 'Công việc đang xử lý', labelEn: 'In Progress', completed: inProgress },
    { key: 'AWAITING_PREREQUISITE', labelVi: 'Chờ điều kiện', labelEn: 'Awaiting Prerequisite', completed: !awaitingPrereq && tasksAssigned },
    { key: 'REWORK_REQUIRED', labelVi: 'Cần xử lý lại', labelEn: 'Rework Check', completed: !reworkRequired && tasksAssigned },
    { key: 'COMPLETED', labelVi: 'Công việc đã hoàn thành', labelEn: 'Tasks Completed', completed },
    { key: 'HANDOVER_COMPLETE', labelVi: 'Bàn giao module kế tiếp', labelEn: 'Handover Complete', completed: handoverComplete },
  ];

  const firstIncompleteIdx = stageDefs.findIndex((s) => !s.completed);
  const stages: WorkflowStageItem[] = stageDefs.map((s, idx) => ({
    ...s,
    active: idx === firstIncompleteIdx,
  }));

  const completedCount = stages.filter((s) => s.completed).length;
  return {
    overallPct: Math.round((completedCount / stages.length) * 100),
    stages,
    blockerReason,
  };
}

/**
 * Enforces business prerequisite checks before allowing a chat-created task to be marked DONE.
 */
export function canCompleteTaskWithBusinessGuard(
  task: TeamTask,
  state: BusinessOsState,
  lang: 'vi' | 'en'
): { allowed: boolean; reason?: string } {
  if (!task.linkedEntity) return { allowed: true };

  if (task.taskType === 'APPROVAL_REQUEST' || task.taskType === 'COST_RECONCILIATION') {
    const shp = state.shipments.find((s) => s.jobNo === task.linkedEntity || s.bookingNo === task.linkedEntity);
    if (shp && !shp.profitApproved) {
      return {
        allowed: false,
        reason:
          lang === 'vi'
            ? `Không thể hoàn thành: Lô hàng ${shp.jobNo} chưa được duyệt Profit theo cơ chế Maker-Checker.`
            : `Cannot complete: Shipment ${shp.jobNo} still awaits Maker-Checker profit approval.`,
      };
    }
  }

  if (task.taskType === 'DOCUMENT_REQUEST') {
    const confirmedFile = (file: { fileId?: string; sizeBytes?: number; checksumSha256?: string }) =>
      typeof file.fileId === 'string' && /^fil_[a-f0-9]{64}$/.test(file.fileId)
      && Number.isSafeInteger(file.sizeBytes) && file.sizeBytes! > 0
      && typeof file.checksumSha256 === 'string' && /^[a-f0-9]{64}$/i.test(file.checksumSha256);
    const hasDoc = state.documents.some((d) => d.linkedRef === task.linkedEntity
      && d.versions.some((version) => version.version === d.currentVersion && confirmedFile(version)));
    const hasUploadedChatDoc = state.chatMessages.some(
      (m) =>
        m.attachments &&
        !m.deletedAt && m.deliveryStatus === 'SENT' &&
        m.attachments.some((a) => a.uploadStatus === 'UPLOADED' && confirmedFile(a)) &&
        m.linkedRef?.label.includes(task.linkedEntity!)
    );
    if (!hasDoc && !hasUploadedChatDoc) {
      return {
        allowed: false,
        reason:
          lang === 'vi'
            ? `Chưa có chứng từ nào được tải lên cho hồ sơ ${task.linkedEntity}.`
            : `No uploaded document found for record ${task.linkedEntity}.`,
      };
    }
  }

  if (task.taskType === 'BOOKING_REQUEST') {
    const qt = state.quotations.find((q) => q.quoteNo === task.linkedEntity);
    if (qt && !qt.convertedShipmentId) {
      return {
        allowed: false,
        reason:
          lang === 'vi'
            ? `Báo giá ${qt.quoteNo} chưa được chuyển đổi thành Lô hàng/Booking.`
            : `Quotation ${qt.quoteNo} has not been converted into a Booking/Shipment yet.`,
      };
    }
  }

  return { allowed: true };
}
