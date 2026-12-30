import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { flushSync } from 'react-dom';
import type {
  AuditLog,
  BusinessOsState,
  ChatAttachment,
  ChatLinkedRef,
  ChatMessage,
  ChatTaskCategory,
  ChatThreadMeta,
  CurrencyCode,
  Customer,
  CustomerActivity,
  DocumentRecord,
  EmailComposeSeed,
  EmailFolder,
  FreightRate,
  Invoice,
  KpiTarget,
  Language,
  LeadStage,
  ModuleId,
  NotificationItem,
  NotificationPreferences,
  PaymentRecord,
  Permission,
  Quotation,
  ResolvedSeason,
  RfqRequest,
  RoleId,
  SeasonMode,
  Shipment,
  ShipmentStatus,
  TeamTask,
  ThemeMode,
  UserAccount,
  WorkspaceEmailMessage,
} from '../domain/types';
import { createCleanWorkspaceState, createInitialSeedState } from '../domain/seedData';
import {
  canApproveShipmentProfit,
  canAccessSalesScopedRecord,
  canAssignManager,
  canReassignCustomerOwner,
  hasPermission,
  getManagedSalesTeamIds,
  isValidManagerRole,
} from '../domain/rbac';
import {
  buildShipmentFromQuotation,
  calculateQuotationOptionFinancials,
  calculateShipmentReconciliation,
  calculateTeu,
  registerShipmentContainer,
} from '../domain/logisticsEngine';
import { applyInvoicePayment, buildInvoiceFromShipment } from '../domain/financeLedger';
import {
  applyShipmentOperations, isShipmentBookingPrintConfirmed, readShipmentOperations, sameShipmentOperations, ShipmentOperationsError,
  type ShipmentOperations,
} from '../domain/shipmentOperations';
import {
  canCompleteTaskWithBusinessGuard,
  applyChatDeliveryReceipts,
  canUserAccessThread,
  extractMentionsFromText,
  sanitizeChatText,
  validateAttachmentUpload,
} from '../domain/connectEngine';
import {
  assignUserManagerInCloud,
  subscribeWorkspaceUsers,
  subscribeCompanySettings,
  saveCompanySettingsToCloud,
  validateCompanySettingsPatch,
  type CloudCompanySettings,
  type CloudCompanySettingsPatch,
} from '../lib/cloudStore';
import {
  WORKSPACE_COLLECTION_TO_KIND,
  canRoleWriteWorkspaceKind,
  flushWorkspaceDiffs,
  getEntityId,
  serializeWorkspaceItem,
  subscribeWorkspaceRecords,
  type SyncedStateKey,
  type WorkspaceDiffEntry,
  type WorkspaceRecordEnvelope,
  type WorkspaceRecordKind,
} from '../lib/workspaceCloudSync';
import { clearCloudProjection, prepareCloudSession, reconcileWorkspaceItems, type ProjectionRecord } from '../domain/workspaceProjection';
import { preserveCloudRecovery as preserveCloudRecoveryRaw, getCloudRecovery as getCloudRecoveryRaw, cloudRecoveryWarning } from '../domain/cloudRecovery';
import { captureCrmSession, CrmApiError, crmClient, type CreateCustomerInput } from '../lib/crmClient';
import { useCustomerWorkflow, type CustomerWorkflowState } from '../lib/useCustomerWorkflow';
import {
  capturePrivateFileSession, hasPrivateFileReceipt, MAX_CHAT_ATTACHMENTS, privateFilesApi,
  PrivateFileError, privateFileErrorMessage, stripPrivateFileBytes,
  hasLegacyCachedFiles, metadataCacheKey, metadataOnlyRecoveryStorage, writeMetadataCache,
  type AttachmentClassification, type AttachmentContext, type DocumentUploadInput, type FileDownloadResult,
} from '../lib/privateFilesApi';

const STORAGE_KEY = 'sunrise_business_os_state_v19_clean';
const UI_PREF_KEY = 'sunrise_business_os_ui_prefs';
const COMPANY_FX_FIELDS = { VND: 'usdToVnd', EUR: 'usdToEur', CNY: 'usdToCny', SGD: 'usdToSgd', JPY: 'usdToJpy' } as const;
export type CompanySettingsUpdate = Partial<Pick<BusinessOsState['company'],
  'companyName' | 'minMarginApprovalPct' | 'maxDiscountNoApprovalPct' | 'enforceMakerCheckerProfit'>> & {
  usdToCurrency?: Partial<Record<CurrencyCode, number>>;
};

function recoveryMetadataStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
  try { return metadataOnlyRecoveryStorage(storage || (typeof localStorage === 'undefined' ? undefined : localStorage)); }
  catch { return undefined; }
}
const preserveCloudRecovery: typeof preserveCloudRecoveryRaw = (uid, reason, payload, storage) =>
  preserveCloudRecoveryRaw(uid, reason, stripPrivateFileBytes(payload), recoveryMetadataStorage(storage));
const getCloudRecovery: typeof getCloudRecoveryRaw = (uid, storage) =>
  getCloudRecoveryRaw(uid, recoveryMetadataStorage(storage));

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

interface UiPrefs {
  lang: Language;
  theme: ThemeMode;
  season: SeasonMode;
  highContrast: boolean;
  reducedMotion: boolean;
}

export function resolveVietnameseSeason(mode: SeasonMode, date = new Date()): ResolvedSeason {
  if (mode === 'default') return 'default';
  if (mode !== 'auto') return mode;
  const month = date.getMonth() + 1;
  if (month >= 1 && month <= 3) return 'spring';
  if (month >= 4 && month <= 6) return 'summer';
  if (month >= 7 && month <= 9) return 'autumn';
  return 'winter';
}

export interface CreateConnectChannelInput {
  name: string;
  description?: string;
  channelKind?: ChatThreadMeta['channelKind'];
  visibility?: 'PUBLIC' | 'PRIVATE';
  departmentId?: string;
  participantIds?: string[];
  linkedEntityType?: ChatThreadMeta['linkedEntityType'];
  linkedEntityId?: string;
  linkedCode?: string;
}

export interface ConvertMessageToTaskInput {
  message: ChatMessage;
  title: string;
  description: string;
  assigneeId: string;
  priority: TeamTask['priority'];
  dueDate: string;
  taskType: ChatTaskCategory;
  linkedEntity?: string;
}

interface OsContextValue {
  state: BusinessOsState;
  currentUser: UserAccount;
  activeModule: ModuleId;
  setActiveModule: (module: ModuleId) => void;
  lang: Language;
  setLang: (l: Language) => void;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;
  season: SeasonMode;
  resolvedSeason: ResolvedSeason;
  setSeason: (s: SeasonMode) => void;
  highContrast: boolean;
  setHighContrast: (v: boolean) => void;
  reducedMotion: boolean;
  setReducedMotion: (v: boolean) => void;
  can: (perm: Permission) => boolean;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  syncPendingCount: number;
  beginSync: () => () => void;
  cloudAuthActive: boolean;
  cloudSyncIssue: string | null;
  legacyFileCachePresent: boolean;
  pendingManagerAssignmentIds: string[];
  // Auth & Workspace actions
  switchUserById: (userId: string) => void;
  signOut: () => void;
  signInWithCredentials: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  syncCloudUser: (cloudUser: {
    uid: string;
    name: string;
    email: string;
    role: RoleId;
    departmentId: string;
    managerId?: string;
    title?: string;
    photoUrl?: string;
  }) => void;
  revokeSession: (sessionId: string) => void;
  setDisplayCurrency: (c: CurrencyCode) => void;
  // CRM actions
  crm: CustomerWorkflowState;
  addCustomer: (customer: CreateCustomerInput) => Promise<Customer>;
  updateCustomerIdentity: (customerId: string, identity: { taxCode: string; country: string }) => Promise<Customer>;
  updateCustomerStage: (customerId: string, stage: LeadStage) => void;
  reassignCustomerOwner: (customerId: string, newOwnerId: string, reason?: string) => Promise<void>;
  addCustomerActivity: (customerId: string, activity: Omit<CustomerActivity, 'id' | 'authorName'>) => void;
  // Pricing & RFQ actions
  addRate: (rate: Omit<FreightRate, 'id' | 'code'>) => void;
  importRatesBatch: (rates: Omit<FreightRate, 'id' | 'code'>[]) => void;
  addRfq: (rfq: Omit<RfqRequest, 'id' | 'rfqNo' | 'createdAt' | 'status'>) => void;
  updateRfqStatus: (rfqId: string, status: RfqRequest['status']) => void;
  // Quotation actions
  createQuotation: (quote: Omit<Quotation, 'id' | 'quoteNo' | 'version' | 'versions' | 'createdAt' | 'updatedAt'>) => Quotation;
  updateQuotation: (quote: Quotation, changeNote: string) => void;
  approveQuotation: (quoteId: string, approve: boolean, note?: string) => void;
  reviewQuotation: (quoteId: string, note?: string) => void;
  markQuotationStatus: (quoteId: string, status: Quotation['status']) => void;
  convertQuotationToShipment: (quoteId: string) => { shipment?: Shipment; duplicate?: boolean; error?: string };
  // Shipment actions
  isShipmentCloudConfirmed: (shipmentId: string) => boolean;
  updateShipmentOperations: (shipmentId: string, input: ShipmentOperations, expected: ShipmentOperations) => void;
  advanceShipmentMilestone: (shipmentId: string, milestoneId: string, status: ShipmentStatus) => void;
  updateShipmentActualCost: (shipmentId: string, costLineId: string, actualBuy: number, actualSell: number) => void;
  addContainerToShipment: (shipmentId: string, container: Shipment['containers'][number]) => void;
  // Finance actions
  approveShipmentProfit: (shipmentId: string) => { ok: boolean; reason?: string };
  recordInvoicePayment: (invoiceId: string, payment: Omit<PaymentRecord, 'id' | 'recordedBy'>, paymentId?: string) => { ok: boolean; duplicate?: boolean; error?: string };
  createInvoiceForShipment: (shipmentId: string, type: 'AR' | 'AP') => { invoice?: Invoice; duplicate?: boolean; error?: string };
  // BI Targets
  updateKpiTarget: (target: KpiTarget) => void;
  // Team & Sunrise Connect Enterprise Chat
  addTask: (task: Omit<TeamTask, 'id'>) => void;
  updateTaskStatus: (taskId: string, status: TeamTask['status']) => void;
  connectConnectionStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  onlineUserIds: string[];
  typingByThread: Record<string, string[]>;
  sendChatMessage: (
    channel: string,
    text: string,
    options?: {
      replyToId?: string;
      parentMessageId?: string;
      linkedRef?: ChatLinkedRef;
      attachments?: ChatAttachment[];
      important?: boolean;
      clientMessageId?: string;
    }
  ) => void;
  retryFailedMessage: (messageId: string) => Promise<void>;
  editChatMessage: (messageId: string, newText: string) => Promise<boolean>;
  createChatChannel: (name: string, description?: string) => string | null;
  createConnectChannel: (input: CreateConnectChannelInput) => Promise<string | null>;
  updateConnectChannelMembers: (
    threadId: string,
    payload: { participantIds?: string[]; adminIds?: string[]; visibility?: 'PUBLIC' | 'PRIVATE' }
  ) => Promise<boolean>;
  togglePinChatMessage: (messageId: string) => void;
  toggleImportantChatMessage: (messageId: string) => void;
  toggleChatReaction: (messageId: string, emoji: string) => void;
  deleteChatMessage: (messageId: string) => void;
  sendTypingSignal: (threadId: string, isTyping: boolean) => void;
  markChatThreadRead: (threadId: string) => void;
  convertMessageToTask: (input: ConvertMessageToTaskInput) => void;
  uploadChatAttachment: (threadId: string, attachmentId: string, file: File, classification: AttachmentClassification, operationId: string, signal?: AbortSignal) => Promise<ChatAttachment>;
  downloadPrivateAttachment: (attachment: ChatAttachment, context: AttachmentContext, signal?: AbortSignal) => Promise<FileDownloadResult>;
  saveAttachmentToVault: (attachment: ChatAttachment, context: AttachmentContext, doc: DocumentUploadInput, notes: string, operationId: string, signal?: AbortSignal) => Promise<DocumentRecord>;
  purgeConnectRetention: (retentionDays: number) => Promise<number>;
  notificationPrefs: NotificationPreferences;
  updateNotificationPrefs: (partial: Partial<NotificationPreferences>) => void;
  toggleMuteThread: (threadId: string) => void;
  toggleMentionsOnlyThread: (threadId: string) => void;
  markAllNotificationsRead: () => void;
  // Documents
  uploadDocument: (doc: DocumentUploadInput, file: File, notes: string, operationId: string, signal?: AbortSignal) => Promise<DocumentRecord>;
  addDocumentVersion: (docId: string, file: File, notes: string, operationId: string, signal?: AbortSignal) => Promise<DocumentRecord>;
  downloadDocumentVersion: (doc: DocumentRecord, version: number, signal?: AbortSignal) => Promise<FileDownloadResult>;
  // Workspace Email
  pendingEmailDraft: EmailComposeSeed | null;
  clearPendingEmailDraft: () => void;
  openEmailComposer: (seed: EmailComposeSeed) => void;
  saveWorkspaceEmail: (
    payload: Omit<WorkspaceEmailMessage, 'id' | 'createdAt' | 'fromName' | 'fromEmail'> & { id?: string }
  ) => WorkspaceEmailMessage;
  updateWorkspaceEmail: (emailId: string, patch: Partial<Pick<WorkspaceEmailMessage, 'isRead' | 'isStarred' | 'folder'>>) => void;
  deleteWorkspaceEmail: (emailId: string) => void;
  // Admin
  updateUserRole: (userId: string, role: RoleId) => void;
  updateUserManager: (userId: string, managerId?: string) => void;
  updateUserProfile: (userId: string, patch: { name?: string; title?: string; departmentId?: string; phone?: string }) => void;
  addLocalStaffMember: (input: { name: string; email: string; title: string; departmentId: string; role: RoleId; managerId?: string; phone?: string }) => void;
  removeLocalStaffMember: (userId: string) => void;
  purgeDemoTestUsers: () => number;
  updateDepartment: (deptId: string, patch: { name?: string; code?: string; monthlyTargetUsd?: number }) => void;
  addDepartment: (dept: { code: string; name: string; monthlyTargetUsd?: number }) => void;
  updateCompanySettings: (partial: CompanySettingsUpdate) => Promise<boolean>;
  exportBackupJson: () => string;
  clearAllBusinessData: () => void;
  resetDemoWorkspace: () => void;
  logAudit: (module: AuditLog['module'], action: string, summary: string, entityId?: string, severity?: AuditLog['severity']) => void;
}

const OsContext = createContext<OsContextValue | null>(null);

const DEFAULT_CHAT_THREADS: ChatThreadMeta[] = createInitialSeedState().chatThreads || [];
const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  doNotDisturb: false,
  mutedThreads: [],
  mentionsOnlyThreads: [],
  readReceiptsEnabled: true,
};

const DEMO_USERS_PURGED_KEY = 'sunrise_demo_users_purged_v1';
const DEMO_TEST_USER_IDS = new Set(['usr-ceo', 'usr-ops', 'usr-fin', 'usr-sm', 'usr-se', 'usr-dir']);
const DEMO_TEST_USER_EMAILS = new Set([
  'quan.nguyen@sunriselogistics.vn',
  'linh.tran@sunriselogistics.vn',
  'nam.le@sunriselogistics.vn',
  'bao.pham@sunriselogistics.vn',
  'anh.dang@sunriselogistics.vn',
  'huy.vu@sunriselogistics.vn',
]);

export function isDemoTestUser(user: Pick<UserAccount, 'id' | 'email'>): boolean {
  return DEMO_TEST_USER_IDS.has(user.id) || DEMO_TEST_USER_EMAILS.has(user.email.trim().toLowerCase());
}

export function getDmThreadId(userIdA: string, userIdB: string): string {
  return `dm:${[userIdA, userIdB].sort().join(':')}`;
}

function loadSessionToken(): string | null {
  try {
    const t = sessionStorage.getItem('sunrise_session_token_v1');
    return t && t.includes('.') ? t : null;
  } catch {
    return null;
  }
}

function loadInitialState(): BusinessOsState {
  const clean = createCleanWorkspaceState();
  const savedSessionToken = loadSessionToken();
  try {
    const raw = localStorage.getItem(metadataCacheKey(STORAGE_KEY)) || localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = stripPrivateFileBytes(JSON.parse(raw)) as BusinessOsState;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.shipments)) {
        // Migrate legacy PENDING_APPROVAL quotations to SENT since quotations are no longer approval-gated
        const migratedQuotations = Array.isArray(parsed.quotations)
          ? parsed.quotations.map((q) =>
              q.status === 'PENDING_APPROVAL' ? { ...q, status: 'SENT' as const } : q
            )
          : [];

        // Preserve user-created chat threads while keeping default channel structure available
        const savedThreads = Array.isArray(parsed.chatThreads) ? parsed.chatThreads : [];
        const mergedThreads: ChatThreadMeta[] = [...savedThreads];
        for (const st of clean.chatThreads || DEFAULT_CHAT_THREADS) {
          if (!mergedThreads.some((t) => t.id === st.id)) {
            mergedThreads.push(st);
          }
        }

        const migratedCompany =
          parsed.company
            ? {
                ...parsed.company,
                companyName:
                  parsed.company.companyName === 'Sunrise Global Logistics JSC'
                    ? clean.company.companyName
                    : parsed.company.companyName,
                legalName:
                  parsed.company.legalName === 'Công ty Cổ phần Logistics Toàn cầu Sunrise'
                    ? clean.company.legalName
                    : parsed.company.legalName,
              }
            : clean.company;

        const existingPortCodes = new Set((parsed.ports || []).map((p) => p.code.toUpperCase()));
        const mergedPorts = [
          ...(parsed.ports || []),
          ...clean.ports.filter((p) => !existingPortCodes.has(p.code.toUpperCase())),
        ];

        const existingCarrierCodes = new Set((parsed.carriers || []).map((c) => c.code.toUpperCase()));
        const mergedCarriers = [
          ...(parsed.carriers || []),
          ...clean.carriers.filter((c) => !existingCarrierCodes.has(c.code.toUpperCase())),
        ].filter((c) => c.type === 'OCEAN');

        const legacyDepts = Array.isArray(parsed.departments) ? parsed.departments : [];
        const migratedDepartments = clean.departments.map((canon) => {
          const prev = legacyDepts.find(
            (d) => d.id === canon.id || (canon.id === 'dept-pricing' && d.id === 'dept-ops')
          );
          if (!prev) return canon;
          return {
            ...canon,
            headUserId: prev.headUserId || canon.headUserId,
            monthlyTargetUsd: typeof prev.monthlyTargetUsd === 'number' ? prev.monthlyTargetUsd : canon.monthlyTargetUsd,
          };
        });

        const hasRealUser = parsed.users.some((u) => !isDemoTestUser(u));
        const shouldAutoPurgeDemo = hasRealUser;
        const nextUsers = shouldAutoPurgeDemo
          ? parsed.users.filter((u) => !isDemoTestUser(u) || u.id === parsed.currentUserId)
          : parsed.users;
        const safeUsers = (nextUsers.length > 0 ? nextUsers : parsed.users).map((u) =>
          u.departmentId === 'dept-ops' ? { ...u, departmentId: 'dept-pricing' } : u
        );

        return {
          ...parsed,
          users: safeUsers,
          departments: migratedDepartments,
          company: migratedCompany,
          ports: mergedPorts,
          carriers: mergedCarriers,
          isAuthenticated: false,
          quotations: migratedQuotations,
          chatThreads: mergedThreads.length > 0 ? mergedThreads : DEFAULT_CHAT_THREADS,
          chatReadAt: parsed.chatReadAt || {},
          emails: Array.isArray(parsed.emails) ? parsed.emails : [],
          notificationPrefs: {
            ...DEFAULT_NOTIFICATION_PREFS,
            ...(parsed.notificationPrefs || {}),
          },
          sessionToken: null,
        };
      }
    }
  } catch {
    // Fallback to clean empty workspace
  }
  return { ...clean, sessionToken: savedSessionToken || clean.sessionToken };
}

function loadUiPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(UI_PREF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UiPrefs>;
      const validSeasons: SeasonMode[] = ['default', 'auto', 'spring', 'summer', 'autumn', 'winter'];
      const season: SeasonMode = parsed.season && validSeasons.includes(parsed.season) ? parsed.season : 'default';
      return {
        lang: parsed.lang === 'en' ? 'en' : 'vi',
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        season,
        highContrast: Boolean(parsed.highContrast),
        reducedMotion: Boolean(parsed.reducedMotion),
      };
    }
  } catch {
    // ignore
  }
  return { lang: 'vi', theme: 'light', season: 'default', highContrast: false, reducedMotion: false };
}


function collectPendingCloudDrafts(state: BusinessOsState, confirmed: Map<string, WorkspaceRecordEnvelope>): WorkspaceDiffEntry[] {
  const drafts: WorkspaceDiffEntry[] = [];
  const seen = new Set<string>();
  for (const [key, kind] of Object.entries(WORKSPACE_COLLECTION_TO_KIND) as [SyncedStateKey, WorkspaceRecordKind][]) {
    for (const item of (Array.isArray(state[key]) ? state[key] : []) as unknown[]) {
      const id = getEntityId(kind, item);
      if (!id) continue;
      const identity = `${kind}::${id}`; seen.add(identity);
      const payload = serializeWorkspaceItem(kind, item);
      const old = confirmed.get(identity);
      if (!old || old.payload !== payload || old.deleted) drafts.push({ kind, entityId: id, payload, deleted: false, previous: old?.storage });
    }
  }
  for (const [identity, old] of confirmed) if (!old.deleted && !seen.has(identity)) {
    drafts.push({ kind: old.kind, entityId: old.entityId, payload: old.payload, deleted: true, previous: old.storage });
  }
  return drafts;
}

export const OsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<BusinessOsState>(loadInitialState);
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [pendingEmailDraft, setPendingEmailDraft] = useState<EmailComposeSeed | null>(null);
  const [prefs, setPrefs] = useState<UiPrefs>(loadUiPrefs);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [syncPendingCount, setSyncPendingCount] = useState(0);
  const beginSync = useCallback(() => {
    setSyncPendingCount((c) => c + 1);
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      setSyncPendingCount((c) => Math.max(0, c - 1));
    };
  }, []);
  const [connectConnectionStatus, setConnectConnectionStatus] = useState<'CONNECTED' | 'RECONNECTING' | 'OFFLINE'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'RECONNECTING'
  );
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [typingByThread, setTypingByThread] = useState<Record<string, string[]>>({});
  const [cloudAuthActive, setCloudAuthActive] = useState(false);
  const [cloudSyncIssue, setCloudSyncIssue] = useState<string | null>(null);
  const [legacyFileCachePresent, setLegacyFileCachePresent] = useState(false);
  const [cloudSyncRetry, setCloudSyncRetry] = useState(0);
  const [cloudReadRetry, setCloudReadRetry] = useState(0);
  const cloudReadRetryCountRef = useRef(0);
  const cloudConfirmedRef = useRef<Map<string, WorkspaceRecordEnvelope>>(new Map());
  const confirmedCompanyRef = useRef<CloudCompanySettings | null | undefined>(undefined);
  const companySavesRef = useRef(new Set<string>());
  const cloudUploadInFlightRef = useRef(false);
  const cloudGenerationRef = useRef(0);
  const cloudRetryCountRef = useRef(0);
  const cloudRetryTimerRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = cloudAuthActive ? null : state.sessionToken;
  const cloudAuthActiveRef = useRef(false);
  const cloudHydratedRef = useRef(false);
  const lastSyncedSigRef = useRef<Map<string, string>>(new Map());
  const latestStateRef = useRef(state);
  latestStateRef.current = state;
  const resolvedSeason = useMemo(() => resolveVietnameseSeason(prefs.season), [prefs.season]);

  // Apply theme, season, high contrast, and reduced motion attributes/classes on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', prefs.theme === 'dark');
    root.classList.toggle('high-contrast', prefs.highContrast);
    root.classList.toggle('reduced-motion', prefs.reducedMotion);
    root.dataset.season = resolvedSeason;
    root.lang = prefs.lang;
    try {
      localStorage.setItem(UI_PREF_KEY, JSON.stringify(prefs));
    } catch {
      // ignore quota errors
    }
  }, [prefs, resolvedSeason]);

  // Persist business data (excluding sensitive in-memory sessionToken and raw attachment blobs)
  useEffect(() => {
    if (!state.isAuthenticated) return;
    try {
      const { sessionToken: _omitted, ...persistable } = state;
      const key = cloudAuthActive ? `${STORAGE_KEY}:cloud:${state.currentUserId}` : STORAGE_KEY;
      writeMetadataCache(localStorage, key, { ...persistable, sessionToken: null });
    } catch {
      // ignore quota errors
    }
  }, [state, cloudAuthActive]);

  useEffect(() => {
    const inspect = () => {
      try { setLegacyFileCachePresent(hasLegacyCachedFiles(localStorage, [STORAGE_KEY,
        `${STORAGE_KEY}:cloud:${state.currentUserId}`, `${STORAGE_KEY}:recovery:${state.currentUserId}`])); }
      catch { /* Existing private caches remain untouched when browser storage is inaccessible. */ }
    };
    inspect();
    window.addEventListener('storage', inspect);
    return () => window.removeEventListener('storage', inspect);
  }, [state.currentUserId]);

  // Track browser online/offline transitions
  useEffect(() => {
    const handleOffline = () => setConnectConnectionStatus('OFFLINE');
    const handleOnline = () => { setConnectConnectionStatus('RECONNECTING'); cloudRetryCountRef.current = 0; setCloudSyncRetry((value) => value + 1); cloudReadRetryCountRef.current = 0; setCloudReadRetry((value) => value + 1); };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.currentUserId) || state.users[0],
    [state.users, state.currentUserId]
  );

  // Acquire HMAC-signed token automatically in dev preview; in production require login screen
  // NEVER run or force logout when the user is authenticated via Firebase Cloud Auth.
  useEffect(() => {
    if (!state.isAuthenticated || cloudAuthActive) return;
    if (state.sessionToken && state.sessionToken.includes('.')) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/preview-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: currentUser.email }),
        });
        if (res.status === 403) {
          if (!cancelled && !cloudAuthActiveRef.current) {
            setState((prev) => ({ ...prev, isAuthenticated: false, sessionToken: null }));
          }
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && !cloudAuthActiveRef.current && typeof data.token === 'string') {
          try {
            sessionStorage.setItem('sunrise_session_token_v1', data.token);
          } catch {
            // ignore storage errors
          }
          setState((prev) => ({ ...prev, sessionToken: data.token }));
        }
      } catch {
        // Offline or running without Express backend
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cloudAuthActive, currentUser.email, state.isAuthenticated, state.sessionToken]);

  // Authoritative Sunrise Connect sync: fetch scoped state + subscribe SSE with Bearer header
  // In Firebase Cloud mode (15-staff centralized deployment), Firestore workspace_records is the single source of truth.
  useEffect(() => {
    if (cloudAuthActive) return;
    if (!state.isAuthenticated || !state.sessionToken || !state.sessionToken.includes('.')) {
      return;
    }

    const token = state.sessionToken;
    const controller = new AbortController();
    let reconnectTimer: number | null = null;
    let closed = false;

    const mergeServerConnectState = (payload: {
      threads?: ChatThreadMeta[];
      messages?: ChatMessage[];
      onlineUserIds?: string[];
    }) => {
      if (Array.isArray(payload.onlineUserIds)) {
        setOnlineUserIds(payload.onlineUserIds);
      }
      setState((prev) => {
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const serverThreads = payload.threads || [];
        const serverThreadMap = new Map(serverThreads.map((t) => [t.id, t]));
        // Keep local-only accessible threads + merge authoritative threads
        const nextThreads = [
          ...serverThreads,
          ...(prev.chatThreads || []).filter((t) => !serverThreadMap.has(t.id) && canUserAccessThread(actor, t)),
        ];

        const serverMsgs = payload.messages || [];
        const serverMsgIds = new Set(serverMsgs.map((m) => m.id));
        const serverClientIds = new Set(
          serverMsgs.map((m) => m.clientMessageId).filter((v): v is string => Boolean(v))
        );
        // Preserve local unsent/failed messages for offline retry queue
        const unsentOrFailed = prev.chatMessages.filter(
          (m) =>
            (m.deliveryStatus === 'FAILED' || m.deliveryStatus === 'SENDING') &&
            !serverMsgIds.has(m.id) &&
            (!m.clientMessageId || !serverClientIds.has(m.clientMessageId))
        );
        const mergedMessages = [...serverMsgs, ...unsentOrFailed].sort((a, b) =>
          a.timestamp.localeCompare(b.timestamp)
        );
        return {
          ...prev,
          chatThreads: nextThreads,
          chatMessages: mergedMessages,
        };
      });
    };

    const connectStream = async () => {
      try {
        const stateRes = await fetch('/api/connect/state', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (stateRes.ok) {
          const data = await stateRes.json();
          mergeServerConnectState(data);
        }

        const streamRes = await fetch('/api/connect/stream', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!streamRes.ok || !streamRes.body) {
          throw new Error('SSE unavailable');
        }
        setConnectConnectionStatus('CONNECTED');

        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            let eventName = 'message';
            let dataStr = '';
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (!dataStr) continue;
            try {
              const data = JSON.parse(dataStr);
              if (eventName === 'ready' || eventName === 'presence:update') {
                if (Array.isArray(data.onlineUserIds)) {
                  setOnlineUserIds(data.onlineUserIds);
                }
              } else if (eventName === 'message:created' && data.message) {
                const incoming = data.message as ChatMessage;
                setState((prev) => {
                  const exists = prev.chatMessages.some(
                    (m) =>
                      m.id === incoming.id ||
                      (incoming.clientMessageId && m.clientMessageId === incoming.clientMessageId)
                  );
                  if (exists) {
                    return {
                      ...prev,
                      chatMessages: prev.chatMessages.map((m) =>
                        m.id === incoming.id ||
                        (incoming.clientMessageId && m.clientMessageId === incoming.clientMessageId)
                          ? incoming
                          : m
                      ),
                    };
                  }
                  return { ...prev, chatMessages: [...prev.chatMessages, incoming] };
                });
              } else if (eventName === 'message:updated' && data.message) {
                const updated = data.message as ChatMessage;
                setState((prev) => ({
                  ...prev,
                  chatMessages: prev.chatMessages.map((m) => (m.id === updated.id ? updated : m)),
                }));
              } else if ((eventName === 'channel:created' || eventName === 'channel:updated') && data.thread) {
                const th = data.thread as ChatThreadMeta;
                setState((prev) => {
                  const existing = prev.chatThreads || [];
                  const has = existing.some((t) => t.id === th.id);
                  return {
                    ...prev,
                    chatThreads: has
                      ? existing.map((t) => (t.id === th.id ? th : t))
                      : [...existing, th],
                  };
                });
              } else if (eventName === 'typing:update' && data.threadId) {
                setTypingByThread((prev) => ({
                  ...prev,
                  [data.threadId]: Array.isArray(data.activeTypers) ? data.activeTypers : [],
                }));
              } else if (eventName === 'read:updated' && data.threadId && data.userId) {
                setState((prev) => ({
                  ...prev,
                  chatMessages: prev.chatMessages.map((m) =>
                    m.channel === data.threadId
                      ? { ...m, readBy: { ...(m.readBy || {}), [data.userId]: data.readAt } }
                      : m
                  ),
                }));
              }
            } catch {
              // ignore malformed SSE frame
            }
          }
        }
      } catch {
        if (!closed) {
          setConnectConnectionStatus(navigator.onLine ? 'RECONNECTING' : 'OFFLINE');
          reconnectTimer = window.setTimeout(connectStream, 4000);
        }
      }
    };

    connectStream();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      controller.abort();
    };
  }, [cloudAuthActive, state.isAuthenticated, state.sessionToken, currentUser.id]);

  // Unified Firestore Cloud Sync for 15 concurrent staff:
  // 1) Company settings & active user directory sync
  useEffect(() => {
    if (!cloudAuthActive || !state.isAuthenticated || !state.currentUserId) return;
    let cancelled = false;

    confirmedCompanyRef.current = undefined;
    const unsubscribeSettings = subscribeCompanySettings((cloudSettings) => {
      if (cancelled) return;
      confirmedCompanyRef.current = cloudSettings;
      if (cloudSettings) {
          setState((prev) => {
            const nextUsdToCurrency = {
              ...prev.company.usdToCurrency,
              VND: cloudSettings.usdToVnd || prev.company.usdToCurrency.VND,
              EUR: cloudSettings.usdToEur || prev.company.usdToCurrency.EUR,
              CNY: cloudSettings.usdToCny || prev.company.usdToCurrency.CNY,
              SGD: cloudSettings.usdToSgd || prev.company.usdToCurrency.SGD,
              JPY: cloudSettings.usdToJpy || prev.company.usdToCurrency.JPY,
              USD: 1,
            };
            const nextRatesToUsd = {
              USD: 1,
              VND: nextUsdToCurrency.VND > 0 ? 1 / nextUsdToCurrency.VND : prev.company.exchangeRatesToUsd.VND,
              EUR: nextUsdToCurrency.EUR > 0 ? 1 / nextUsdToCurrency.EUR : prev.company.exchangeRatesToUsd.EUR,
              CNY: nextUsdToCurrency.CNY > 0 ? 1 / nextUsdToCurrency.CNY : prev.company.exchangeRatesToUsd.CNY,
              SGD: nextUsdToCurrency.SGD > 0 ? 1 / nextUsdToCurrency.SGD : prev.company.exchangeRatesToUsd.SGD,
              JPY: nextUsdToCurrency.JPY > 0 ? 1 / nextUsdToCurrency.JPY : prev.company.exchangeRatesToUsd.JPY,
            };
            return {
              ...prev,
              company: {
                ...prev.company,
                companyName: cloudSettings.companyName || prev.company.companyName,
                minMarginApprovalPct: cloudSettings.minMarginApprovalPct,
                maxDiscountNoApprovalPct: cloudSettings.maxDiscountNoApprovalPct,
                enforceMakerCheckerProfit: cloudSettings.enforceMakerCheckerProfit,
                usdToCurrency: nextUsdToCurrency,
                exchangeRatesToUsd: nextRatesToUsd,
              },
            };
          });
      }
    }, () => {
      if (cancelled) return;
      confirmedCompanyRef.current = undefined;
      setCloudSyncIssue('Chưa nhận được cấu hình công ty đã xác nhận. Không thể lưu thay đổi cấu hình lúc này.');
    });
    const actor = latestStateRef.current.users.find((user) => user.id === latestStateRef.current.currentUserId);
    const unsubscribeDirectory = subscribeWorkspaceUsers(actor?.role === 'super_admin', (cloudUsers) => {
      if (cancelled) return;
      setState((prev) => {
        const users = cloudUsers.map((cu): UserAccount => {
          const old = prev.users.find((user) => user.id === cu.uid);
          return {
            id: cu.uid, name: cu.displayName || 'Sunrise Staff', email: cu.uid === prev.currentUserId ? old?.email || '' : '',
            role: cu.role, departmentId: cu.departmentId, managerId: cu.managerId || undefined,
            title: cu.title || 'Staff', avatarUrl: cu.photoUrl, phone: cu.uid === prev.currentUserId ? old?.phone || '' : '',
            mfaEnabled: old?.mfaEnabled ?? false, status: cu.status === 'ACTIVE' ? 'ACTIVE' : cu.status === 'PENDING' ? 'INVITED' : 'LOCKED',
            lastLoginAt: old?.lastLoginAt || '', commissionRate: old?.commissionRate ?? 0.08,
          };
        });
        const me = prev.users.find((user) => user.id === prev.currentUserId);
        if (me && !users.some((user) => user.id === me.id)) users.unshift(me);
        return { ...prev, users };
      });
      // Directory ACTIVE status is not presence evidence for colleagues.
      setOnlineUserIds(navigator.onLine ? [latestStateRef.current.currentUserId] : []);
    }, () => setCloudSyncIssue('Không tải được danh bạ phân quyền. Đồng bộ sẽ giữ giới hạn hiện tại.'),
    actor?.role === 'sales_manager' ? actor.id : undefined);
    return () => { cancelled = true; confirmedCompanyRef.current = undefined; unsubscribeSettings(); unsubscribeDirectory(); };
  }, [cloudAuthActive, state.isAuthenticated, state.currentUserId, currentUser.role]);

  const cloudScopeKey = useMemo(() => JSON.stringify({
    uid: state.currentUserId, role: currentUser.role, departmentId: currentUser.departmentId,
    owners: getManagedSalesTeamIds(currentUser, state.users),
  }), [state.currentUserId, currentUser, state.users]);

  const crm = useCustomerWorkflow({ enabled: cloudAuthActive && state.isAuthenticated,
    actor: currentUser, users: state.users, scopeKey: cloudScopeKey, lang: prefs.lang });

  // 2) Complete, scoped snapshots. Account/team changes clear the old projection before new reads.
  useEffect(() => {
    const generation = ++cloudGenerationRef.current;
    cloudHydratedRef.current = false;
    cloudUploadInFlightRef.current = false;
    if (cloudRetryTimerRef.current !== null) window.clearTimeout(cloudRetryTimerRef.current);
    if (!cloudAuthActive || !state.isAuthenticated || !state.currentUserId) return;
    const snap = latestStateRef.current;
    const actor = snap.users.find((user) => user.id === snap.currentUserId);
    if (!actor) return;
    const drafts = collectPendingCloudDrafts(snap, cloudConfirmedRef.current);
    if (drafts.length) preserveCloudRecovery(actor.id, 'SCOPE_REFRESH', drafts);
    cloudConfirmedRef.current = new Map();
    lastSyncedSigRef.current = new Map();
    setState((previous) => clearCloudProjection(previous));
    setCloudSyncIssue(drafts.length
      ? 'Phạm vi truy cập vừa thay đổi. Bản nháp chưa xác nhận đã được giữ trong phần recoveryDrafts của tệp sao lưu để rà soát.' + cloudRecoveryWarning(actor.id)
      : cloudRecoveryWarning(actor.id) || null);
    const unsubscribe = subscribeWorkspaceRecords((envelopes, meta) => {
      if (generation !== cloudGenerationRef.current || meta.fromCache) return;
      const previousConfirmed = cloudConfirmedRef.current;
      const nextConfirmed = new Map(envelopes.map((row) => [`${row.kind}::${row.entityId}`, row]));
      setState((previous) => {
        const next = { ...previous };
        let changed = false;
        for (const [stateKey, kind] of Object.entries(WORKSPACE_COLLECTION_TO_KIND) as [SyncedStateKey, WorkspaceRecordKind][]) {
          const oldRows = new Map<string, ProjectionRecord>();
          for (const row of previousConfirmed.values()) if (row.kind === kind) {
            oldRows.set(row.entityId, { id: row.entityId, value: JSON.parse(row.payload), signature: row.payload, deleted: row.deleted });
          }
          const remoteRows = envelopes.filter((row) => row.kind === kind).map((row) => ({
            id: row.entityId, value: JSON.parse(row.payload), signature: row.payload, deleted: row.deleted,
          }));
          const currentList = (Array.isArray(previous[stateKey]) ? previous[stateKey] : []) as unknown[];
          const projection = reconcileWorkspaceItems(currentList, remoteRows, oldRows,
            (value) => getEntityId(kind, value), (value) => serializeWorkspaceItem(kind, value));
          if (projection.conflicts.length) {
            preserveCloudRecovery(actor.id, 'CONCURRENT_OR_SCOPE_CHANGE', projection.conflicts.map((conflict) => ({ kind, ...conflict })));
            setCloudSyncIssue('Dữ liệu đã đổi trên máy khác hoặc quyền truy cập đã thay đổi. Bản nháp được giữ trong tệp sao lưu; hãy rà soát trước khi ghi lại.' + cloudRecoveryWarning(actor.id));
          }
          if (kind === 'chat_message') (projection.items as ChatMessage[]).sort((left, right) => (left.timestamp || '').localeCompare(right.timestamp || ''));
          if (JSON.stringify(currentList) !== JSON.stringify(projection.items)) changed = true;
          (next as unknown as Record<string, unknown>)[stateKey] = projection.items;
        }
        return changed ? next : previous;
      });
      cloudConfirmedRef.current = nextConfirmed;
      lastSyncedSigRef.current = new Map(envelopes.map((row) => [`${row.kind}::${row.entityId}`, row.deleted ? '__DELETED__' : row.payload]));
      cloudHydratedRef.current = true;
    }, (status) => {
      if (generation !== cloudGenerationRef.current) return;
      if (status === 'CONNECTED') { cloudReadRetryCountRef.current = 0; setConnectConnectionStatus(navigator.onLine ? 'CONNECTED' : 'OFFLINE'); }
      else {
        cloudHydratedRef.current = false;
        const drafts = collectPendingCloudDrafts(latestStateRef.current, cloudConfirmedRef.current);
        if (drafts.length) preserveCloudRecovery(actor.id, 'READ_ACCESS_FAILED', drafts);
        cloudConfirmedRef.current.clear();
        lastSyncedSigRef.current.clear();
        setState((previous) => clearCloudProjection(previous));
        if (status === 'ERROR' && cloudReadRetryCountRef.current < 3) {
          const delay = [2000, 5000, 15000][cloudReadRetryCountRef.current++];
          cloudRetryTimerRef.current = window.setTimeout(() => setCloudReadRetry((value) => value + 1), delay);
        }
        setConnectConnectionStatus(navigator.onLine ? 'RECONNECTING' : 'OFFLINE');
        setCloudSyncIssue((status === 'MIGRATION_REQUIRED'
          ? 'Dữ liệu đám mây chưa hoàn tất chuyển đổi schema v2. Chưa gửi thay đổi từ máy này; cần hoàn tất kế hoạch chuyển đổi đã kiểm tra.'
          : 'Không thể đồng bộ phạm vi được cấp quyền. Chưa xác nhận lưu; bản nháp vẫn được giữ trên máy này.') + cloudRecoveryWarning(actor.id));
      }
    }, { uid: actor.id, name: actor.name, role: actor.role, departmentId: actor.departmentId }, snap.users);
    return () => { unsubscribe(); cloudHydratedRef.current = false; ++cloudGenerationRef.current; };
  }, [cloudAuthActive, state.isAuthenticated, cloudScopeKey, cloudReadRetry]);

  // 3) Only acknowledge server-confirmed writes. Stale revisions fail atomically and remain recoverable.
  useEffect(() => {
    if (!cloudAuthActive || !state.isAuthenticated || !cloudHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      if (cloudUploadInFlightRef.current || !cloudHydratedRef.current) return;
      const snap = latestStateRef.current;
      const actor = snap.users.find((user) => user.id === snap.currentUserId);
      if (!actor) return;
      const generation = cloudGenerationRef.current;
      const diffs: WorkspaceDiffEntry[] = [];
      const seen = new Set<string>();
      for (const [stateKey, kind] of Object.entries(WORKSPACE_COLLECTION_TO_KIND) as [SyncedStateKey, WorkspaceRecordKind][]) {
        const list = (Array.isArray(snap[stateKey]) ? snap[stateKey] : []) as unknown[];
        for (const item of list) {
          const id = getEntityId(kind, item);
          if (!id) continue;
          const key = `${kind}::${id}`;
          seen.add(key);
          if (!canRoleWriteWorkspaceKind(actor.role, actor.role === 'super_admin', kind)) continue;
          const payload = serializeWorkspaceItem(kind, item);
          const old = cloudConfirmedRef.current.get(key);
          if (old?.payload !== payload || old.deleted) diffs.push({ kind, entityId: id, payload, deleted: false, previous: old?.storage });
        }
      }
      for (const [key, old] of cloudConfirmedRef.current) {
        if (old.deleted || seen.has(key) || !canRoleWriteWorkspaceKind(actor.role, actor.role === 'super_admin', old.kind)) continue;
        // Keep the complete old payload in tombstones so ownership and audit data remain verifiable.
        diffs.push({ kind: old.kind, entityId: old.entityId, payload: old.payload, deleted: true, previous: old.storage });
      }
      if (!diffs.length) return;
      cloudUploadInFlightRef.current = true;
      const endSync = beginSync();
      void flushWorkspaceDiffs(diffs, { uid: actor.id, name: actor.name, role: actor.role, departmentId: actor.departmentId }).then((result) => {
        if (generation !== cloudGenerationRef.current) return;
        for (const ack of result.acknowledged) {
          const current = cloudConfirmedRef.current.get(ack.key);
          if (current && current.storage.revision > ack.storage.revision) continue;
          cloudConfirmedRef.current.set(ack.key, {
            docId: current?.docId || '', kind: ack.storage.kind, entityId: ack.storage.entityId,
            payload: ack.payload, deleted: ack.deleted, updatedBy: actor.id, updatedByName: actor.name, storage: ack.storage,
          });
          lastSyncedSigRef.current.set(ack.key, ack.deleted ? '__DELETED__' : ack.payload);
        }
        const acknowledgedMessages = new Set(result.acknowledged.filter((item) => item.storage.kind === 'chat_message' && !item.deleted).map((item) => item.storage.entityId));
        const failedMessages = new Set(result.failed.filter((item) => item.key.startsWith('chat_message::')).map((item) => item.key.slice('chat_message::'.length)));
        if (acknowledgedMessages.size || failedMessages.size) setState((previous) => {
          const chatMessages = applyChatDeliveryReceipts(previous.chatMessages, acknowledgedMessages, failedMessages);
          return chatMessages === previous.chatMessages ? previous : { ...previous, chatMessages };
        });
        if (result.failed.length) {
          preserveCloudRecovery(actor.id, 'UNACKNOWLEDGED_BATCH', diffs.filter((item) => result.failed.some((failure) => failure.key === `${item.kind}::${item.entityId}`)));
          const needsFileCommand = result.failed.some((failure) => String(failure.reason) === 'COMMAND_REQUIRED');
          const needsLegacyImport = result.failed.some((failure) => failure.message?.includes('FILE_MIGRATION_REQUIRED'));
          setCloudSyncIssue((needsLegacyImport
            ? 'Bản ghi còn tệp gốc dạng cũ trên máy chủ. Hãy dùng nút khôi phục/tải tệp cũ trước khi sửa tin nhắn; bản gốc chưa bị xóa. '
            : needsFileCommand
            ? 'Chứng từ chưa có xác nhận tải tệp gốc. Hãy dùng nút tải tệp/thêm phiên bản trong Kho chứng từ; bản nháp metadata chưa được lưu lên máy chủ. '
            : `${result.failed.length} bản ghi chưa được máy chủ xác nhận. Bản nháp đã giữ để kiểm tra quyền hoặc xung đột; chưa tính là đồng bộ thành công. `) + cloudRecoveryWarning(actor.id));
          if (result.failed.every((failure) => failure.reason === 'NETWORK') && cloudRetryCountRef.current < 3) {
            const delay = [2000, 5000, 15000][cloudRetryCountRef.current++];
            cloudRetryTimerRef.current = window.setTimeout(() => setCloudSyncRetry((value) => value + 1), delay);
          }
        } else { cloudRetryCountRef.current = 0; setCloudSyncIssue(cloudRecoveryWarning(actor.id) || null); }
      }).finally(() => {
        if (generation === cloudGenerationRef.current) cloudUploadInFlightRef.current = false;
        endSync();
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [cloudAuthActive, state, beginSync, cloudSyncRetry]);

  // Local cross-tab BroadcastChannel sync for workspace messages
  useEffect(() => {
    if (cloudAuthActive || typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel('sunrise_os_local_chat');
    bc.onmessage = (ev: MessageEvent) => {
      const payload = ev.data;
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'CHAT_MESSAGE' && payload.message) {
        const incoming = payload.message as ChatMessage;
        setState((prev) => {
          const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
          const thread = (prev.chatThreads || []).find((t) => t.id === incoming.channel);
          if (thread && !canUserAccessThread(actor, thread)) return prev;
          if (
            prev.chatMessages.some(
              (m) =>
                m.id === incoming.id ||
                (incoming.clientMessageId && m.clientMessageId === incoming.clientMessageId)
            )
          ) {
            return prev;
          }
          return { ...prev, chatMessages: [...prev.chatMessages, incoming] };
        });
      } else if (payload.type === 'CHAT_CHANNEL' && payload.thread) {
        const thread = payload.thread as ChatThreadMeta;
        setState((prev) => {
          const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
          if (!canUserAccessThread(actor, thread)) return prev;
          const existing = prev.chatThreads || DEFAULT_CHAT_THREADS;
          if (existing.some((t) => t.id === thread.id)) return prev;
          return { ...prev, chatThreads: [...existing, thread] };
        });
      }
    };
    return () => bc.close();
  }, [cloudAuthActive]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const can = useCallback(
    (perm: Permission) => hasPermission(currentUser.role, perm),
    [currentUser.role]
  );

  const appendAudit = useCallback(
    (
      prev: BusinessOsState,
      module: AuditLog['module'],
      action: string,
      summary: string,
      entityId?: string,
      severity: AuditLog['severity'] = 'INFO'
    ): AuditLog[] => {
      const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
      const entry: AuditLog = {
        id: `aud-${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        userId: actor.id,
        userName: actor.name,
        role: actor.role,
        module,
        action,
        entityId,
        summary,
        severity,
        ipAddress: '118.69.184.22',
      };
      return [entry, ...prev.auditLogs].slice(0, 150);
    },
    []
  );

  const logAudit = useCallback(
    (
      module: AuditLog['module'],
      action: string,
      summary: string,
      entityId?: string,
      severity: AuditLog['severity'] = 'INFO'
    ) => {
      setState((prev) => ({
        ...prev,
        auditLogs: appendAudit(prev, module, action, summary, entityId, severity),
      }));
    },
    [appendAudit]
  );

  const switchUserById = useCallback(
    (userId: string) => {
      if (cloudAuthActiveRef.current) return;
      setState((prev) => {
        const target = prev.users.find((u) => u.id === userId);
        if (!target) return prev;
        const next: BusinessOsState = {
          ...prev,
          currentUserId: target.id,
          isAuthenticated: true,
          sessionToken: null, // Trigger fresh HMAC preview-token fetch for switched persona
        };
        next.auditLogs = appendAudit(
          next,
          'auth',
          'ROLE_SWITCH',
          `Chuyển phiên làm việc sang ${target.name} (${target.role})`,
          target.id,
          'INFO'
        );
        return next;
      });
      pushToast({
        title: prefs.lang === 'vi' ? 'Đã chuyển tài khoản kiểm thử' : 'Switched active persona',
        tone: 'info',
      });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const signOut = useCallback(() => {
    const wasCloud = cloudAuthActiveRef.current;
    setPendingEmailDraft(null);
    if (wasCloud) {
      const drafts = collectPendingCloudDrafts(latestStateRef.current, cloudConfirmedRef.current);
      if (drafts.length) preserveCloudRecovery(latestStateRef.current.currentUserId, 'SIGNED_OUT_DRAFTS', drafts);
    }
    ++cloudGenerationRef.current;
    cloudHydratedRef.current = false;
    cloudConfirmedRef.current.clear();
    lastSyncedSigRef.current.clear();
    setCloudSyncIssue(null);
    cloudAuthActiveRef.current = false;
    setCloudAuthActive(false);
    try {
      sessionStorage.removeItem('sunrise_session_token_v1');
    } catch {
      // ignore
    }
    setState((prev) => ({
      ...(wasCloud ? clearCloudProjection(prev) : prev),
      isAuthenticated: false,
      sessionToken: null,
      auditLogs: wasCloud ? [] : appendAudit(prev, 'auth', 'SIGN_OUT', 'Đăng xuất phiên làm việc hiện tại'),
    }));
  }, [appendAudit]);

  const signInWithCredentials = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data.error || 'Authentication failed' };
        }
        try {
          if (typeof data.token === 'string') {
            sessionStorage.setItem('sunrise_session_token_v1', data.token);
          }
        } catch {
          // ignore
        }
        setState((prev) => {
          const matched = prev.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) || prev.users[0];
          const next: BusinessOsState = {
            ...prev,
            currentUserId: matched.id,
            isAuthenticated: true,
            sessionToken: data.token,
          };
          next.auditLogs = appendAudit(
            next,
            'auth',
            'SIGN_IN',
            `Đăng nhập thành công (${matched.email})`,
            matched.id,
            'INFO'
          );
          return next;
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server' };
      }
    },
    [appendAudit]
  );

  const syncCloudUser = useCallback(
    (cloudUser: {
      uid: string;
      name: string;
      email: string;
      role: RoleId;
      departmentId: string;
      managerId?: string;
      title?: string;
      photoUrl?: string;
    }) => {
      const enteringCloud = !cloudAuthActiveRef.current || latestStateRef.current.currentUserId !== cloudUser.uid;
      if (enteringCloud) {
        setPendingEmailDraft(null);
        const previous = latestStateRef.current;
        preserveCloudRecovery(previous.currentUserId, 'BEFORE_CLOUD_SIGN_IN', cloudAuthActiveRef.current ? collectPendingCloudDrafts(previous, cloudConfirmedRef.current) : previous);
        ++cloudGenerationRef.current;
        cloudHydratedRef.current = false;
        cloudConfirmedRef.current.clear();
      }
      cloudAuthActiveRef.current = true;
      setCloudAuthActive(true);
      setState((prev) => {
        const existingIdx = prev.users.findIndex((u) => u.id === cloudUser.uid);
        const mappedAccount: UserAccount =
          existingIdx >= 0
            ? {
                ...prev.users[existingIdx],
                name: cloudUser.name,
                email: cloudUser.email,
                role: cloudUser.role,
                departmentId: cloudUser.departmentId,
                managerId: cloudUser.managerId || undefined,
                status: 'ACTIVE',
                title: cloudUser.title || prev.users[existingIdx].title,
                avatarUrl: cloudUser.photoUrl || prev.users[existingIdx].avatarUrl,
              }
            : {
                id: cloudUser.uid,
                name: cloudUser.name,
                email: cloudUser.email,
                role: cloudUser.role,
                departmentId: cloudUser.departmentId,
                ...(cloudUser.managerId ? { managerId: cloudUser.managerId } : {}),
                title: cloudUser.title || 'Staff',
                avatarUrl:
                  cloudUser.photoUrl ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(cloudUser.name)}&background=0b6fa4&color=fff`,
                phone: '',
                mfaEnabled: true,
                status: 'ACTIVE',
                lastLoginAt: new Date().toISOString(),
                commissionRate: 0.08,
              };

        let alreadyPurged = false;
        try {
          alreadyPurged = localStorage.getItem(DEMO_USERS_PURGED_KEY) === '1';
        } catch {
          alreadyPurged = false;
        }
        const isRealCloudEmail = !DEMO_TEST_USER_EMAILS.has(cloudUser.email.trim().toLowerCase());
        const shouldPurgeDemo = isRealCloudEmail && !alreadyPurged && prev.users.some((u) => isDemoTestUser(u));

        const alreadySynced =
          prev.isAuthenticated &&
          prev.currentUserId === cloudUser.uid &&
          existingIdx >= 0 &&
          prev.users[existingIdx].role === cloudUser.role &&
          prev.users[existingIdx].name === cloudUser.name &&
          prev.users[existingIdx].managerId === mappedAccount.managerId &&
          !shouldPurgeDemo;
        if (alreadySynced) return prev;

        const baseUsers = shouldPurgeDemo
          ? prev.users.filter((u) => !isDemoTestUser(u) || u.id === cloudUser.uid)
          : [...prev.users];
        if (shouldPurgeDemo) {
          try {
            localStorage.setItem(DEMO_USERS_PURGED_KEY, '1');
          } catch {
            // ignore storage write error
          }
        }
        const nextIdx = baseUsers.findIndex((u) => u.id === cloudUser.uid);
        if (nextIdx >= 0) baseUsers[nextIdx] = mappedAccount;
        else baseUsers.unshift(mappedAccount);

        return {
          ...(enteringCloud ? prepareCloudSession(prev, mappedAccount) : prev.users[existingIdx]?.role !== cloudUser.role || prev.users[existingIdx]?.managerId !== mappedAccount.managerId ? clearCloudProjection(prev) : prev),
          users: enteringCloud ? [mappedAccount] : baseUsers,
          currentUserId: cloudUser.uid,
          sessionToken: null,
          isAuthenticated: true,
        };
      });
    },
    []
  );

  const revokeSession = useCallback(
    (sessionId: string) => {
      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.filter((s) => s.id !== sessionId),
        auditLogs: appendAudit(prev, 'auth', 'SESSION_REVOKED', `Thu hồi phiên đăng nhập ${sessionId}`, sessionId, 'WARNING'),
      }));
      pushToast({ title: prefs.lang === 'vi' ? 'Đã thu hồi phiên làm việc' : 'Session revoked', tone: 'success' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const setDisplayCurrency = useCallback((displayCurrency: CurrencyCode) => {
    setState((prev) => ({
      ...prev,
      company: { ...prev.company, displayCurrency },
    }));
  }, []);

  const requireCrmCloudSession = useCallback((customerId?: string) => {
    const snapshot = latestStateRef.current;
    const actor = snapshot.users.find((user) => user.id === snapshot.currentUserId);
    if (!cloudAuthActiveRef.current || !snapshot.isAuthenticated || !cloudHydratedRef.current || actor?.status !== 'ACTIVE') {
      throw new CrmApiError('CLOUD_NOT_READY', 'Đang chờ dữ liệu đám mây / Waiting for the cloud workspace.');
    }
    const session = captureCrmSession(actor.id);
    const generation = cloudGenerationRef.current;
    const stored = customerId ? cloudConfirmedRef.current.get(`customer::${customerId}`) : undefined;
    if (customerId) {
      const customer = snapshot.customers.find((item) => item.id === customerId);
      if (!customer || !stored || stored.deleted) throw new CrmApiError('CLOUD_NOT_READY', 'Khách hàng chưa được máy chủ xác nhận / Customer is not confirmed by the server.');
      if (serializeWorkspaceItem('customer', customer) !== stored.payload) {
        throw new CrmApiError('LOCAL_CHANGES_PENDING', 'Khách hàng còn thay đổi chưa đồng bộ / Customer has pending local changes.');
      }
    }
    return { actor, stored, assertCurrent() {
      session.assertCurrent();
      if (generation !== cloudGenerationRef.current || !cloudAuthActiveRef.current ||
        !latestStateRef.current.isAuthenticated || latestStateRef.current.currentUserId !== actor.id) {
        throw new CrmApiError('AUTH_SESSION_CHANGED', 'Phiên hoặc phạm vi truy cập đã thay đổi / Session or access scope changed.');
      }
    } };
  }, []);

  // The scoped snapshot remains the single projection writer. An HTTP acknowledgement must
  // never turn into a new generic Firestore create or resurrect a record after scope removal.
  const addCustomer = useCallback(async (customer: CreateCustomerInput): Promise<Customer> => {
    const session = requireCrmCloudSession();
    const endSync = beginSync();
    try {
      const result = await crmClient.createCustomer(customer);
      session.assertCurrent();
      pushToast({ title: prefs.lang === 'vi' ? 'Máy chủ đã lưu khách hàng mới' : 'Customer saved on the server', tone: 'success' });
      return result.customer;
    } finally { endSync(); }
  }, [requireCrmCloudSession, beginSync, prefs.lang, pushToast]);

  const updateCustomerIdentity = useCallback(async (customerId: string, identity: { taxCode: string; country: string }): Promise<Customer> => {
    const session = requireCrmCloudSession(customerId);
    const endSync = beginSync();
    try {
      const result = await crmClient.updateIdentity(customerId, { ...identity, expectedRevision: session.stored!.storage.revision });
      session.assertCurrent();
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật mã số thuế' : 'Tax identity updated', tone: 'success' });
      return result.customer;
    } finally { endSync(); }
  }, [requireCrmCloudSession, beginSync, prefs.lang, pushToast]);

  const updateCustomerStage = useCallback(
    (customerId: string, stage: LeadStage) => {
      setState((prev) => {
        const target = prev.customers.find((c) => c.id === customerId);
        return {
          ...prev,
          customers: prev.customers.map((c) =>
            c.id === customerId ? { ...c, stage, isLead: stage !== 'WON' } : c
          ),
          auditLogs: appendAudit(
            prev,
            'crm',
            'PIPELINE_UPDATED',
            `Cập nhật giai đoạn ${target?.companyName || customerId} → ${stage}`,
            target?.code
          ),
        };
      });
    },
    [appendAudit]
  );

  const reassignCustomerOwner = useCallback(
    async (customerId: string, newOwnerId: string, reason = ''): Promise<void> => {
      const session = requireCrmCloudSession(customerId);
      const snap = latestStateRef.current;
      const target = snap.customers.find((c) => c.id === customerId);
      const newOwner = snap.users.find((u) => u.id === newOwnerId);
      if (!target || !newOwner || !canReassignCustomerOwner(session.actor, target.ownerId, newOwnerId, snap.users)) {
        throw new CrmApiError('FORBIDDEN', 'Không đủ quyền chuyển khách hàng trong phạm vi này / Reassignment is outside your managed scope.');
      }
      const endSync = beginSync();
      try {
        await crmClient.reassign(customerId, { newOwnerId, reason, expectedRevision: session.stored!.storage.revision });
        session.assertCurrent();
        pushToast({ title: prefs.lang === 'vi' ? `Đã chuyển ${target.companyName} cho ${newOwner.name}`
          : `Reassigned ${target.companyName} to ${newOwner.name}`, tone: 'success' });
      } finally { endSync(); }
    },
    [requireCrmCloudSession, beginSync, prefs.lang, pushToast]
  );

  const addCustomerActivity = useCallback(
    (customerId: string, activity: Omit<CustomerActivity, 'id' | 'authorName'>) => {
      setState((prev) => {
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const newAct: CustomerActivity = {
          ...activity,
          id: `act-${Date.now().toString(36)}`,
          authorName: actor.name,
        };
        return {
          ...prev,
          customers: prev.customers.map((c) =>
            c.id === customerId
              ? {
                  ...c,
                  nextFollowUpDate: activity.nextFollowUpDate || c.nextFollowUpDate,
                  activities: [newAct, ...c.activities],
                }
              : c
          ),
          auditLogs: appendAudit(prev, 'crm', 'ACTIVITY_LOGGED', `Ghi nhận hoạt động ${activity.type} cho khách hàng ${customerId}`, customerId),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã lưu lịch sử tương tác' : 'Activity logged', tone: 'success' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const addRate = useCallback(
    (rate: Omit<FreightRate, 'id' | 'code'>) => {
      setState((prev) => {
        const prefix =
          rate.mode === 'OCEAN_LCL'
            ? 'RT-LCL'
            : rate.mode === 'TRUCKING' || rate.mode === 'INLAND'
            ? 'RT-TRK'
            : 'RT-FCL';
        const code = `${prefix}-${String(prev.rates.length + 1).padStart(3, '0')}`;
        const newRate: FreightRate = { ...rate, id: `rt-${Date.now().toString(36)}`, code };
        return {
          ...prev,
          rates: [newRate, ...prev.rates],
          auditLogs: appendAudit(prev, 'pricing', 'RATE_CREATED', `Thêm biểu giá ${code} (${rate.pol} → ${rate.pod})`, code),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã lưu biểu giá mới' : 'Freight rate saved', tone: 'success' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const importRatesBatch = useCallback(
    (rates: Omit<FreightRate, 'id' | 'code'>[]) => {
      setState((prev) => {
        const start = prev.rates.length + 1;
        const created: FreightRate[] = rates.map((r, i) => ({
          ...r,
          id: `rt-imp-${Date.now().toString(36)}-${i}`,
          code: `RT-IMP-${String(start + i).padStart(3, '0')}`,
        }));
        return {
          ...prev,
          rates: [...created, ...prev.rates],
          auditLogs: appendAudit(prev, 'pricing', 'EXCEL_IMPORT', `Nhập ${created.length} biểu giá từ file Excel`),
        };
      });
      pushToast({
        title: prefs.lang === 'vi' ? `Đã nhập ${rates.length} biểu giá từ Excel` : `Imported ${rates.length} rates from Excel`,
        tone: 'success',
      });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const addRfq = useCallback(
    (rfq: Omit<RfqRequest, 'id' | 'rfqNo' | 'createdAt' | 'status'>) => {
      setState((prev) => {
        const rfqNo = `RFQ-2026-${String(prev.rfqs.length + 90).padStart(3, '0')}`;
        const item: RfqRequest = {
          ...rfq,
          id: `rfq-${Date.now().toString(36)}`,
          rfqNo,
          status: 'OPEN',
          createdAt: new Date().toISOString().slice(0, 10),
        };
        return {
          ...prev,
          rfqs: [item, ...prev.rfqs],
          auditLogs: appendAudit(prev, 'pricing', 'RFQ_CREATED', `Tạo yêu cầu báo giá ${rfqNo} (${rfq.pol} → ${rfq.pod})`, rfqNo),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã tạo yêu cầu RFQ' : 'RFQ submitted', tone: 'success' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const updateRfqStatus = useCallback((rfqId: string, status: RfqRequest['status']) => {
    setState((prev) => ({
      ...prev,
      rfqs: prev.rfqs.map((r) => (r.id === rfqId ? { ...r, status } : r)),
    }));
  }, []);

  const createQuotation = useCallback(
    (quoteInput: Omit<Quotation, 'id' | 'quoteNo' | 'version' | 'versions' | 'createdAt' | 'updatedAt'>): Quotation => {
      const today = new Date().toISOString().slice(0, 10);
      const quoteNo = `QT-2026-${String(state.quotations.length + 414).padStart(4, '0')}`;
      const selectedOpt = quoteInput.options.find((o) => o.id === quoteInput.selectedOptionId) || quoteInput.options[0];
      const fin = calculateQuotationOptionFinancials(selectedOpt, quoteInput, state.company);
      // Quotations no longer require mandatory manager approval; keep requested status (e.g. DRAFT or SENT)
      const initialStatus: Quotation['status'] =
        quoteInput.status === 'PENDING_APPROVAL' ? 'DRAFT' : quoteInput.status;

      const created: Quotation = {
        ...quoteInput,
        id: `qt-${Date.now().toString(36)}`,
        quoteNo,
        version: 1,
        status: initialStatus,
        createdAt: today,
        updatedAt: today,
        versions: [
          {
            version: 1,
            savedAt: today,
            savedBy: currentUser.name,
            changeNote: 'Initial quotation created',
            totalSellUsd: fin.netSellUsd,
            grossProfitUsd: fin.grossProfitUsd,
            netProfitUsd: fin.netProfitUsd,
          },
        ],
      };

      setState((prev) => {
        const nextNotifications = fin.marginWatchFlagged
          ? [
              {
                id: `not-${Date.now().toString(36)}`,
                title: prefs.lang === 'vi' ? 'Theo dõi biên lợi nhuận báo giá' : 'Quotation Margin Watch Alert',
                message: `${quoteNo} (${created.customerName}) · GP ${fin.grossMarginPct.toFixed(1)}% — ${fin.approvalReasons[0] || 'Advisory watch'}`,
                module: 'quotations' as const,
                severity: 'WARNING' as const,
                timestamp: new Date().toISOString(),
                read: false,
              },
              ...prev.notifications,
            ]
          : prev.notifications;

        return {
          ...prev,
          quotations: [created, ...prev.quotations],
          notifications: nextNotifications,
          auditLogs: appendAudit(
            prev,
            'quotations',
            'QUOTATION_CREATED',
            `Tạo báo giá ${quoteNo} (${created.customerName}, Sell $${fin.netSellUsd}, GP $${fin.grossProfitUsd}${fin.marginWatchFlagged ? ' — Margin Watch' : ''})`,
            quoteNo,
            fin.marginWatchFlagged ? 'WARNING' : 'INFO'
          ),
        };
      });

      pushToast({
        title: fin.marginWatchFlagged
          ? prefs.lang === 'vi'
            ? `Đã tạo ${quoteNo} — Đang bật theo dõi biên LN cho Manager`
            : `Created ${quoteNo} — Advisory Margin Watch active`
          : prefs.lang === 'vi'
          ? `Đã tạo báo giá ${quoteNo}`
          : `Created quotation ${quoteNo}`,
        tone: fin.marginWatchFlagged ? 'warning' : 'success',
      });
      return created;
    },
    [appendAudit, currentUser.name, prefs.lang, pushToast, state.company, state.quotations.length]
  );

  const updateQuotation = useCallback(
    (quote: Quotation, changeNote: string) => {
      setState((prev) => {
        const selectedOpt = quote.options.find((o) => o.id === quote.selectedOptionId) || quote.options[0];
        const fin = calculateQuotationOptionFinancials(selectedOpt, quote, prev.company);
        const nextVersion = quote.version + 1;
        const today = new Date().toISOString().slice(0, 10);
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const updated: Quotation = {
          ...quote,
          version: nextVersion,
          updatedAt: today,
          status: ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'].includes(quote.status) ? 'DRAFT' : quote.status,
          approvedBy: undefined, approvedAt: undefined, approvalNote: undefined,
          managerReviewedBy: undefined, managerReviewedAt: undefined, managerWatchNote: undefined,
          versions: [
            ...quote.versions,
            {
              version: nextVersion,
              savedAt: today,
              savedBy: actor.name,
              changeNote,
              totalSellUsd: fin.netSellUsd,
              grossProfitUsd: fin.grossProfitUsd,
              netProfitUsd: fin.netProfitUsd,
            },
          ],
        };
        return {
          ...prev,
          quotations: prev.quotations.map((q) => (q.id === quote.id ? updated : q)),
          auditLogs: appendAudit(
            prev,
            'quotations',
            'QUOTATION_REVISED',
            `Cập nhật ${quote.quoteNo} lên v${nextVersion}: ${changeNote}`,
            quote.quoteNo,
            fin.marginWatchFlagged ? 'WARNING' : 'INFO'
          ),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã lưu phiên bản báo giá mới' : 'Saved new quotation revision', tone: 'success' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const approveQuotation = useCallback(
    (quoteId: string, approve: boolean, note?: string) => {
      if (!can('quotation:approve')) {
        pushToast({ title: prefs.lang === 'vi' ? 'Không đủ quyền ghi nhận đánh giá báo giá' : 'Permission denied for manager quotation review', tone: 'error' });
        return;
      }
      setState((prev) => {
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const target = prev.quotations.find((q) => q.id === quoteId);
        const today = new Date().toISOString().slice(0, 10);
        return {
          ...prev,
          quotations: prev.quotations.map((q) =>
            q.id === quoteId
              ? {
                  ...q,
                  status: approve ? 'APPROVED' : 'REJECTED',
                  approvedBy: actor.name,
                  approvedAt: today,
                  approvalNote: note || (approve ? 'Approved by management' : 'Rejected — revise margin'),
                  managerReviewedBy: actor.name,
                  managerReviewedAt: today,
                  managerWatchNote: note || q.managerWatchNote,
                }
              : q
          ),
          auditLogs: appendAudit(
            prev,
            'quotations',
            approve ? 'QUOTATION_APPROVED' : 'QUOTATION_REJECTED',
            `${approve ? 'Xác nhận' : 'Đánh dấu điều chỉnh'} báo giá ${target?.quoteNo || quoteId}`,
            target?.quoteNo,
            approve ? 'INFO' : 'WARNING'
          ),
        };
      });
      pushToast({
        title: approve
          ? prefs.lang === 'vi' ? 'Đã xác nhận báo giá' : 'Quotation endorsed'
          : prefs.lang === 'vi' ? 'Đã yêu cầu điều chỉnh báo giá' : 'Quotation flagged for revision',
        tone: approve ? 'success' : 'warning',
      });
    },
    [appendAudit, can, prefs.lang, pushToast]
  );

  const reviewQuotation = useCallback(
    (quoteId: string, note?: string) => {
      if (!can('quotation:approve')) {
        pushToast({
          title: prefs.lang === 'vi' ? 'Chỉ Manager / Ban Giám đốc mới có thể ghi nhận rà soát' : 'Only managers can log continuous review notes',
          tone: 'error',
        });
        return;
      }
      const cleanNote = (note || '').trim();
      setState((prev) => {
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const target = prev.quotations.find((q) => q.id === quoteId);
        const today = new Date().toISOString().slice(0, 10);
        const finalNote =
          cleanNote ||
          (prefs.lang === 'vi' ? 'Manager đã rà soát & đang theo dõi liên tục' : 'Reviewed & monitored by management');
        return {
          ...prev,
          quotations: prev.quotations.map((q) =>
            q.id === quoteId
              ? {
                  ...q,
                  managerReviewedBy: actor.name,
                  managerReviewedAt: today,
                  managerWatchNote: finalNote,
                }
              : q
          ),
          auditLogs: appendAudit(
            prev,
            'quotations',
            'QUOTATION_MANAGER_REVIEWED',
            `Manager rà soát liên tục ${target?.quoteNo || quoteId}: ${finalNote}`,
            target?.quoteNo,
            'INFO'
          ),
        };
      });
      pushToast({
        title: prefs.lang === 'vi' ? 'Đã ghi nhận theo dõi báo giá của Manager' : 'Manager review logged',
        tone: 'success',
      });
    },
    [appendAudit, can, prefs.lang, pushToast]
  );

  const markQuotationStatus = useCallback(
    (quoteId: string, status: Quotation['status']) => {
      setState((prev) => {
        const target = prev.quotations.find((q) => q.id === quoteId);
        return {
          ...prev,
          quotations: prev.quotations.map((q) =>
            q.id === quoteId ? { ...q, status, updatedAt: new Date().toISOString().slice(0, 10) } : q
          ),
          auditLogs: appendAudit(prev, 'quotations', 'STATUS_CHANGED', `Đổi trạng thái ${target?.quoteNo} → ${status}`, target?.quoteNo),
        };
      });
    },
    [appendAudit]
  );

  const convertQuotationToShipment = useCallback(
    (quoteId: string) => {
      if (cloudAuthActiveRef.current && !cloudHydratedRef.current) {
        const error = prefs.lang === 'vi' ? 'Chờ đồng bộ dữ liệu trước khi tạo lô hàng.' : 'Wait for workspace synchronization before creating a shipment.';
        pushToast({ title: error, tone: 'warning' });
        return { error };
      }
      const quote = state.quotations.find((q) => q.id === quoteId);
      if (!quote) return { error: 'Quotation not found' };
      if (!['DRAFT', 'WON', 'APPROVED', 'SENT'].includes(quote.status)) {
        return { error: 'Only Draft, Sent, Approved, or Won quotations can be converted' };
      }

      const opsUser = state.users.find((u) => u.role === 'pricing_ops' && u.status === 'ACTIVE')?.name || currentUser.name;
      let result: ReturnType<typeof buildShipmentFromQuotation>;
      try {
        result = buildShipmentFromQuotation(quote, state.shipments, opsUser, state.company);
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : 'Invalid quotation';
        pushToast({
          title: prefs.lang === 'vi'
            ? quote.convertedShipmentId
              ? 'Báo giá đã liên kết với một lô hàng. Kiểm tra lịch sử và đồng bộ trước khi chuyển lại.'
              : 'Chưa thể tạo lô hàng. Kiểm tra phương án, giá cước, số lượng và tỷ giá của báo giá.'
            : error,
          tone: 'error',
        });
        return { error };
      }
      const { shipment, duplicate } = result;
      const hasArchivedShipment = () => [...cloudConfirmedRef.current.values()].some((row) =>
        row.kind === 'shipment' && row.deleted && (row.entityId === shipment.id || row.storage.payload.sourceQuoteId === quote.id));
      if (!duplicate && hasArchivedShipment()) {
        const error = prefs.lang === 'vi' ? 'Lô hàng của báo giá đã được lưu trữ. Kiểm tra lịch sử trước khi tạo lại.' : 'This quotation has an archived shipment. Review its history before recreating it.';
        pushToast({ title: error, tone: 'error' });
        return { error };
      }

      if (duplicate) {
        pushToast({
          title: prefs.lang === 'vi' ? `Bảo vệ trùng lặp (Idempotency): Đã tồn tại ${shipment.jobNo}` : `Duplicate prevented: ${shipment.jobNo} already exists`,
          tone: 'warning',
        });
        return { shipment, duplicate: true };
      }

      setState((prev) => {
        if (hasArchivedShipment() || prev.shipments.some((existing) => existing.id === shipment.id || existing.sourceQuoteId === quote.id)) return prev;
        return {
          ...prev,
          shipments: [shipment, ...prev.shipments],
          quotations: prev.quotations.map((q) =>
            q.id === quote.id ? { ...q, status: 'WON', convertedShipmentId: shipment.id } : q
          ),
          auditLogs: appendAudit(
            prev,
            'shipments',
            'QUOTE_CONVERTED_TO_SHIPMENT',
            `Chuyển đổi ${quote.quoteNo} → Lô hàng ${shipment.jobNo} (Key: ${shipment.idempotencyKey})`,
            shipment.jobNo,
            'INFO'
          ),
        };
      });

      pushToast({
        title: prefs.lang === 'vi' ? `Đã tạo lô hàng ${shipment.jobNo} từ ${quote.quoteNo}` : `Created shipment ${shipment.jobNo} from ${quote.quoteNo}`,
        tone: 'success',
      });
      return { shipment, duplicate: false };
    },
    [appendAudit, currentUser.name, prefs.lang, pushToast, state.company, state.quotations, state.shipments, state.users]
  );

  const isShipmentCloudConfirmed = useCallback((shipmentId: string): boolean => {
    const snapshot = latestStateRef.current;
    const target = snapshot.shipments.find((shipment) => shipment.id === shipmentId);
    const actor = snapshot.users.find((user) => user.id === snapshot.currentUserId);
    const stored = cloudConfirmedRef.current.get(`shipment::${shipmentId}`);
    if (!cloudAuthActiveRef.current || !cloudHydratedRef.current || !snapshot.isAuthenticated || actor?.status !== 'ACTIVE'
      || !target || !stored || stored.deleted || !canAccessSalesScopedRecord(actor, target.salesOwnerId, snapshot.users)) return false;
    try { captureCrmSession(snapshot.currentUserId).assertCurrent(); } catch { return false; }
    try { return isShipmentBookingPrintConfirmed(target, stored.storage.payload as unknown as Shipment, true); }
    catch { return false; }
  }, []);

  const updateShipmentOperations = useCallback((shipmentId: string, input: ShipmentOperations, expected: ShipmentOperations) => {
    const snapshot = latestStateRef.current;
    const actor = snapshot.users.find((user) => user.id === snapshot.currentUserId);
    const target = snapshot.shipments.find((shipment) => shipment.id === shipmentId);
    if (!snapshot.isAuthenticated || actor?.status !== 'ACTIVE' || !hasPermission(actor.role, 'shipment:write')
      || !target || !canAccessSalesScopedRecord(actor, target.salesOwnerId, snapshot.users)) throw new ShipmentOperationsError('FORBIDDEN');
    if (cloudAuthActiveRef.current && !cloudHydratedRef.current) throw new ShipmentOperationsError('CLOUD_NOT_READY');
    const generation = cloudGenerationRef.current;
    let cloudSession: ReturnType<typeof captureCrmSession> | undefined;
    if (cloudAuthActiveRef.current) {
      try { cloudSession = captureCrmSession(actor.id); cloudSession.assertCurrent(); }
      catch { throw new ShipmentOperationsError('FORBIDDEN'); }
    }
    // Validate against the latest local projection. Remote revision conflicts continue
    // through the existing workspace sync/recovery path, without a parallel writer.
    const desired = readShipmentOperations(applyShipmentOperations(target, input, expected));
    const operationAuditId = `aud-${crypto.randomUUID()}`;
    flushSync(() => setState((previous) => {
      const current = previous.shipments.find((shipment) => shipment.id === shipmentId);
      const currentActor = previous.users.find((user) => user.id === previous.currentUserId);
      if (!previous.isAuthenticated || previous.currentUserId !== actor.id || currentActor?.status !== 'ACTIVE'
        || !hasPermission(currentActor.role, 'shipment:write') || generation !== cloudGenerationRef.current || !current
        || !canAccessSalesScopedRecord(currentActor, current.salesOwnerId, previous.users)
        || !sameShipmentOperations(readShipmentOperations(current), expected)) return previous;
      try { cloudSession?.assertCurrent(); } catch { return previous; }
      return {
        ...previous,
        shipments: previous.shipments.map((shipment) => shipment.id === shipmentId ? applyShipmentOperations(shipment, input, expected) : shipment),
        auditLogs: appendAudit(previous, 'shipments', 'OPERATIONS_UPDATED', `Cập nhật booking / vận hành ${target.jobNo}`, target.jobNo)
          .map((entry, index) => index === 0 ? { ...entry, id: operationAuditId } : entry),
      };
    }));
    const committedState = latestStateRef.current;
    const committed = committedState.shipments.find((shipment) => shipment.id === shipmentId);
    const committedActor = committedState.users.find((user) => user.id === committedState.currentUserId);
    if (!committedState.isAuthenticated || committedState.currentUserId !== actor.id || committedActor?.status !== 'ACTIVE'
      || !hasPermission(committedActor.role, 'shipment:write') || generation !== cloudGenerationRef.current
      || committed && !canAccessSalesScopedRecord(committedActor, committed.salesOwnerId, committedState.users)) {
      throw new ShipmentOperationsError('FORBIDDEN');
    }
    try { cloudSession?.assertCurrent(); } catch { throw new ShipmentOperationsError('FORBIDDEN'); }
    if (!committed || !sameShipmentOperations(readShipmentOperations(committed), desired)
      || !committedState.auditLogs.some((entry) => entry.id === operationAuditId)) throw new ShipmentOperationsError('SHIPMENT_CHANGED');
    pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật thông tin vận hành, đang chờ đồng bộ' : 'Operational details updated; synchronization is pending', tone: 'info' });
  }, [appendAudit, prefs.lang, pushToast]);

  const advanceShipmentMilestone = useCallback(
    (shipmentId: string, milestoneId: string, status: ShipmentStatus) => {
      const today = new Date().toISOString().slice(0, 10);
      setState((prev) => {
        const target = prev.shipments.find((s) => s.id === shipmentId);
        return {
          ...prev,
          shipments: prev.shipments.map((s) => {
            if (s.id !== shipmentId) return s;
            return {
              ...s,
              status,
              atd: status === 'DEPARTED' ? today : s.atd,
              ata: status === 'ARRIVED' ? today : s.ata,
              milestones: s.milestones.map((m) =>
                m.id === milestoneId ? { ...m, completed: true, actualDate: today } : m
              ),
            };
          }),
          auditLogs: appendAudit(
            prev,
            'shipments',
            'MILESTONE_UPDATED',
            `Cập nhật tiến độ lô hàng ${target?.jobNo || shipmentId} → ${status}`,
            target?.jobNo
          ),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật mốc vận chuyển' : 'Milestone updated', tone: 'success' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const updateShipmentActualCost = useCallback(
    (shipmentId: string, costLineId: string, actualBuy: number, actualSell: number) => {
      setState((prev) => {
        const target = prev.shipments.find((s) => s.id === shipmentId);
        return {
          ...prev,
          shipments: prev.shipments.map((s) =>
            s.id === shipmentId
              ? {
                  ...s,
                  profitApproved: false, // Re-open profit approval when actuals change!
                  profitApprovedBy: undefined,
                  profitApprovedAt: undefined,
                  costLines: s.costLines.map((cl) =>
                    cl.id === costLineId ? { ...cl, actualBuy, actualSell } : cl
                  ),
                }
              : s
          ),
          auditLogs: appendAudit(
            prev,
            'shipments',
            'COST_RECONCILED',
            `Điều chỉnh chi phí thực tế lô ${target?.jobNo} (đặt lại trạng thái duyệt Profit)`,
            target?.jobNo,
            'WARNING'
          ),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật đối soát chi phí' : 'Cost reconciliation saved', tone: 'info' });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const addContainerToShipment = useCallback(
    (shipmentId: string, container: Shipment['containers'][number]) => {
      setState((prev) => ({
        ...prev,
        shipments: prev.shipments.map((s) => {
          if (s.id !== shipmentId) return s;
          const containers = registerShipmentContainer(s.containers, container);
          const teu = calculateTeu(containers);
          return { ...s, containers, teu };
        }),
      }));
      pushToast({ title: prefs.lang === 'vi' ? `Đã ghi nhận container ${container.containerNo}` : `Recorded container ${container.containerNo}`, tone: 'success' });
    },
    [prefs.lang, pushToast]
  );

  const approveShipmentProfit = useCallback(
    (shipmentId: string) => {
      const target = state.shipments.find((s) => s.id === shipmentId);
      if (!target) return { ok: false, reason: 'Shipment not found' };

      const check = canApproveShipmentProfit(
        currentUser,
        target.salesOwnerId,
        state.company.enforceMakerCheckerProfit
      );
      if (!check.allowed) {
        pushToast({ title: check.reason || 'Permission denied', tone: 'error' });
        return { ok: false, reason: check.reason };
      }

      const fin = calculateShipmentReconciliation(target, state.company.usdToCurrency);
      setState((prev) => ({
        ...prev,
        shipments: prev.shipments.map((s) =>
          s.id === shipmentId
            ? {
                ...s,
                profitApproved: true,
                profitApprovedBy: currentUser.name,
                profitApprovedAt: new Date().toISOString(),
              }
            : s
        ),
        auditLogs: appendAudit(
          prev,
          'finance',
          'PROFIT_APPROVED',
          `Phê duyệt lợi nhuận ${target.jobNo} — GP: $${fin.actualGrossProfitUsd}, Commission: $${fin.commissionUsd}, Overhead: $${fin.overheadUsd}, Net: $${fin.netProfitUsd}`,
          target.jobNo,
          'INFO'
        ),
      }));
      pushToast({
        title: prefs.lang === 'vi' ? `Đã duyệt lợi nhuận lô ${target.jobNo}` : `Approved profit for ${target.jobNo}`,
        tone: 'success',
      });
      return { ok: true };
    },
    [appendAudit, currentUser, prefs.lang, pushToast, state.company, state.shipments]
  );

  const recordInvoicePayment = useCallback(
    (invoiceId: string, payment: Omit<PaymentRecord, 'id' | 'recordedBy'>, paymentId?: string) => {
      const snapshot = latestStateRef.current;
      const actor = snapshot.users.find((user) => user.id === snapshot.currentUserId);
      const reject = (error: string) => {
        pushToast({ title: error, tone: 'error' });
        return { ok: false, error };
      };
      if (!snapshot.isAuthenticated || !actor || actor.status !== 'ACTIVE' || !hasPermission(actor.role, 'finance:write')) {
        return reject(prefs.lang === 'vi' ? 'Bạn không có quyền ghi nhận thanh toán.' : 'You do not have permission to record payments.');
      }
      if (cloudAuthActiveRef.current && !cloudHydratedRef.current) {
        return reject(prefs.lang === 'vi' ? 'Chờ đồng bộ dữ liệu trước khi ghi nhận thanh toán.' : 'Wait for workspace synchronization before recording a payment.');
      }
      const target = snapshot.invoices.find((invoice) => invoice.id === invoiceId);
      if (!target) return reject(prefs.lang === 'vi' ? 'Không tìm thấy hóa đơn.' : 'Invoice not found.');
      const entry: PaymentRecord = {
        ...payment, id: paymentId ?? `pay-${crypto.randomUUID()}`, recordedBy: actor.name,
      };
      const posting = applyInvoicePayment(target, entry);
      if (!posting.ok) {
        const messages = {
          INVALID_AMOUNT: ['Số tiền phải lớn hơn 0 và có tối đa 2 chữ số thập phân.', 'Enter a positive USD amount with no more than two decimal places.'],
          OVERPAYMENT: ['Số tiền thanh toán vượt số dư còn lại của hóa đơn.', 'The payment exceeds the remaining invoice balance.'],
          INVALID_INVOICE: ['Số dư và lịch sử thanh toán không nhất quán. Cần đối soát hóa đơn trước.', 'The invoice balance and payment ledger need reconciliation before posting.'],
          INVALID_PAYMENT: ['Thông tin thanh toán chưa hợp lệ.', 'The payment details are invalid.'],
          KEY_CONFLICT: ['Lần thanh toán này đã được ghi nhận với nội dung khác. Kiểm tra lịch sử trước khi thử lại.', 'This payment ID was already used with different details. Check payment history before retrying.'],
        };
        return reject(messages[posting.error][prefs.lang === 'vi' ? 0 : 1]);
      }
      if (posting.duplicate) return { ok: true, duplicate: true };
      // These explicit financial actions need their result to reflect the local
      // commit before the caller closes its modal or accepts another payment.
      flushSync(() => setState((prev) => {
        const currentActor = prev.users.find((user) => user.id === actor.id);
        if (!prev.isAuthenticated || prev.currentUserId !== actor.id || currentActor?.status !== 'ACTIVE'
          || !hasPermission(currentActor.role, 'finance:write')) return prev;
        const current = prev.invoices.find((invoice) => invoice.id === invoiceId);
        if (!current) return prev;
        const checked = applyInvoicePayment(current, entry);
        if (!checked.ok || checked.duplicate) return prev;
        return {
          ...prev,
          invoices: prev.invoices.map((invoice) => invoice.id === invoiceId ? checked.invoice : invoice),
          auditLogs: appendAudit(
            prev,
            'finance',
            'PAYMENT_RECORDED',
            `Ghi nhận thanh toán $${checked.payment.amountUsd} cho hóa đơn ${current.invoiceNo}`,
            current.invoiceNo
          ),
        };
      }));
      const committedState = latestStateRef.current;
      const committedActor = committedState.users.find((user) => user.id === actor.id);
      const committedInvoice = committedState.invoices.find((invoice) => invoice.id === invoiceId);
      const committed = committedInvoice ? applyInvoicePayment(committedInvoice, entry) : undefined;
      if (committedState.currentUserId !== actor.id || !committedState.isAuthenticated || committedActor?.status !== 'ACTIVE'
        || !hasPermission(committedActor.role, 'finance:write') || !committed?.ok || !committed.duplicate) {
        return reject(prefs.lang === 'vi' ? 'Thanh toán chưa được ghi nhận. Dữ liệu hoặc quyền truy cập đã thay đổi; kiểm tra lại số dư.' : 'The payment was not recorded. Data or access changed; check the current balance.');
      }
      pushToast({ title: cloudAuthActiveRef.current
        ? prefs.lang === 'vi' ? 'Đã ghi nhận thanh toán cục bộ, đang chờ đồng bộ.' : 'Payment recorded locally; synchronization pending.'
        : prefs.lang === 'vi' ? 'Đã ghi nhận thanh toán' : 'Payment recorded', tone: cloudAuthActiveRef.current ? 'info' : 'success' });
      return { ok: true, duplicate: false };
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const createInvoiceForShipment = useCallback(
    (shipmentId: string, type: 'AR' | 'AP') => {
      const snapshot = latestStateRef.current;
      const actor = snapshot.users.find((user) => user.id === snapshot.currentUserId);
      const reject = (error: string) => {
        pushToast({ title: error, tone: 'error' });
        return { error };
      };
      if (!snapshot.isAuthenticated || !actor || actor.status !== 'ACTIVE' || !hasPermission(actor.role, 'finance:write')) {
        return reject(prefs.lang === 'vi' ? 'Bạn không có quyền phát hành hóa đơn.' : 'You do not have permission to issue invoices.');
      }
      if (cloudAuthActiveRef.current && !cloudHydratedRef.current) {
        return reject(prefs.lang === 'vi' ? 'Chờ đồng bộ dữ liệu trước khi phát hành hóa đơn.' : 'Wait for workspace synchronization before issuing an invoice.');
      }
      const shipment = snapshot.shipments.find((item) => item.id === shipmentId);
      if (!shipment) return reject(prefs.lang === 'vi' ? 'Không tìm thấy lô hàng.' : 'Shipment not found.');
      let result: ReturnType<typeof buildInvoiceFromShipment>;
      try {
        result = buildInvoiceFromShipment(shipment, type, snapshot.invoices, snapshot.company.usdToCurrency);
      } catch (cause) {
        return reject(prefs.lang === 'vi'
          ? 'Chưa thể phát hành hóa đơn. Kiểm tra số tiền và tỷ giá của lô hàng; số tiền phải lớn hơn 0.'
          : cause instanceof Error ? cause.message : 'Unable to issue the invoice.');
      }
      const { invoice, duplicate } = result;
      const hasArchivedInvoice = () => [...cloudConfirmedRef.current.values()].some((row) =>
        row.kind === 'invoice' && row.deleted && (row.entityId === invoice.id
          || (row.storage.payload.shipmentId === shipmentId && row.storage.payload.type === type)));
      if (!duplicate && hasArchivedInvoice()) {
        return reject(prefs.lang === 'vi' ? 'Hóa đơn cho lô hàng này đã được lưu trữ. Kiểm tra lịch sử; không phát hành lại toàn bộ số tiền.' : 'An invoice for this shipment is archived. Review its history before reissuing the full amount.');
      }
      if (duplicate) {
        pushToast({ title: prefs.lang === 'vi' ? `Đã có hóa đơn ${invoice.invoiceNo} cho lô hàng này.` : `Invoice ${invoice.invoiceNo} already exists for this shipment.`, tone: 'warning' });
        return result;
      }
      flushSync(() => setState((prev) => {
        const currentActor = prev.users.find((user) => user.id === actor.id);
        if (!prev.isAuthenticated || prev.currentUserId !== actor.id || currentActor?.status !== 'ACTIVE'
          || !hasPermission(currentActor.role, 'finance:write')
          || hasArchivedInvoice() || prev.invoices.some((existing) => existing.id === invoice.id || (existing.shipmentId === shipmentId && existing.type === type))) return prev;
        return {
          ...prev,
          invoices: [invoice, ...prev.invoices],
          auditLogs: appendAudit(prev, 'finance', 'INVOICE_ISSUED', `Phát hành hóa đơn ${invoice.invoiceNo} ($${invoice.amountUsd}) cho ${shipment.jobNo}`, invoice.invoiceNo),
        };
      }));
      const committedState = latestStateRef.current;
      const committedActor = committedState.users.find((user) => user.id === actor.id);
      const committed = committedState.invoices.find((existing) => existing.shipmentId === shipmentId && existing.type === type);
      if (committedState.currentUserId !== actor.id || !committedState.isAuthenticated || committedActor?.status !== 'ACTIVE'
        || !hasPermission(committedActor.role, 'finance:write') || !committed) {
        return reject(prefs.lang === 'vi' ? 'Hóa đơn chưa được phát hành. Dữ liệu hoặc quyền truy cập đã thay đổi.' : 'The invoice was not issued because data or access changed.');
      }
      if (committed !== invoice) {
        pushToast({ title: prefs.lang === 'vi' ? `Đã có hóa đơn ${committed.invoiceNo} cho lô hàng này.` : `Invoice ${committed.invoiceNo} already exists for this shipment.`, tone: 'warning' });
        return { invoice: committed, duplicate: true };
      }
      pushToast({ title: cloudAuthActiveRef.current
        ? prefs.lang === 'vi' ? `Đã tạo ${invoice.invoiceNo} cục bộ, đang chờ đồng bộ.` : `Invoice ${invoice.invoiceNo} created locally; synchronization pending.`
        : prefs.lang === 'vi' ? `Đã phát hành ${invoice.invoiceNo}` : `Issued ${invoice.invoiceNo}`, tone: cloudAuthActiveRef.current ? 'info' : 'success' });
      return result;
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const updateKpiTarget = useCallback((target: KpiTarget) => {
    setState((prev) => ({
      ...prev,
      kpiTargets: prev.kpiTargets.map((k) => (k.id === target.id ? target : k)),
    }));
    pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật chỉ tiêu KPI' : 'KPI target updated', tone: 'success' });
  }, [prefs.lang, pushToast]);

  const addTask = useCallback(
    (task: Omit<TeamTask, 'id'>) => {
      setState((prev) => ({
        ...prev,
        tasks: [{ ...task, id: `tsk-${Date.now().toString(36)}` }, ...prev.tasks],
      }));
      pushToast({ title: prefs.lang === 'vi' ? 'Đã giao công việc mới' : 'Task created', tone: 'success' });
    },
    [prefs.lang, pushToast]
  );

  const updateTaskStatus = useCallback(
    (taskId: string, status: TeamTask['status']) => {
      let blockedReason: string | undefined;
      setState((prev) => {
        const task = prev.tasks.find((t) => t.id === taskId);
        if (!task) return prev;
        if (status === 'DONE') {
          const check = canCompleteTaskWithBusinessGuard(task, prev, prefs.lang);
          if (!check.allowed) {
            blockedReason = check.reason;
            return prev;
          }
        }
        return {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, status } : t)),
        };
      });
      if (blockedReason) {
        pushToast({
          title: prefs.lang === 'vi' ? 'Chưa đủ điều kiện hoàn thành công việc' : 'Business prerequisite blocked',
          description: blockedReason,
          tone: 'warning',
        });
      }
    },
    [prefs.lang, pushToast]
  );

  const notificationPrefs = state.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;

  const sendChatMessage = useCallback(
    (
      channel: string,
      text: string,
      options?: {
        replyToId?: string;
        parentMessageId?: string;
        linkedRef?: ChatLinkedRef;
        attachments?: ChatAttachment[];
        important?: boolean;
        clientMessageId?: string;
      }
    ) => {
      const clean = sanitizeChatText(text);
      const attachments = options?.attachments || [];
      if (!clean && attachments.length === 0) return;

      if (attachments.length > MAX_CHAT_ATTACHMENTS || attachments.some((attachment) =>
        attachment.uploadStatus !== 'UPLOADED' || !hasPrivateFileReceipt(attachment))) {
        pushToast({ title: prefs.lang === 'vi'
          ? 'Chỉ gửi tối đa 4 tệp đã được máy chủ xác nhận. Hãy tải tệp hoặc thử lại trước khi gửi.'
          : 'Send up to 4 server-confirmed files. Upload or retry the attachments first.', tone: 'error' });
        return;
      }

      // Client-side attachment security check
      for (const att of attachments) {
        const check = validateAttachmentUpload(att.fileName, att.mimeType, att.sizeBytes!);
        if (!check.valid) {
          pushToast({
            title: prefs.lang === 'vi' ? 'Tệp đính kèm không hợp lệ' : 'Invalid attachment',
            description: check.reason,
            tone: 'error',
          });
          return;
        }
      }

      const now = new Date().toISOString();
      const clientMessageId =
        options?.clientMessageId ||
        `cmsg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      let optimisticMsg: ChatMessage | null = null;
      let accessDenied = false;

      setState((prev) => {
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        let threads = prev.chatThreads || [];
        let thread = threads.find((item) => item.id === channel);
        if (!thread && cloudAuthActiveRef.current && channel.startsWith('dm:')) {
          const participantIds = Array.from(new Set(channel.slice(3).split(':')));
          if (participantIds.length === 2 && participantIds.includes(actor.id)
            && participantIds.every((id) => prev.users.some((user) => user.id === id && user.status === 'ACTIVE'))) {
            thread = { id: channel, type: 'DM', channelKind: 'DM', name: 'Direct message', visibility: 'PRIVATE',
              participantIds, adminIds: [], createdBy: actor.id, createdAt: now, companyId: 'sunrise-vn' };
            threads = [...threads, thread];
          }
        }
        if ((cloudAuthActiveRef.current && !thread) || (thread && !canUserAccessThread(actor, thread))) {
          accessDenied = true;
          return prev;
        }
        // Prevent duplicate clientMessageId insertion
        if (prev.chatMessages.some((m) => m.clientMessageId === clientMessageId)) {
          return prev;
        }

        const replyTarget = options?.replyToId
          ? prev.chatMessages.find((m) => m.id === options.replyToId)
          : undefined;
        const mentions = extractMentionsFromText(clean, prev.users);

        const msg: ChatMessage = {
          id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          clientMessageId,
          channel,
          parentMessageId: options?.parentMessageId,
          senderId: actor.id,
          senderName: actor.name,
          senderRole: actor.title,
          text: clean,
          timestamp: now,
          replyToId: replyTarget?.id,
          replyPreview: replyTarget
            ? `${replyTarget.senderName}: ${replyTarget.text.slice(0, 72)}${replyTarget.text.length > 72 ? '...' : ''}`
            : undefined,
          mentions,
          important: Boolean(options?.important),
          deliveryStatus: cloudAuthActiveRef.current || tokenRef.current?.includes('.') ? 'SENDING' : 'SENT',
          readBy: { [actor.id]: now },
          linkedRef: options?.linkedRef,
          attachments:
            attachments.length > 0
              ? stripPrivateFileBytes(attachments)
              : undefined,
        };
        optimisticMsg = msg;

        const notifPrefs = prev.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
        const isMuted = notifPrefs.doNotDisturb || notifPrefs.mutedThreads.includes(channel);
        const mentionsCurrentOrOther = mentions.filter((id) => id !== actor.id);
        let nextNotifications = prev.notifications;
        if (!isMuted && mentionsCurrentOrOther.length > 0) {
          const newNotif: NotificationItem = {
            id: `not-${Date.now().toString(36)}`,
            title: prefs.lang === 'vi' ? 'Nhắc tên trong Sunrise Connect' : 'New @Mention in Sunrise Connect',
            message: `${actor.name} đã nhắc đồng nghiệp trong #${thread?.name || channel}: "${clean.slice(0, 80)}"`,
            module: 'connect',
            category: 'MENTION',
            threadId: channel,
            severity: options?.important ? 'WARNING' : 'INFO',
            timestamp: now,
            read: false,
          };
          nextNotifications = [newNotif, ...prev.notifications];
        }

        return {
          ...prev,
          chatThreads: threads,
          chatMessages: [...prev.chatMessages, msg],
          chatReadAt: { ...(prev.chatReadAt || {}), [channel]: now },
          notifications: nextNotifications,
        };
      });

      if (accessDenied) {
        pushToast({
          title: prefs.lang === 'vi' ? 'RBAC từ chối quyền gửi tin vào kênh này' : 'Access denied to thread',
          tone: 'error',
        });
        return;
      }

      if (!optimisticMsg) return;
      const sentLocalMsg: ChatMessage = optimisticMsg;

      // Broadcast across local tabs immediately
      if (!cloudAuthActiveRef.current && typeof BroadcastChannel !== 'undefined') {
        try {
          const bc = new BroadcastChannel('sunrise_os_local_chat');
          bc.postMessage({ type: 'CHAT_MESSAGE', message: sentLocalMsg });
          bc.close();
        } catch {
          // ignore
        }
      }

      // Sync to authoritative Express backend if real HMAC token is active
      const authToken = tokenRef.current;
      if (authToken && authToken.includes('.')) {
        void (async () => {
          try {
            const res = await fetch('/api/connect/messages', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authToken}`,
              },
              body: JSON.stringify({
                channel,
                text: clean,
                clientMessageId,
                parentMessageId: options?.parentMessageId,
                replyToId: options?.replyToId,
                important: Boolean(options?.important),
                linkedRef: options?.linkedRef,
                attachments: attachments.map((a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  fileSizeKb: a.fileSizeKb,
                  category: a.category,
                  accessLevel: a.accessLevel,
                  previewSnippet: a.previewSnippet,
                  fileId: a.fileId,
                  sizeBytes: a.sizeBytes,
                  checksumSha256: a.checksumSha256,
                  uploadedAt: a.uploadedAt,
                })),
              }),
            });
            if (res.ok) {
              const data = await res.json();
              if (data.message) {
                const serverMsg = data.message as ChatMessage;
                setState((prev) => ({
                  ...prev,
                  chatMessages: prev.chatMessages.map((m) =>
                    m.clientMessageId === clientMessageId || m.id === sentLocalMsg.id ? serverMsg : m
                  ),
                }));
              }
            } else {
              const errData = await res.json().catch(() => ({}));
              setState((prev) => ({
                ...prev,
                chatMessages: prev.chatMessages.map((m) =>
                  m.clientMessageId === clientMessageId
                    ? { ...m, deliveryStatus: 'FAILED' as const }
                    : m
                ),
              }));
              pushToast({
                title: prefs.lang === 'vi' ? 'Gửi tin nhắn thất bại' : 'Message send failed',
                description: errData.error || `HTTP ${res.status}`,
                tone: 'error',
              });
            }
          } catch {
            setState((prev) => ({
              ...prev,
              chatMessages: prev.chatMessages.map((m) =>
                m.clientMessageId === clientMessageId
                  ? { ...m, deliveryStatus: 'FAILED' as const }
                  : m
              ),
            }));
          }
        })();
      }
    },
    [prefs.lang, pushToast]
  );

  const retryFailedMessage = useCallback(
    async (messageId: string) => {
      const target = state.chatMessages.find((m) => m.id === messageId);
      if (!target) return;
      const clientMessageId = target.clientMessageId || `cmsg-retry-${target.id}`;
      setState((prev) => ({
        ...prev,
        chatMessages: prev.chatMessages.map((m) =>
          m.id === messageId ? { ...m, clientMessageId, deliveryStatus: 'SENDING' as const } : m
        ),
      }));

      const authToken = tokenRef.current;
      if (cloudAuthActiveRef.current) {
        setCloudSyncRetry((value) => value + 1);
        return;
      }
      if (!authToken || !authToken.includes('.')) {
        setState((prev) => ({
          ...prev,
          chatMessages: prev.chatMessages.map((m) =>
            m.id === messageId ? { ...m, deliveryStatus: 'SENT' as const } : m
          ),
        }));
        return;
      }

      try {
        const res = await fetch('/api/connect/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            channel: target.channel,
            text: target.text,
            clientMessageId,
            parentMessageId: target.parentMessageId,
            replyToId: target.replyToId,
            important: target.important,
            linkedRef: target.linkedRef,
            attachments: target.attachments,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setState((prev) => ({
            ...prev,
            chatMessages: prev.chatMessages.map((m) =>
              m.id === messageId || m.clientMessageId === clientMessageId ? data.message : m
            ),
          }));
          pushToast({
            title: prefs.lang === 'vi' ? 'Đã gửi lại thành công (chống trùng lặp)' : 'Retry succeeded cleanly',
            tone: 'success',
          });
        } else {
          setState((prev) => ({
            ...prev,
            chatMessages: prev.chatMessages.map((m) =>
              m.id === messageId ? { ...m, deliveryStatus: 'FAILED' as const } : m
            ),
          }));
        }
      } catch {
        setState((prev) => ({
          ...prev,
          chatMessages: prev.chatMessages.map((m) =>
            m.id === messageId ? { ...m, deliveryStatus: 'FAILED' as const } : m
          ),
        }));
      }
    },
    [prefs.lang, pushToast, state.chatMessages]
  );

  // Automatic retry when connection recovers to CONNECTED
  useEffect(() => {
    if (connectConnectionStatus !== 'CONNECTED') return;
    const failedMsgs = state.chatMessages.filter((m) => m.deliveryStatus === 'FAILED');
    if (failedMsgs.length === 0) return;
    failedMsgs.forEach((m) => {
      void retryFailedMessage(m.id);
    });
  }, [connectConnectionStatus]);

  const editChatMessage = useCallback(
    async (messageId: string, newText: string): Promise<boolean> => {
      const clean = sanitizeChatText(newText);
      if (!clean) return false;
      const now = new Date().toISOString();
      let allowed = false;
      setState((prev) => {
        const target = prev.chatMessages.find((m) => m.id === messageId);
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        if (!target || target.deletedAt) return prev;
        if (target.senderId !== actor.id && actor.role !== 'super_admin') return prev;
        allowed = true;
        return {
          ...prev,
          chatMessages: prev.chatMessages.map((m) => {
            if (m.id !== messageId) return m;
            return {
              ...m,
              text: clean,
              editedAt: now,
              mentions: extractMentionsFromText(clean, prev.users),
              editHistory: [
                ...(m.editHistory || []),
                { editedAt: now, editedBy: actor.name, previousText: m.text },
              ],
            };
          }),
        };
      });

      if (!allowed) {
        pushToast({
          title: prefs.lang === 'vi' ? 'Chỉ người gửi mới được chỉnh sửa tin nhắn này' : 'Only sender can edit',
          tone: 'error',
        });
        return false;
      }

      const authToken = tokenRef.current;
      if (authToken && authToken.includes('.')) {
        void fetch(`/api/connect/messages/${encodeURIComponent(messageId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ text: clean }),
        });
      }
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật & lưu lịch sử chỉnh sửa' : 'Message updated with history', tone: 'success' });
      return true;
    },
    [prefs.lang, pushToast]
  );

  const createConnectChannel = useCallback(
    async (input: CreateConnectChannelInput): Promise<string | null> => {
      const slug = sanitizeChatText(input.name)
        .toLowerCase()
        .replace(/^#/, '')
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!slug) return null;

      const baseId = input.linkedCode
        ? `${(input.channelKind || 'GROUP').toLowerCase()}-${input.linkedCode.toLowerCase().replace(/[^a-z0-9-]/g, '')}`
        : slug;

      let createdThread: ChatThreadMeta | null = null;
      setState((prev) => {
        const existing = prev.chatThreads || DEFAULT_CHAT_THREADS;
        if (existing.some((t) => t.id === baseId)) {
          createdThread = existing.find((t) => t.id === baseId) || null;
          return prev;
        }
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const thread: ChatThreadMeta = {
          id: baseId,
          type: 'CHANNEL',
          channelKind: input.channelKind || 'GROUP',
          name: slug,
          description: sanitizeChatText(input.description || '') || undefined,
          companyId: 'sunrise-vn',
          departmentId: input.departmentId,
          visibility: input.visibility || 'PUBLIC',
          participantIds: Array.from(new Set([actor.id, ...(input.participantIds || [])])),
          adminIds: [actor.id],
          linkedEntityType: input.linkedEntityType,
          linkedEntityId: input.linkedEntityId,
          linkedCode: input.linkedCode ? sanitizeChatText(input.linkedCode) : undefined,
          createdBy: actor.id,
          createdAt: new Date().toISOString().slice(0, 10),
        };
        createdThread = thread;
        return {
          ...prev,
          chatThreads: [...existing, thread],
          chatReadAt: { ...(prev.chatReadAt || {}), [baseId]: new Date().toISOString() },
        };
      });

      const authToken = tokenRef.current;
      if (authToken && authToken.includes('.')) {
        try {
          const res = await fetch('/api/connect/channels', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify(input),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.thread) {
              createdThread = data.thread as ChatThreadMeta;
              setState((prev) => {
                const list = prev.chatThreads || [];
                const exists = list.some((t) => t.id === data.thread.id);
                return {
                  ...prev,
                  chatThreads: exists
                    ? list.map((t) => (t.id === data.thread.id ? data.thread : t))
                    : [...list, data.thread],
                };
              });
            }
          }
        } catch {
          // fallback to optimistic local thread
        }
      }

      if (createdThread && typeof BroadcastChannel !== 'undefined') {
        try {
          const bc = new BroadcastChannel('sunrise_os_local_chat');
          bc.postMessage({ type: 'CHAT_CHANNEL', thread: createdThread });
          bc.close();
        } catch {
          // ignore
        }
      }

      pushToast({
        title: prefs.lang === 'vi' ? `Đã mở kênh #${slug}` : `Opened channel #${slug}`,
        tone: 'success',
      });
      return (createdThread as ChatThreadMeta | null)?.id || baseId;
    },
    [prefs.lang, pushToast]
  );

  const createChatChannel = useCallback(
    (name: string, description?: string): string | null => {
      const slug = name
        .trim()
        .toLowerCase()
        .replace(/^#/, '')
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!slug) return null;
      void createConnectChannel({ name: slug, description, channelKind: 'GROUP', visibility: 'PUBLIC' });
      return slug;
    },
    [createConnectChannel]
  );

  const updateConnectChannelMembers = useCallback(
    async (
      threadId: string,
      payload: { participantIds?: string[]; adminIds?: string[]; visibility?: 'PUBLIC' | 'PRIVATE' }
    ): Promise<boolean> => {
      setState((prev) => ({
        ...prev,
        chatThreads: (prev.chatThreads || []).map((t) =>
          t.id === threadId ? { ...t, ...payload } : t
        ),
      }));
      const authToken = tokenRef.current;
      if (authToken && authToken.includes('.')) {
        try {
          const res = await fetch(`/api/connect/channels/${encodeURIComponent(threadId)}/members`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify(payload),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            pushToast({ title: err.error || 'Failed to update channel members', tone: 'error' });
            return false;
          }
        } catch {
          // keep local update
        }
      }
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật thành viên & phân quyền kênh' : 'Channel membership updated', tone: 'success' });
      return true;
    },
    [prefs.lang, pushToast]
  );

  const togglePinChatMessage = useCallback((messageId: string) => {
    setState((prev) => ({
      ...prev,
      chatMessages: prev.chatMessages.map((m) =>
        m.id === messageId ? { ...m, pinned: !m.pinned } : m
      ),
    }));
    const authToken = tokenRef.current;
    if (authToken && authToken.includes('.')) {
      void fetch(`/api/connect/messages/${encodeURIComponent(messageId)}/flag`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ flag: 'pinned' }),
      });
    }
  }, []);

  const toggleImportantChatMessage = useCallback((messageId: string) => {
    setState((prev) => ({
      ...prev,
      chatMessages: prev.chatMessages.map((m) =>
        m.id === messageId ? { ...m, important: !m.important } : m
      ),
    }));
    const authToken = tokenRef.current;
    if (authToken && authToken.includes('.')) {
      void fetch(`/api/connect/messages/${encodeURIComponent(messageId)}/flag`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ flag: 'important' }),
      });
    }
  }, []);

  const toggleChatReaction = useCallback((messageId: string, emoji: string) => {
    setState((prev) => {
      const actorId = prev.currentUserId;
      return {
        ...prev,
        chatMessages: prev.chatMessages.map((m) => {
          if (m.id !== messageId) return m;
          const currentReactions = { ...(m.reactions || {}) };
          const users = currentReactions[emoji] || [];
          if (users.includes(actorId)) {
            const nextUsers = users.filter((id) => id !== actorId);
            if (nextUsers.length === 0) delete currentReactions[emoji];
            else currentReactions[emoji] = nextUsers;
          } else {
            currentReactions[emoji] = [...users, actorId];
          }
          return { ...m, reactions: currentReactions };
        }),
      };
    });
    const authToken = tokenRef.current;
    if (authToken && authToken.includes('.')) {
      void fetch(`/api/connect/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ emoji }),
      });
    }
  }, []);

  const deleteChatMessage = useCallback(
    (messageId: string) => {
      let deleted = false;
      setState((prev) => {
        const target = prev.chatMessages.find((m) => m.id === messageId);
        if (!target) return prev;
        const actor = prev.users.find((u) => u.id === prev.currentUserId);
        const thread = (prev.chatThreads || []).find((t) => t.id === target.channel);
        const canDelete =
          target.senderId === prev.currentUserId ||
          actor?.role === 'super_admin' ||
          actor?.role === 'executive_director' ||
          (thread?.adminIds?.includes(prev.currentUserId) ?? false);
        if (!canDelete) return prev;
        deleted = true;
        return {
          ...prev,
          chatMessages: prev.chatMessages.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  deletedAt: new Date().toISOString(),
                  deletedBy: actor?.name || 'System',
                  text: '[Tin nhắn đã được thu hồi theo chính sách / Message deleted by policy]',
                  attachments: m.attachments,
                }
              : m
          ),
        };
      });
      if (!deleted) {
        pushToast({
          title: prefs.lang === 'vi' ? 'Chính sách không cho phép xóa tin nhắn của người khác' : 'Policy denies deleting others messages',
          tone: 'error',
        });
        return;
      }
      const authToken = tokenRef.current;
      if (authToken && authToken.includes('.')) {
        void fetch(`/api/connect/messages/${encodeURIComponent(messageId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        });
      }
      pushToast({
        title: prefs.lang === 'vi' ? 'Đã thu hồi tin nhắn theo chính sách' : 'Message soft-deleted by policy',
        tone: 'info',
      });
    },
    [prefs.lang, pushToast]
  );

  const sendTypingSignal = useCallback((threadId: string, isTyping: boolean) => {
    const authToken = tokenRef.current;
    if (!authToken || !authToken.includes('.')) return;
    void fetch('/api/connect/typing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ threadId, isTyping }),
    }).catch(() => {});
  }, []);

  const markChatThreadRead = useCallback((threadId: string) => {
    const now = new Date().toISOString();
    let readReceiptsEnabled = true;
    setState((prev) => {
      const prefsObj = prev.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
      readReceiptsEnabled = prefsObj.readReceiptsEnabled;
      return {
        ...prev,
        chatReadAt: { ...(prev.chatReadAt || {}), [threadId]: now },
        chatMessages: readReceiptsEnabled
          ? prev.chatMessages.map((m) =>
              m.channel === threadId && m.senderId !== prev.currentUserId && !m.readBy?.[prev.currentUserId]
                ? { ...m, readBy: { ...(m.readBy || {}), [prev.currentUserId]: now } }
                : m
            )
          : prev.chatMessages,
      };
    });
    const authToken = tokenRef.current;
    if (authToken && authToken.includes('.')) {
      void fetch('/api/connect/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ threadId, readReceiptsEnabled }),
      }).catch(() => {});
    }
  }, []);

  const convertMessageToTask = useCallback(
    (input: ConvertMessageToTaskInput) => {
      setState((prev) => {
        const assignee = prev.users.find((u) => u.id === input.assigneeId) || prev.users[0];
        const actor = prev.users.find((u) => u.id === prev.currentUserId) || prev.users[0];
        const linkedEntity =
          input.linkedEntity ||
          input.message.linkedRef?.label.split(/[·(\s]/)[0].trim() ||
          undefined;
        const newTask: TeamTask = {
          id: `tsk-${Date.now().toString(36)}`,
          title: sanitizeChatText(input.title) || input.message.text.slice(0, 72),
          description: sanitizeChatText(input.description || input.message.text),
          assigneeId: assignee.id,
          assigneeName: assignee.name,
          departmentId: assignee.departmentId,
          linkedEntity,
          taskType: input.taskType,
          sourceThreadId: input.message.channel,
          sourceMessageId: input.message.id,
          priority: input.priority,
          status: 'TODO',
          dueDate: input.dueDate,
        };
        const notifPrefs = prev.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
        const nextNotifs = notifPrefs.doNotDisturb
          ? prev.notifications
          : [
              {
                id: `not-${Date.now().toString(36)}`,
                title: prefs.lang === 'vi' ? 'Công việc mới từ Sunrise Connect' : 'New Task from Sunrise Connect',
                message: `${actor.name} giao "${newTask.title}" cho ${assignee.name}${linkedEntity ? ` (${linkedEntity})` : ''}`,
                module: 'connect' as const,
                category: 'NEW_TASK' as const,
                threadId: input.message.channel,
                severity: newTask.priority === 'URGENT' ? ('WARNING' as const) : ('INFO' as const),
                timestamp: new Date().toISOString(),
                read: false,
              },
              ...prev.notifications,
            ];
        return {
          ...prev,
          tasks: [newTask, ...prev.tasks],
          notifications: nextNotifs,
          auditLogs: appendAudit(
            prev,
            'connect',
            'CHAT_CONVERTED_TO_TASK',
            `Chuyển tin nhắn ${input.message.id} thành công việc [${input.taskType}]: ${newTask.title}`,
            linkedEntity
          ),
        };
      });
      pushToast({
        title: prefs.lang === 'vi' ? 'Đã tạo công việc liên kết từ tin nhắn' : 'Task created from message',
        tone: 'success',
      });
    },
    [appendAudit, prefs.lang, pushToast]
  );

  const requirePrivateFileCloudSession = useCallback((documentId?: string) => {
    const snapshot = latestStateRef.current;
    const actor = snapshot.users.find((user) => user.id === snapshot.currentUserId);
    if (!cloudAuthActiveRef.current || !snapshot.isAuthenticated || !cloudHydratedRef.current || actor?.status !== 'ACTIVE') {
      throw new PrivateFileError('CLOUD_NOT_READY', 'Waiting for the authorized workspace snapshot.');
    }
    const session = capturePrivateFileSession(actor.id);
    const generation = cloudGenerationRef.current;
    const stored = documentId ? cloudConfirmedRef.current.get(`document::${documentId}`) : undefined;
    if (documentId && (!stored || stored.deleted)) throw new PrivateFileError('CLOUD_NOT_READY', 'The document is not confirmed by the server.');
    return { actor, user: session.user, stored, assertCurrent() {
      session.assertCurrent();
      if (generation !== cloudGenerationRef.current || !cloudAuthActiveRef.current
        || !latestStateRef.current.isAuthenticated || latestStateRef.current.currentUserId !== actor.id) {
        throw new PrivateFileError('AUTH_SESSION_CHANGED', 'Your session or access scope changed.');
      }
    } };
  }, []);

  const uploadChatAttachment = useCallback(async (
    threadId: string, attachmentId: string, file: File, classification: AttachmentClassification,
    operationId: string, signal?: AbortSignal,
  ): Promise<ChatAttachment> => {
    const session = requirePrivateFileCloudSession();
    // A new DM must first acquire its server-confirmed thread envelope. The file stays
    // in the composer while normal scoped synchronization creates this conversation.
    if (!(latestStateRef.current.chatThreads || []).some((thread) => thread.id === threadId) && threadId.startsWith('dm:')) {
      const participantIds = Array.from(new Set(threadId.slice(3).split(':')));
      if (participantIds.length === 2 && participantIds.includes(session.actor.id)
        && participantIds.every((id) => latestStateRef.current.users.some((user) => user.id === id && user.status === 'ACTIVE'))) {
        setState((previous) => ({ ...previous, chatThreads: (previous.chatThreads || []).some((thread) => thread.id === threadId)
          ? previous.chatThreads : [...(previous.chatThreads || []), { id: threadId, type: 'DM', channelKind: 'DM', name: 'Direct message',
            visibility: 'PRIVATE', participantIds, adminIds: [], createdBy: session.actor.id,
            createdAt: new Date().toISOString(), companyId: 'sunrise-vn' }] }));
        throw new PrivateFileError('THREAD_NOT_READY', 'Waiting for this conversation to synchronize.');
      }
    }
    const endSync = beginSync();
    try {
      const result = await privateFilesApi.uploadChat(file, { ...classification, operationId, threadId, attachmentId }, { expectedUser: session.user, signal });
      session.assertCurrent();
      return result.attachment;
    } finally { endSync(); }
  }, [requirePrivateFileCloudSession, beginSync]);

  const downloadPrivateAttachment = useCallback(async (
    attachment: ChatAttachment, context: AttachmentContext, signal?: AbortSignal,
  ): Promise<FileDownloadResult> => {
    try {
      const session = requirePrivateFileCloudSession();
      // This path runs only after an explicit user download/recovery click. The server
      // imports canonical legacy bytes before replacing metadata; local cache bytes are never sent.
      const original = hasPrivateFileReceipt(attachment) ? attachment
        : (await privateFilesApi.importLegacyChat(context, attachment.id, { expectedUser: session.user, signal })).attachment;
      session.assertCurrent();
      const blob = await privateFilesApi.downloadChat(original, context, { expectedUser: session.user, signal });
      session.assertCurrent();
      return { ok: true, blobUrl: URL.createObjectURL(blob) };
    } catch (error) { return { ok: false, error: privateFileErrorMessage(error, prefs.lang) }; }
  }, [requirePrivateFileCloudSession, prefs.lang]);

  const saveAttachmentToVault = useCallback(async (
    attachment: ChatAttachment, context: AttachmentContext, document: DocumentUploadInput,
    notes: string, operationId: string, signal?: AbortSignal,
  ): Promise<DocumentRecord> => {
    const session = requirePrivateFileCloudSession();
    if (!hasPrivateFileReceipt(attachment)) throw new PrivateFileError('FILE_UNAVAILABLE', 'The original file is unavailable.');
    const endSync = beginSync();
    try {
      const result = await privateFilesApi.copyToVault({ ...context, attachmentId: attachment.id, document,
        notes, operationId, confirmShare: true }, { expectedUser: session.user, signal });
      session.assertCurrent();
      return result.document;
    } finally { endSync(); }
  }, [requirePrivateFileCloudSession, beginSync]);

  const purgeConnectRetention = useCallback(
    async (retentionDays: number): Promise<number> => {
      if (!can('admin:manage')) {
        pushToast({ title: prefs.lang === 'vi' ? 'Chỉ Admin mới có quyền dọn dữ liệu lưu giữ' : 'Admin permission required', tone: 'error' });
        return 0;
      }
      const cutoffMs = Date.now() - Math.max(1, retentionDays) * 86400_000;
      let purged = 0;
      setState((prev) => {
        const before = prev.chatMessages.length;
        const filtered = prev.chatMessages.filter(
          (m) => m.pinned || new Date(m.timestamp).getTime() >= cutoffMs
        );
        purged = before - filtered.length;
        return {
          ...prev,
          chatMessages: filtered,
          auditLogs: appendAudit(
            prev,
            'connect',
            'RETENTION_PURGE',
            `Áp dụng chính sách lưu giữ ${retentionDays} ngày cho Sunrise Connect (${purged} tin hết hạn)`,
            'RETENTION',
            'WARNING'
          ),
        };
      });
      const authToken = tokenRef.current;
      if (authToken && authToken.includes('.')) {
        try {
          const res = await fetch('/api/connect/retention/purge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
            body: JSON.stringify({ retentionDays }),
          });
          if (res.ok) {
            const data = await res.json();
            purged = Math.max(purged, Number(data.purgedCount || 0));
          }
        } catch {
          // ignore network errors
        }
      }
      pushToast({
        title:
          prefs.lang === 'vi'
            ? `Đã kiểm tra lưu giữ ${retentionDays} ngày (${purged} tin nhắn hết hạn đã dọn)`
            : `Retention ${retentionDays}d enforced (${purged} purged)`,
        tone: 'info',
      });
      return purged;
    },
    [appendAudit, can, prefs.lang, pushToast]
  );

  const updateNotificationPrefs = useCallback((partial: Partial<NotificationPreferences>) => {
    setState((prev) => ({
      ...prev,
      notificationPrefs: {
        ...DEFAULT_NOTIFICATION_PREFS,
        ...(prev.notificationPrefs || {}),
        ...partial,
      },
    }));
  }, []);

  const toggleMuteThread = useCallback((threadId: string) => {
    setState((prev) => {
      const cur = prev.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
      const muted = cur.mutedThreads.includes(threadId)
        ? cur.mutedThreads.filter((id) => id !== threadId)
        : [...cur.mutedThreads, threadId];
      return { ...prev, notificationPrefs: { ...cur, mutedThreads: muted } };
    });
  }, []);

  const toggleMentionsOnlyThread = useCallback((threadId: string) => {
    setState((prev) => {
      const cur = prev.notificationPrefs || DEFAULT_NOTIFICATION_PREFS;
      const next = cur.mentionsOnlyThreads.includes(threadId)
        ? cur.mentionsOnlyThreads.filter((id) => id !== threadId)
        : [...cur.mentionsOnlyThreads, threadId];
      return { ...prev, notificationPrefs: { ...cur, mentionsOnlyThreads: next } };
    });
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  }, []);

  // File commands commit on the server; only scoped Firestore snapshots add or update documents.
  const uploadDocument = useCallback(async (
    document: DocumentUploadInput, file: File, notes: string, operationId: string, signal?: AbortSignal,
  ): Promise<DocumentRecord> => {
    const session = requirePrivateFileCloudSession();
    const endSync = beginSync();
    try {
      const result = await privateFilesApi.uploadDocument(file, { operationId, document, notes }, { expectedUser: session.user, signal });
      session.assertCurrent();
      return result.document;
    } finally { endSync(); }
  }, [requirePrivateFileCloudSession, beginSync]);

  const versionAttemptsRef = useRef(new Map<string, { documentId: string; revision: number; fileKey: string; notes: string; uid: string }>());
  useEffect(() => { versionAttemptsRef.current.clear(); }, [state.currentUserId, state.isAuthenticated, cloudScopeKey]);
  const addDocumentVersion = useCallback(async (
    documentId: string, file: File, notes: string, operationId: string, signal?: AbortSignal,
  ): Promise<DocumentRecord> => {
    const session = requirePrivateFileCloudSession(documentId);
    const currentDocument = latestStateRef.current.documents.find((document) => document.id === documentId);
    if (!currentDocument || serializeWorkspaceItem('document', currentDocument) !== session.stored!.payload) {
      throw new PrivateFileError('LOCAL_CHANGES_PENDING', 'Wait for pending document changes to synchronize before uploading a version.');
    }
    const fileKey = JSON.stringify([file.name, file.size, file.type, file.lastModified]);
    const previous = versionAttemptsRef.current.get(operationId);
    if (previous && (previous.documentId !== documentId || previous.fileKey !== fileKey || previous.notes !== notes || previous.uid !== session.actor.id)) {
      throw new PrivateFileError('INVALID_OPERATION', 'This upload request has changed. Choose the file again.');
    }
    const attempt = previous || { documentId, revision: session.stored!.storage.revision, fileKey, notes, uid: session.actor.id };
    versionAttemptsRef.current.set(operationId, attempt);
    const endSync = beginSync();
    try {
      const result = await privateFilesApi.uploadVersion(file, { operationId, documentId, expectedRevision: attempt.revision, notes }, { expectedUser: session.user, signal });
      session.assertCurrent();
      versionAttemptsRef.current.delete(operationId);
      return result.document;
    } catch (error) {
      // A definite conflict permits a reviewed new attempt. Unknown network outcomes retain the original revision.
      if (error instanceof PrivateFileError && error.status === 409) versionAttemptsRef.current.delete(operationId);
      throw error;
    } finally { endSync(); }
  }, [requirePrivateFileCloudSession, beginSync]);

  const downloadDocumentVersion = useCallback(async (document: DocumentRecord, version: number, signal?: AbortSignal): Promise<FileDownloadResult> => {
    try {
      const session = requirePrivateFileCloudSession(document.id);
      const blob = await privateFilesApi.downloadDocument(document, version, { expectedUser: session.user, signal });
      session.assertCurrent();
      return { ok: true, blobUrl: URL.createObjectURL(blob) };
    } catch (error) { return { ok: false, error: privateFileErrorMessage(error, prefs.lang) }; }
  }, [requirePrivateFileCloudSession, prefs.lang]);

  // These legacy directory helpers only manage an offline workspace. Cloud
  // identities and permissions must be committed through the authenticated
  // account-management flow; changing this projection cannot revoke access.
  const rejectLocalCloudAccountMutation = useCallback(() => {
    if (!cloudAuthActiveRef.current) return false;
    pushToast({
      title: prefs.lang === 'vi' ? 'Tài khoản chưa được thay đổi' : 'Account unchanged',
      description: prefs.lang === 'vi'
        ? 'Dùng phần quản lý tài khoản Cloud để mời nhân sự, sửa hồ sơ, đổi quyền hoặc tạm khóa truy cập. Danh bạ đồng bộ không sửa tài khoản Firebase.'
        : 'Use Cloud account management to invite staff, edit profiles, change roles or suspend access. Editing the synchronized directory cannot change a Firebase account.',
      tone: 'warning',
    });
    return true;
  }, [prefs.lang, pushToast]);

  const updateUserRole = useCallback(
    (userId: string, role: RoleId) => {
      if (rejectLocalCloudAccountMutation()) return;
      if (!can('admin:manage')) return;
      setState((prev) => {
        const target = prev.users.find((u) => u.id === userId);
        return {
          ...prev,
          users: prev.users.map((u) => {
            if (u.id === userId) {
              return {
                ...u,
                role,
                ...(!['sales_executive', 'sales_manager'].includes(role) ? { managerId: undefined } : {}),
              };
            }
            // Clear dangling pointer if a sales_manager moves to another role
            if (u.managerId === userId && role !== 'sales_manager') {
              return { ...u, managerId: undefined };
            }
            return u;
          }),
          auditLogs: appendAudit(
            prev,
            'admin',
            'RBAC_ROLE_CHANGED',
            `Cập nhật quyền người dùng ${target?.name || userId} → ${role}`,
            userId,
            'CRITICAL'
          ),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật vai trò RBAC' : 'RBAC role updated', tone: 'success' });
    },
    [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudAccountMutation]
  );

  const [pendingManagerAssignmentIds, setPendingManagerAssignmentIds] = useState<string[]>([]);
  const pendingManagerAssignmentsRef = useRef(new Map<string, { uid: string; generation: number; user: unknown }>());
  useEffect(() => {
    pendingManagerAssignmentsRef.current.clear();
    setPendingManagerAssignmentIds([]);
  }, [state.currentUserId, state.isAuthenticated, cloudAuthActive, cloudScopeKey, cloudReadRetry]);

  const updateUserManager = useCallback(
    (userId: string, managerId?: string) => {
      const snap = latestStateRef.current;
      const actor = snap.users.find((u) => u.id === snap.currentUserId);
      if (!actor || !canAssignManager(actor)) {
        pushToast({
          title:
            prefs.lang === 'vi'
              ? 'Chỉ Admin hoặc Giám đốc được phân bổ Sale vào team'
              : 'Only Admin or Director can assign sales managers',
          tone: 'error',
        });
        return;
      }
      const target = snap.users.find((u) => u.id === userId);
      if (!target) return;
      if (!['sales_executive', 'sales_manager'].includes(target.role)) return;
      const cleanManagerId = managerId?.trim() || undefined;
      const validManager = cleanManagerId
        ? snap.users.find((u) => u.id === cleanManagerId && u.status === 'ACTIVE' && isValidManagerRole(target.role, u.role) && u.id !== userId)
        : undefined;
      if (cleanManagerId && !validManager) {
        pushToast({ title: prefs.lang === 'vi' ? 'Người quản lý không hợp lệ hoặc đã bị khóa' : 'Manager is invalid or suspended', tone: 'error' });
        return;
      }
      const finalManagerId = validManager ? validManager.id : undefined;

      if (cloudAuthActiveRef.current) {
        if (!snap.isAuthenticated || !cloudHydratedRef.current || actor.status !== 'ACTIVE') {
          pushToast({ title: prefs.lang === 'vi' ? 'Hãy chờ danh bạ Cloud đồng bộ trước khi phân team.' : 'Wait for the authorized Cloud directory before assigning a team.', tone: 'warning' });
          return;
        }
        let session: ReturnType<typeof captureCrmSession>;
        try { session = captureCrmSession(actor.id); }
        catch {
          pushToast({ title: prefs.lang === 'vi' ? 'Phiên đăng nhập đã đổi. Vui lòng đăng nhập lại.' : 'Your session changed. Please sign in again.', tone: 'warning' });
          return;
        }
        const generation = cloudGenerationRef.current;
        const previousRequest = pendingManagerAssignmentsRef.current.get(userId);
        if (previousRequest?.uid === actor.id && previousRequest.generation === generation && previousRequest.user === session.user) return;
        const request = { uid: actor.id, generation, user: session.user };
        pendingManagerAssignmentsRef.current.set(userId, request);
        setPendingManagerAssignmentIds([...pendingManagerAssignmentsRef.current.keys()]);
        const isCurrent = () => {
          try { session.assertCurrent(); } catch { return false; }
          const current = latestStateRef.current;
          const currentActor = current.users.find((user) => user.id === current.currentUserId);
          return generation === cloudGenerationRef.current && cloudAuthActiveRef.current
            && current.isAuthenticated && current.currentUserId === actor.id
            && currentActor?.status === 'ACTIVE' && canAssignManager(currentActor);
        };
        const endSync = beginSync();
        void (async () => {
          try {
            await assignUserManagerInCloud({ targetUid: userId, managerId: finalManagerId });
            if (!isCurrent()) return;
            // The acknowledged directory listener is the only cloud projection
            // writer. In particular, a delayed/rejected command changes no users.
            setState((previous) => !isCurrent() || !previous.isAuthenticated || previous.currentUserId !== actor.id ? previous : {
              ...previous,
              auditLogs: appendAudit(previous, 'admin', 'TEAM_MANAGER_ASSIGNED',
                `Cloud xác nhận phân bổ ${target.name} → Sale Manager: ${validManager?.name || 'Chưa phân team'}`, userId, 'INFO'),
            });
            pushToast({ title: prefs.lang === 'vi' ? 'Cloud đã lưu phân bổ team.' : 'Cloud saved the team assignment.',
              description: prefs.lang === 'vi' ? 'Danh bạ cập nhật theo đồng bộ.' : 'The directory updates through synchronization.', tone: 'success' });
          } catch (error) {
            if (isCurrent()) pushToast({ title: prefs.lang === 'vi' ? 'Cloud chưa lưu phân bổ team. Danh bạ chưa bị thay đổi.' : 'Cloud did not save the team assignment. The directory is unchanged.',
              description: error instanceof Error ? error.message : undefined, tone: 'error' });
          } finally {
            if (pendingManagerAssignmentsRef.current.get(userId) === request) {
              pendingManagerAssignmentsRef.current.delete(userId);
              setPendingManagerAssignmentIds([...pendingManagerAssignmentsRef.current.keys()]);
            }
            endSync();
          }
        })();
        return;
      }

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, managerId: finalManagerId } : u
        ),
        auditLogs: appendAudit(
          prev,
          'admin',
          'TEAM_MANAGER_ASSIGNED',
          `Phân bổ ${target.name} → Sale Manager: ${validManager?.name || 'Chưa phân team'}`,
          userId,
          'INFO'
        ),
      }));

      pushToast({
        title:
          prefs.lang === 'vi'
            ? validManager
              ? `Đã gán ${target.name} vào team ${validManager.name}`
              : `Đã gỡ ${target.name} khỏi team quản lý`
            : validManager
            ? `Assigned ${target.name} to ${validManager.name}'s team`
            : `Unassigned ${target.name} from team`,
        tone: 'success',
      });
    },
    [appendAudit, beginSync, prefs.lang, pushToast]
  );

  const updateUserProfile = useCallback(
    (userId: string, patch: { name?: string; title?: string; departmentId?: string; phone?: string }) => {
      if (rejectLocalCloudAccountMutation()) return;
      if (!can('admin:manage')) return;
      setState((prev) => {
        const target = prev.users.find((u) => u.id === userId);
        return {
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId
              ? {
                  ...u,
                  ...(patch.name !== undefined && patch.name.trim() ? { name: patch.name.trim() } : {}),
                  ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
                  ...(patch.departmentId ? { departmentId: patch.departmentId } : {}),
                  ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
                }
              : u
          ),
          auditLogs: appendAudit(
            prev,
            'admin',
            'USER_PROFILE_UPDATED',
            `Cập nhật thông tin / chức vụ cho ${patch.name?.trim() || target?.name || userId} (${patch.title?.trim() || target?.title || ''})`,
            userId,
            'INFO'
          ),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã lưu tên & chức vụ nhân sự' : 'User title & profile saved', tone: 'success' });
    },
    [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudAccountMutation]
  );

  const addLocalStaffMember = useCallback(
    (input: { name: string; email: string; title: string; departmentId: string; role: RoleId; managerId?: string; phone?: string }) => {
      if (rejectLocalCloudAccountMutation()) return;
      if (!can('admin:manage')) return;
      const cleanName = input.name.trim();
      const cleanEmail = input.email.trim().toLowerCase();
      if (!cleanName || !cleanEmail) return;
      const newId = `usr-${Date.now()}`;
      setState((prev) => {
        if (prev.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
          return prev;
        }
        const nextUser: UserAccount = {
          id: newId,
          name: cleanName,
          email: cleanEmail,
          title: input.title.trim() || 'Nhân viên',
          departmentId: input.departmentId || prev.departments[0]?.id || 'dept-sales',
          ...(['sales_executive', 'sales_manager'].includes(input.role) && input.managerId ? { managerId: input.managerId } : {}),
          role: input.role,
          phone: input.phone?.trim() || '',
          status: 'ACTIVE',
          commissionRate: input.role === 'sales_executive' ? 0.1 : input.role === 'sales_manager' ? 0.08 : 0.04,
          lastLoginAt: new Date().toISOString(),
          mfaEnabled: false,
        };
        return {
          ...prev,
          users: [...prev.users, nextUser],
          auditLogs: appendAudit(
            prev,
            'admin',
            'STAFF_MEMBER_ADDED',
            `Thêm nhân sự nội bộ ${cleanName} (${cleanEmail})`,
            newId,
            'INFO'
          ),
        };
      });
      pushToast({
        title: prefs.lang === 'vi' ? 'Đã thêm nhân sự vào danh bạ nội bộ' : 'Staff member added',
        tone: 'success',
      });
    },
    [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudAccountMutation]
  );

  const removeLocalStaffMember = useCallback(
    (userId: string) => {
      if (rejectLocalCloudAccountMutation()) return;
      if (!can('admin:manage')) return;
      let removedName = '';
      let blockedReason: 'self' | 'last' | null = null;
      setState((prev) => {
        if (prev.users.length <= 1) {
          blockedReason = 'last';
          return prev;
        }
        if (prev.currentUserId === userId) {
          blockedReason = 'self';
          return prev;
        }
        const target = prev.users.find((u) => u.id === userId);
        if (!target) return prev;
        removedName = target.name;
        return {
          ...prev,
          users: prev.users.filter((u) => u.id !== userId),
          auditLogs: appendAudit(
            prev,
            'admin',
            'STAFF_MEMBER_DELETED',
            `Đã xóa tài khoản ${target.name} (${target.email}) khỏi danh sách nhân sự`,
            userId,
            'WARNING'
          ),
        };
      });
      if (blockedReason === 'self') {
        pushToast({
          title: prefs.lang === 'vi' ? 'Không thể tự xóa tài khoản đang đăng nhập' : 'Cannot delete active signed-in account',
          tone: 'warning',
        });
        return;
      }
      if (blockedReason === 'last') {
        pushToast({
          title: prefs.lang === 'vi' ? 'Cần giữ ít nhất 1 tài khoản quản trị' : 'At least one account must remain',
          tone: 'warning',
        });
        return;
      }
      if (removedName) {
        setOnlineUserIds((ids) => ids.filter((id) => id !== userId));
        pushToast({
          title: prefs.lang === 'vi' ? `Đã xóa tài khoản ${removedName}` : `Removed account ${removedName}`,
          tone: 'success',
        });
      }
    },
    [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudAccountMutation]
  );

  const purgeDemoTestUsers = useCallback(() => {
    if (rejectLocalCloudAccountMutation()) return 0;
    if (!can('admin:manage')) return 0;
    let removedCount = 0;
    setState((prev) => {
      const remaining = prev.users.filter((u) => !isDemoTestUser(u) || u.id === prev.currentUserId);
      if (remaining.length === 0) return prev;
      removedCount = prev.users.length - remaining.length;
      if (removedCount === 0) return prev;
      try {
        localStorage.setItem(DEMO_USERS_PURGED_KEY, '1');
      } catch {
        // ignore storage error
      }
      return {
        ...prev,
        users: remaining,
        auditLogs: appendAudit(
          prev,
          'admin',
          'DEMO_TEST_USERS_CLEARED',
          `Đã xóa ${removedCount} tài khoản test (@sunriselogistics.vn) khỏi danh sách nhân sự.`,
          'demo-users',
          'WARNING'
        ),
      };
    });
    if (removedCount > 0) {
      setOnlineUserIds((ids) => ids.filter((id) => !DEMO_TEST_USER_IDS.has(id)));
      pushToast({
        title:
          prefs.lang === 'vi'
            ? `Đã xóa ${removedCount} tài khoản test khỏi danh sách`
            : `Removed ${removedCount} test account(s)`,
        tone: 'success',
      });
    }
    return removedCount;
  }, [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudAccountMutation]);

  const rejectLocalCloudDepartmentMutation = useCallback(() => {
    if (!cloudAuthActiveRef.current) return false;
    pushToast({ title: prefs.lang === 'vi' ? 'Danh mục phòng ban chưa thay đổi' : 'Department catalog unchanged',
      description: prefs.lang === 'vi'
        ? 'Danh mục phòng ban hiện chưa có luồng lưu dùng chung. Giữ các mã phòng ban đã cấu hình; cần đối soát và triển khai danh mục chung trước khi thêm hoặc sửa.'
        : 'Shared department editing is not available yet. Keep the configured department IDs until the shared catalog has been reviewed and deployed.', tone: 'warning' });
    return true;
  }, [prefs.lang, pushToast]);

  const updateDepartment = useCallback(
    (deptId: string, patch: { name?: string; code?: string; monthlyTargetUsd?: number }) => {
      if (rejectLocalCloudDepartmentMutation()) return;
      if (!can('admin:manage')) return;
      setState((prev) => {
        const target = prev.departments.find((d) => d.id === deptId);
        const cleanName = patch.name !== undefined ? patch.name.trim() : target?.name || '';
        const cleanCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : target?.code || '';
        return {
          ...prev,
          departments: prev.departments.map((d) =>
            d.id === deptId
              ? {
                  ...d,
                  name: cleanName || d.name,
                  code: cleanCode || d.code,
                  monthlyTargetUsd:
                    patch.monthlyTargetUsd !== undefined && Number.isFinite(patch.monthlyTargetUsd)
                      ? Math.max(0, patch.monthlyTargetUsd)
                      : d.monthlyTargetUsd,
                }
              : d
          ),
          auditLogs: appendAudit(
            prev,
            'admin',
            'DEPARTMENT_UPDATED',
            `Cập nhật phòng ban ${target?.name || deptId} → ${cleanName || target?.name}`,
            deptId,
            'INFO'
          ),
        };
      });
      pushToast({ title: prefs.lang === 'vi' ? 'Đã cập nhật phòng ban' : 'Department updated', tone: 'success' });
    },
    [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudDepartmentMutation]
  );

  const addDepartment = useCallback(
    (dept: { code: string; name: string; monthlyTargetUsd?: number }) => {
      if (rejectLocalCloudDepartmentMutation()) return;
      if (!can('admin:manage')) return;
      const cleanName = dept.name.trim();
      const cleanCode = dept.code.trim().toUpperCase().replace(/[^A-Z0-9_\-]/g, '');
      if (!cleanName || !cleanCode) return;
      const id = `dept-${cleanCode.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      setState((prev) => ({
        ...prev,
        departments: [
          ...prev.departments,
          {
            id,
            code: cleanCode,
            name: cleanName,
            headUserId: prev.currentUserId,
            memberCount: 0,
            monthlyTargetUsd: Math.max(0, Number(dept.monthlyTargetUsd) || 0),
          },
        ],
        auditLogs: appendAudit(prev, 'admin', 'DEPARTMENT_CREATED', `Tạo phòng ban mới ${cleanCode} · ${cleanName}`, id, 'INFO'),
      }));
      pushToast({ title: prefs.lang === 'vi' ? `Đã thêm phòng ban ${cleanName}` : `Added department ${cleanName}`, tone: 'success' });
    },
    [appendAudit, can, prefs.lang, pushToast, rejectLocalCloudDepartmentMutation]
  );

  const updateCompanySettings = useCallback(
    async (partial: CompanySettingsUpdate): Promise<boolean> => {
      if (!can('admin:manage')) return false;
      const snapshot = latestStateRef.current;
      const uid = snapshot.currentUserId;
      const cloud = cloudAuthActiveRef.current;
      if (cloud && (confirmedCompanyRef.current === undefined || !snapshot.isAuthenticated)) {
        pushToast({ title: prefs.lang === 'vi' ? 'Chờ cấu hình công ty được xác nhận' : 'Wait for confirmed company settings', tone: 'warning' });
        return false;
      }
      if (companySavesRef.current.has(uid)) return false;
      const usdToCurrency = { ...snapshot.company.usdToCurrency, ...partial.usdToCurrency, USD: 1 };
      const nextCompany = { ...snapshot.company, ...partial, usdToCurrency,
        exchangeRatesToUsd: Object.fromEntries(Object.entries(usdToCurrency).map(([currency, value]) => [currency, 1 / value])) as Record<CurrencyCode, number> };
      const payload: CloudCompanySettingsPatch = { updatedBy: uid };
      const initialize = cloud && confirmedCompanyRef.current === null;
      for (const field of ['companyName', 'minMarginApprovalPct', 'maxDiscountNoApprovalPct', 'enforceMakerCheckerProfit'] as const) {
        if (initialize || Object.hasOwn(partial, field)) Object.assign(payload, { [field]: nextCompany[field] });
      }
      for (const currency of Object.keys(COMPANY_FX_FIELDS) as Array<keyof typeof COMPANY_FX_FIELDS>) {
        if (initialize || Object.hasOwn(partial.usdToCurrency || {}, currency)) payload[COMPANY_FX_FIELDS[currency]] = usdToCurrency[currency];
      }
      let validated: CloudCompanySettingsPatch;
      try { validated = validateCompanySettingsPatch(payload); }
      catch (error) {
        pushToast({ title: prefs.lang === 'vi' ? 'Cấu hình hoặc tỷ giá không hợp lệ' : 'Invalid settings or exchange rates',
          description: error instanceof Error ? error.message : undefined, tone: 'error' });
        return false;
      }
      if (Object.keys(validated).length === 1) return true;
      let session: ReturnType<typeof capturePrivateFileSession> | undefined;
      const generation = cloudGenerationRef.current;
      const isCurrent = () => {
        try { session?.assertCurrent(); } catch { return false; }
        return latestStateRef.current.currentUserId === uid && latestStateRef.current.isAuthenticated
          && (!cloud || (cloudAuthActiveRef.current && cloudGenerationRef.current === generation));
      };
      try { if (cloud) session = capturePrivateFileSession(uid); }
      catch { return false; }
      companySavesRef.current.add(uid);
      const done = beginSync();
      try {
        // Side effects never run inside a React state updater. In cloud mode,
        // the confirmed settings listener is the sole writer of company policy.
        if (cloud) await saveCompanySettingsToCloud(validated);
        if (!isCurrent()) return false;
        setState((previous) => ({ ...previous, ...(cloud ? {} : { company: nextCompany }),
          auditLogs: appendAudit(previous, 'admin', 'SETTINGS_UPDATED', 'Cập nhật cấu hình công ty & tỷ giá hệ thống', 'COMPANY', 'WARNING') }));
        pushToast({ title: prefs.lang === 'vi' ? 'Đã lưu cấu hình hệ thống' : 'System settings saved', tone: 'success' });
        return true;
      } catch {
        if (isCurrent()) pushToast({ title: prefs.lang === 'vi' ? 'Chưa lưu được cấu hình' : 'Settings were not saved',
          description: prefs.lang === 'vi' ? 'Máy chủ chưa xác nhận thay đổi. Giữ bản nháp và kiểm tra kết nối hoặc quyền truy cập.' : 'The server has not confirmed these changes. Keep your draft and check the connection or permissions.', tone: 'error' });
        return false;
      } finally { companySavesRef.current.delete(uid); done(); }
    },
    [appendAudit, beginSync, can, prefs.lang, pushToast]
  );

  const exportBackupJson = useCallback(() => {
    const { sessionToken: _token, ...clean } = state;
    return JSON.stringify(
      stripPrivateFileBytes({ exportedAt: new Date().toISOString(), schemaVersion: 'sunrise-rebuild-1.0', data: clean, recoveryDrafts: getCloudRecovery(state.currentUserId) }),
      null,
      2
    );
  }, [state]);

  const clearPendingEmailDraft = useCallback(() => setPendingEmailDraft(null), []);

  const openEmailComposer = useCallback((seed: EmailComposeSeed) => {
    setPendingEmailDraft(seed);
    setActiveModule('email');
  }, []);

  const saveWorkspaceEmail = useCallback(
    (payload: Omit<WorkspaceEmailMessage, 'id' | 'createdAt' | 'fromName' | 'fromEmail'> & { id?: string }): WorkspaceEmailMessage => {
      const msg: WorkspaceEmailMessage = {
        ...payload,
        id: payload.id || `em-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        fromName: currentUser.name,
        fromEmail: currentUser.email,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => {
        const list = prev.emails || [];
        const exists = payload.id && list.some((e) => e.id === payload.id);
        const nextEmails = exists ? list.map((e) => (e.id === payload.id ? msg : e)) : [msg, ...list];

        // Log customer activity when sending an email linked to a customer
        const nextCustomers =
          msg.folder === 'SENT' && msg.linkedCustomerId
            ? prev.customers.map((c) =>
                c.id === msg.linkedCustomerId
                  ? {
                      ...c,
                      activities: [
                        {
                          id: `act-em-${Date.now().toString(36)}`,
                          type: 'EMAIL' as const,
                          summary: `[Email] ${msg.subject} → ${msg.to.join(', ')}`,
                          date: new Date().toISOString().slice(0, 10),
                          authorName: currentUser.name,
                        },
                        ...c.activities,
                      ],
                    }
                  : c
              )
            : prev.customers;

        return {
          ...prev,
          emails: nextEmails,
          customers: nextCustomers,
          auditLogs:
            msg.folder === 'SENT'
              ? appendAudit(prev, 'crm', 'EMAIL_SENT', `Gửi email "${msg.subject}" tới ${msg.to.join(', ')}`, msg.id)
              : prev.auditLogs,
        };
      });
      return msg;
    },
    [appendAudit, currentUser.email, currentUser.name]
  );

  const updateWorkspaceEmail = useCallback(
    (emailId: string, patch: Partial<Pick<WorkspaceEmailMessage, 'isRead' | 'isStarred' | 'folder'>>) => {
      setState((prev) => ({
        ...prev,
        emails: (prev.emails || []).map((e) => (e.id === emailId ? { ...e, ...patch } : e)),
      }));
    },
    []
  );

  const deleteWorkspaceEmail = useCallback((emailId: string) => {
    setState((prev) => ({
      ...prev,
      emails: (prev.emails || []).filter((e) => e.id !== emailId),
    }));
  }, []);

  const clearAllBusinessData = useCallback(() => {
    if (cloudAuthActiveRef.current) {
      pushToast({ title: 'Dữ liệu Firestore không phải dữ liệu thử nghiệm. Chức năng này chỉ dành cho QA cục bộ.', tone: 'error' });
      return;
    }
    setState((prev) => ({
      ...prev,
      customers: [],
      rates: [],
      rfqs: [],
      quotations: [],
      shipments: [],
      invoices: [],
      tasks: [],
      chatMessages: [],
      chatReadAt: {},
      notifications: [],
      calendarEvents: [],
      documents: [],
      kpiTargets: [],
      emails: [],
      auditLogs: [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          userId: prev.currentUserId,
          userName: prev.users.find((u) => u.id === prev.currentUserId)?.name || 'Admin',
          role: prev.users.find((u) => u.id === prev.currentUserId)?.role || 'super_admin',
          module: 'admin' as const,
          action: 'CLEAR_TEST_DATA',
          summary: 'Cleared all transactional test data to start fresh data entry (kept users, company settings, FX, departments, ports, carriers).',
          severity: 'WARNING' as const,
          ipAddress: 'local',
        },
        ...prev.auditLogs,
      ].slice(0, 100),
    }));
    pushToast({
      title:
        prefs.lang === 'vi'
          ? 'Đã xóa toàn bộ dữ liệu thử nghiệm trên giao diện'
          : 'Cleared all test business data',
      tone: 'success',
    });
  }, [prefs.lang, pushToast]);

  const resetDemoWorkspace = useCallback(() => {
    if (cloudAuthActiveRef.current) {
      pushToast({ title: 'Không nạp dữ liệu mẫu vào workspace Firestore đang dùng.', tone: 'error' });
      return;
    }
    const fresh = createInitialSeedState();
    setState(fresh);
    writeMetadataCache(localStorage, STORAGE_KEY, { ...fresh, sessionToken: null });
    pushToast({ title: prefs.lang === 'vi' ? 'Đã nạp lại dữ liệu mẫu QA' : 'QA synthetic workspace loaded', tone: 'info' });
  }, [prefs.lang, pushToast]);

  return (
    <OsContext.Provider
      value={{
        state,
        currentUser,
        activeModule,
        setActiveModule,
        lang: prefs.lang,
        setLang: (lang) => setPrefs((p) => ({ ...p, lang })),
        theme: prefs.theme,
        setTheme: (theme) => setPrefs((p) => ({ ...p, theme })),
        season: prefs.season,
        resolvedSeason,
        setSeason: (season) => setPrefs((p) => ({ ...p, season })),
        highContrast: prefs.highContrast,
        setHighContrast: (highContrast) => setPrefs((p) => ({ ...p, highContrast })),
        reducedMotion: prefs.reducedMotion,
        setReducedMotion: (reducedMotion) => setPrefs((p) => ({ ...p, reducedMotion })),
        can,
        toasts,
        pushToast,
        dismissToast,
        syncPendingCount,
        beginSync,
        cloudAuthActive,
        cloudSyncIssue,
        legacyFileCachePresent,
        pendingManagerAssignmentIds,
        switchUserById,
        signOut,
        signInWithCredentials,
        syncCloudUser,
        revokeSession,
        setDisplayCurrency,
        crm,
        addCustomer,
        updateCustomerIdentity,
        updateCustomerStage,
        reassignCustomerOwner,
        addCustomerActivity,
        addRate,
        importRatesBatch,
        addRfq,
        updateRfqStatus,
        createQuotation,
        updateQuotation,
        approveQuotation,
        reviewQuotation,
        markQuotationStatus,
        convertQuotationToShipment,
        isShipmentCloudConfirmed,
        updateShipmentOperations,
        advanceShipmentMilestone,
        updateShipmentActualCost,
        addContainerToShipment,
        approveShipmentProfit,
        recordInvoicePayment,
        createInvoiceForShipment,
        updateKpiTarget,
        addTask,
        updateTaskStatus,
        connectConnectionStatus,
        onlineUserIds,
        typingByThread,
        sendChatMessage,
        retryFailedMessage,
        editChatMessage,
        createChatChannel,
        createConnectChannel,
        updateConnectChannelMembers,
        togglePinChatMessage,
        toggleImportantChatMessage,
        toggleChatReaction,
        deleteChatMessage,
        sendTypingSignal,
        markChatThreadRead,
        convertMessageToTask,
        uploadChatAttachment,
        downloadPrivateAttachment,
        saveAttachmentToVault,
        purgeConnectRetention,
        notificationPrefs,
        updateNotificationPrefs,
        toggleMuteThread,
        toggleMentionsOnlyThread,
        markAllNotificationsRead,
        uploadDocument,
        addDocumentVersion,
        downloadDocumentVersion,
        pendingEmailDraft,
        clearPendingEmailDraft,
        openEmailComposer,
        saveWorkspaceEmail,
        updateWorkspaceEmail,
        deleteWorkspaceEmail,
        updateUserRole,
        updateUserManager,
        updateUserProfile,
        addLocalStaffMember,
        removeLocalStaffMember,
        purgeDemoTestUsers,
        updateDepartment,
        addDepartment,
        updateCompanySettings,
        exportBackupJson,
        clearAllBusinessData,
        resetDemoWorkspace,
        logAudit,
      }}
    >
      {children}
    </OsContext.Provider>
  );
};

export function useOs() {
  const ctx = useContext(OsContext);
  if (!ctx) throw new Error('useOs must be used within OsProvider');
  return ctx;
}
