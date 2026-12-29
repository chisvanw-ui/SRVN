import { authenticatedFetch } from '../../lib/apiClient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  AtSign,
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  Eye,
  FolderLock,
  Hash,
  History,
  Link2,
  ListTodo,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { getDmThreadId, useOs } from '../../store/OsContext';
import {
  canUserAccessAttachment,
  canUserAccessThread,
  canUserManageThread,
  computeThreadWorkflowProgress,
  sanitizeChatText,
} from '../../domain/connectEngine';
import type {
  ChatAttachment,
  ChatChannelKind,
  ChatLinkedEntityType,
  ChatLinkedRef,
  ChatMessage,
  ChatTaskCategory,
  ChatThreadMeta,
  DocumentCategory,
  DocumentRecord,
  ModuleId,
  TeamTask,
} from '../../domain/types';
import {
  GlassCard,
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  StatusText,
  UserAvatar,
} from '../ui/GlassPrimitives';
import { BusinessEntityCard } from './BusinessEntityCard';
import { LegacyFileCacheWarning, PrivateChatDraftList, usePrivateChatFiles, VaultCopyDialog, type VaultCopyTarget } from './PrivateFileControls';
import { hasPrivateFileReceipt, privateFileErrorMessage } from '../../lib/privateFilesApi';

interface SunriseConnectModuleProps {
  embedded?: boolean;
}

const REACTIONS = ['👍', '✅', '👀', '⏳', '🔥'];

function formatConnectDateDivider(iso: string, lang: 'vi' | 'en'): string {
  const day = iso.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (day === today) return lang === 'vi' ? 'Hôm nay' : 'Today';
  if (day === yesterday) return lang === 'vi' ? 'Hôm qua' : 'Yesterday';
  const parts = day.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : day;
}

const TASK_CATEGORIES: { id: ChatTaskCategory; vi: string; en: string }[] = [
  { id: 'PRICING_REQUEST', vi: 'Yêu cầu Pricing / Giá mua', en: 'Pricing Request' },
  { id: 'BOOKING_REQUEST', vi: 'Yêu cầu Booking / Giữ chỗ', en: 'Booking Request' },
  { id: 'DOCUMENT_REQUEST', vi: 'Bổ sung Chứng từ (B/L, SI, CO)', en: 'Document Request' },
  { id: 'COST_RECONCILIATION', vi: 'Đối soát Chi phí / Debit Note', en: 'Cost Reconciliation' },
  { id: 'APPROVAL_REQUEST', vi: 'Trình duyệt Profit (Maker-Checker)', en: 'Profit Approval Request' },
  { id: 'SUPPORT', vi: 'Hỗ trợ Khách hàng / Xử lý sự cố', en: 'Support / Issue' },
  { id: 'GENERAL', vi: 'Công việc phối hợp chung', en: 'General Task' },
];

export const SunriseConnectModule: React.FC<SunriseConnectModuleProps> = ({ embedded = false }) => {
  const {
    state,
    currentUser,
    lang,
    can,
    setActiveModule,
    connectConnectionStatus,
    onlineUserIds,
    typingByThread,
    sendChatMessage,
    retryFailedMessage,
    editChatMessage,
    createConnectChannel,
    updateConnectChannelMembers,
    togglePinChatMessage,
    toggleImportantChatMessage,
    toggleChatReaction,
    deleteChatMessage,
    sendTypingSignal,
    markChatThreadRead,
    convertMessageToTask,
    updateTaskStatus,
    downloadPrivateAttachment,
    purgeConnectRetention,
    notificationPrefs,
    updateNotificationPrefs,
    toggleMuteThread,
    toggleMentionsOnlyThread,
    pushToast,
  } = useOs();

  const [activeThreadId, setActiveThreadId] = useState<string>('sales-pricing');
  const [mobilePane, setMobilePane] = useState<'list' | 'chat'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'chat'
  );
  const [rightTab, setRightTab] = useState<'record' | 'thread' | 'ai'>('record');
  const [showRightPane, setShowRightPane] = useState<boolean>(false);
  const [activeThreadRootId, setActiveThreadRootId] = useState<string | null>(null);
  const [workflowExpanded, setWorkflowExpanded] = useState<boolean>(false);

  // Unified search & minimal popover filters
  const [unifiedSearch, setUnifiedSearch] = useState('');
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [threadOptionsOpen, setThreadOptionsOpen] = useState(false);
  const [openMessageMenuId, setOpenMessageMenuId] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState('');
  const [filterPinned, setFilterPinned] = useState(false);
  const [filterImportant, setFilterImportant] = useState(false);
  const [filterHasFiles, setFilterHasFiles] = useState(false);
  const [filterLinkedOnly, setFilterLinkedOnly] = useState(false);

  // Composer state
  const [draft, setDraft] = useState('');
  const [threadReplyDraft, setThreadReplyDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachedRef, setAttachedRef] = useState<ChatLinkedRef | undefined>(undefined);
  const [attachmentAccessLevel, setAttachmentAccessLevel] =
    useState<DocumentRecord['accessLevel']>('DEPARTMENT');
  const [attachmentCategory, setAttachmentCategory] =
    useState<DocumentCategory>('COMMERCIAL_INVOICE');
  const fileDrafts = usePrivateChatFiles(activeThreadId);
  const sendingFilesRef = useRef(false);
  const stagedAttachments = fileDrafts.drafts;
  const [vaultTarget, setVaultTarget] = useState<VaultCopyTarget | null>(null);
  const [markImportantDraft, setMarkImportantDraft] = useState(false);
  const [entityPickerOpen, setEntityPickerOpen] = useState(false);
  const [entityFilterType, setEntityFilterType] = useState<string>('ALL');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  // Edit / History / Task / Channel / Preview modals
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [historyModalMsg, setHistoryModalMsg] = useState<ChatMessage | null>(null);
  const [taskModalMsg, setTaskModalMsg] = useState<ChatMessage | null>(null);
  const [taskForm, setTaskForm] = useState<{
    title: string;
    description: string;
    assigneeId: string;
    priority: TeamTask['priority'];
    dueDate: string;
    taskType: ChatTaskCategory;
    linkedEntity: string;
  }>({
    title: '',
    description: '',
    assigneeId: 'usr-ops',
    priority: 'HIGH',
    dueDate: '2026-12-20',
    taskType: 'PRICING_REQUEST',
    linkedEntity: '',
  });

  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newChanForm, setNewChanForm] = useState<{
    name: string;
    description: string;
    channelKind: ChatChannelKind;
    visibility: 'PUBLIC' | 'PRIVATE';
    linkedCode: string;
    linkedEntityType: ChatLinkedEntityType | '';
    participantIds: string[];
  }>({
    name: '',
    description: '',
    channelKind: 'GROUP',
    visibility: 'PUBLIC',
    linkedCode: '',
    linkedEntityType: '',
    participantIds: [],
  });

  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [previewModal, setPreviewModal] = useState<{
    attachment: ChatAttachment;
    blobUrl?: string;
    previewText?: string;
  } | null>(null);

  const previewRequestRef = useRef<AbortController | null>(null);
  useEffect(() => {
    setPreviewModal(null);
    setVaultTarget(null);
    return () => { previewRequestRef.current?.abort(); };
  }, [activeThreadId, currentUser.id, currentUser.status, currentUser.role, currentUser.departmentId, state.isAuthenticated]);
  useEffect(() => () => { if (previewModal?.blobUrl) URL.revokeObjectURL(previewModal.blobUrl); }, [previewModal?.blobUrl]);

  // Gemini AI Copilot state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{ mode: string; text: string } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCustomPrompt, setAiCustomPrompt] = useState('');

  // Retention setting (Admin)
  const [retentionDaysInput, setRetentionDaysInput] = useState<number>(365);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);

  // Accessible threads via RBAC
  const accessibleThreads = useMemo(() => {
    const raw = state.chatThreads || [];
    return raw.filter((t) => canUserAccessThread(currentUser, t));
  }, [currentUser, state.chatThreads]);

  // Ensure activeThreadId stays valid on persona switches
  useEffect(() => {
    if (activeThreadId.startsWith('dm:')) {
      if (activeThreadId.split(':').includes(currentUser.id)) return;
    } else if (accessibleThreads.some((t) => t.id === activeThreadId)) {
      return;
    }
    const fallback = accessibleThreads[0]?.id || 'general';
    setActiveThreadId(fallback);
    setActiveThreadRootId(null);
  }, [accessibleThreads, activeThreadId, currentUser.id]);

  // Build active thread meta (including DMs)
  const activeThreadMeta: ChatThreadMeta = useMemo(() => {
    if (activeThreadId.startsWith('dm:')) {
      const ids = activeThreadId.replace(/^dm:/, '').split(':');
      const peerId = ids.find((id) => id !== currentUser.id) || ids[0];
      const peer = state.users.find((u) => u.id === peerId);
      return {
        id: activeThreadId,
        type: 'DM',
        channelKind: 'DM',
        name: peer?.name || 'Direct Message',
        description: peer ? `${peer.title} · ${peer.email}` : '',
        visibility: 'PRIVATE',
        participantIds: ids,
      };
    }
    return (
      accessibleThreads.find((t) => t.id === activeThreadId) || {
        id: activeThreadId,
        type: 'CHANNEL',
        channelKind: 'COMPANY',
        name: activeThreadId,
        visibility: 'PUBLIC',
      }
    );
  }, [accessibleThreads, activeThreadId, currentUser.id, state.users]);

  const isMuted = notificationPrefs.mutedThreads.includes(activeThreadId);
  const isMentionsOnly = notificationPrefs.mentionsOnlyThreads.includes(activeThreadId);

  const colleagues = useMemo(
    () => state.users.filter((u) => u.id !== currentUser.id),
    [state.users, currentUser.id]
  );

  // Unread counter respecting mentionsOnlyThreads
  const getUnreadCount = (threadId: string) => {
    const readAt = state.chatReadAt?.[threadId] || '';
    const mentionsOnly = notificationPrefs.mentionsOnlyThreads.includes(threadId);
    return state.chatMessages.filter((m) => {
      if (m.channel !== threadId || m.senderId === currentUser.id || m.deletedAt) return false;
      if (mentionsOnly && !(m.mentions?.includes(currentUser.id) ?? false)) return false;
      return !readAt || m.timestamp > readAt;
    }).length;
  };

  useEffect(() => {
    markChatThreadRead(activeThreadId);
  }, [activeThreadId, state.chatMessages.length, markChatThreadRead]);

  // Unified search message hits across ALL accessible threads
  const globalSearchResults = useMemo(() => {
    const q = unifiedSearch.trim().toLowerCase();
    if (!q) return [];
    const allowedIds = new Set(accessibleThreads.map((t) => t.id));
    return state.chatMessages
      .filter((m) => {
        const isAllowedDm = m.channel.startsWith('dm:') && m.channel.split(':').includes(currentUser.id);
        if (!isAllowedDm && !allowedIds.has(m.channel)) return false;
        return (
          m.text.toLowerCase().includes(q) ||
          m.senderName.toLowerCase().includes(q) ||
          m.timestamp.slice(0, 10).includes(q) ||
          (m.linkedRef?.label.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(-12)
      .reverse();
  }, [accessibleThreads, currentUser.id, unifiedSearch, state.chatMessages]);

  // Messages inside active thread (top-level timeline)
  const timelineMessages = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return state.chatMessages.filter((m) => {
      if (m.channel !== activeThreadId) return false;
      if (m.parentMessageId) return false;
      if (filterPinned && !m.pinned) return false;
      if (filterImportant && !m.important) return false;
      if (filterHasFiles && !(m.attachments && m.attachments.length > 0)) return false;
      if (filterLinkedOnly && !m.linkedRef) return false;
      if (dateFilter && !m.timestamp.startsWith(dateFilter)) return false;
      if (!q) return true;
      return (
        m.text.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.linkedRef?.label.toLowerCase().includes(q) ?? false) ||
        (m.attachments?.some((a) => a.fileName.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [activeThreadId, dateFilter, filterHasFiles, filterImportant, filterLinkedOnly, filterPinned, state.chatMessages, threadSearch]);

  const replyCountsByRoot = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of state.chatMessages) {
      if (m.channel === activeThreadId && m.parentMessageId) {
        map[m.parentMessageId] = (map[m.parentMessageId] || 0) + 1;
      }
    }
    return map;
  }, [activeThreadId, state.chatMessages]);

  const activeThreadReplies = useMemo(() => {
    if (!activeThreadRootId) return [];
    return state.chatMessages.filter(
      (m) => m.channel === activeThreadId && m.parentMessageId === activeThreadRootId
    );
  }, [activeThreadId, activeThreadRootId, state.chatMessages]);

  const activeThreadRootMsg = useMemo(
    () => state.chatMessages.find((m) => m.id === activeThreadRootId) || null,
    [activeThreadRootId, state.chatMessages]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThreadId, timelineMessages.length]);

  // Linkable entities respecting RBAC + category filter
  const linkableEntities = useMemo<ChatLinkedRef[]>(() => {
    const items: ChatLinkedRef[] = [];
    if (can('crm:view')) {
      state.customers.forEach((c) =>
        items.push({ type: 'CUSTOMER', entityId: c.id, label: `${c.code} · ${c.companyName}`, module: 'crm' })
      );
    }
    if (can('pricing:view')) {
      state.rfqs.forEach((r) =>
        items.push({ type: 'RFQ', entityId: r.id, label: `${r.rfqNo} · ${r.pol} → ${r.pod}`, module: 'pricing' })
      );
      state.rates.slice(0, 6).forEach((rt) =>
        items.push({ type: 'RATE', entityId: rt.id, label: `${rt.code} · ${rt.carrierName} (${rt.pol}→${rt.pod})`, module: 'pricing' })
      );
    }
    if (can('quotation:view')) {
      state.quotations.forEach((q) =>
        items.push({ type: 'QUOTATION', entityId: q.id, label: `${q.quoteNo} · ${q.customerName}`, module: 'quotations' })
      );
    }
    if (can('shipment:view')) {
      state.shipments.forEach((s) => {
        items.push({ type: 'BOOKING', entityId: s.id, label: `${s.bookingNo} · ${s.jobNo}`, module: 'shipments' });
        items.push({ type: 'SHIPMENT', entityId: s.id, label: `${s.jobNo} (${s.pol} → ${s.pod})`, module: 'shipments' });
      });
    }
    if (can('finance:view') || can('profit:approve')) {
      state.shipments.forEach((s) =>
        items.push({ type: 'PROFIT_APPROVAL', entityId: s.id, label: `${s.jobNo} · Profit Review`, module: 'finance' })
      );
      state.invoices.forEach((inv) =>
        items.push({ type: 'INVOICE', entityId: inv.id, label: `${inv.invoiceNo} · $${inv.amountUsd.toLocaleString()}`, module: 'finance' })
      );
    }
    if (can('team:view')) {
      state.tasks.slice(0, 6).forEach((t) =>
        items.push({ type: 'TASK', entityId: t.id, label: `${t.linkedEntity || t.id} · ${t.title.slice(0, 38)}`, module: 'team' })
      );
    }
    if (can('documents:view')) {
      state.documents.forEach((d) =>
        items.push({ type: 'DOCUMENT', entityId: d.id, label: `${d.name} (${d.linkedRef})`, module: 'documents' })
      );
    }
    return entityFilterType === 'ALL' ? items : items.filter((i) => i.type === entityFilterType);
  }, [can, entityFilterType, state.customers, state.documents, state.invoices, state.quotations, state.rates, state.rfqs, state.shipments, state.tasks]);

  // Workflow progress + linked tasks + shared files for Right Drawer
  const threadWorkflow = useMemo(
    () => computeThreadWorkflowProgress(activeThreadMeta, state.chatMessages, state),
    [activeThreadMeta, state]
  );

  const threadTasks = useMemo(
    () =>
      state.tasks.filter(
        (t) =>
          t.sourceThreadId === activeThreadId ||
          (activeThreadMeta.linkedCode && t.linkedEntity === activeThreadMeta.linkedCode)
      ),
    [activeThreadId, activeThreadMeta.linkedCode, state.tasks]
  );

  const threadAttachments = useMemo(() => {
    const out: { msg: ChatMessage; att: ChatAttachment }[] = [];
    for (const m of state.chatMessages) {
      if (m.channel === activeThreadId && !m.deletedAt && m.attachments) {
        for (const att of m.attachments) {
          if (canUserAccessAttachment(currentUser, att)) {
            out.push({ msg: m, att });
          }
        }
      }
    }
    return out.reverse();
  }, [activeThreadId, currentUser, state.chatMessages]);

  // Thread primary linked reference for right drawer
  const threadLinkedRef = useMemo<ChatLinkedRef | null>(() => {
    if (activeThreadMeta.linkedEntityType && activeThreadMeta.linkedCode) {
      const modMap: Record<ChatLinkedEntityType, ModuleId> = {
        CUSTOMER: 'crm',
        RFQ: 'pricing',
        RATE: 'pricing',
        QUOTATION: 'quotations',
        BOOKING: 'shipments',
        SHIPMENT: 'shipments',
        PROFIT_APPROVAL: 'finance',
        INVOICE: 'finance',
        TASK: 'team',
        DOCUMENT: 'documents',
      };
      return {
        type: activeThreadMeta.linkedEntityType,
        entityId: activeThreadMeta.linkedEntityId,
        label: activeThreadMeta.linkedCode,
        module: modMap[activeThreadMeta.linkedEntityType],
      };
    }
    const latestWithRef = [...timelineMessages].reverse().find((m) => m.linkedRef);
    return latestWithRef?.linkedRef || null;
  }, [activeThreadMeta, timelineMessages]);

  // Grouped directory channels filtered by unifiedSearch
  const searchLower = unifiedSearch.trim().toLowerCase();
  const filteredGeneralChannels = useMemo(
    () =>
      accessibleThreads.filter((t) => {
        if (t.type !== 'CHANNEL') return false;
        const isRecordKind = ['CUSTOMER', 'RFQ', 'QUOTATION', 'BOOKING', 'SHIPMENT'].includes(
          t.channelKind || ''
        );
        if (isRecordKind) return false;
        if (!searchLower) return true;
        return (
          t.name.toLowerCase().includes(searchLower) ||
          (t.description?.toLowerCase().includes(searchLower) ?? false)
        );
      }),
    [accessibleThreads, searchLower]
  );

  const filteredRecordChannels = useMemo(
    () =>
      accessibleThreads.filter((t) => {
        if (t.type !== 'CHANNEL') return false;
        const isRecordKind = ['CUSTOMER', 'RFQ', 'QUOTATION', 'BOOKING', 'SHIPMENT'].includes(
          t.channelKind || ''
        );
        if (!isRecordKind) return false;
        if (!searchLower) return true;
        return (
          t.name.toLowerCase().includes(searchLower) ||
          (t.linkedCode?.toLowerCase().includes(searchLower) ?? false)
        );
      }),
    [accessibleThreads, searchLower]
  );

  const filteredColleagues = useMemo(
    () =>
      colleagues.filter(
        (u) =>
          !searchLower ||
          u.name.toLowerCase().includes(searchLower) ||
          u.title.toLowerCase().includes(searchLower)
      ),
    [colleagues, searchLower]
  );

  // Handlers
  const handleSelectFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    fileDrafts.stageFiles(Array.from(event.target.files || []), { category: attachmentCategory, accessLevel: attachmentAccessLevel });
    event.target.value = '';
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    const match = value.match(/@([^\s@]*)$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);

    sendTypingSignal(activeThreadId, value.trim().length > 0);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      sendTypingSignal(activeThreadId, false);
    }, 3000);
  };

  const insertMention = (userName: string) => {
    setDraft((prev) => prev.replace(/@([^\s@]*)$/, `@${userName} `));
    setMentionQuery(null);
  };

  const handleSend = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (sendingFilesRef.current || fileDrafts.uploading || (!draft.trim() && stagedAttachments.length === 0)) return;
    sendingFilesRef.current = true;
    try {
      const finalAttachments = await fileDrafts.uploadAll({ category: attachmentCategory, accessLevel: attachmentAccessLevel });
      sendChatMessage(activeThreadId, draft, {
        replyToId: replyTo?.id, linkedRef: attachedRef, attachments: finalAttachments,
        important: markImportantDraft,
      });
      sendTypingSignal(activeThreadId, false);
      setDraft(''); setReplyTo(null); setAttachedRef(undefined); fileDrafts.clear();
      setMarkImportantDraft(false); setEntityPickerOpen(false); setMentionQuery(null);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ABORTED')) {
        pushToast({ title: privateFileErrorMessage(error, lang), tone: 'error' });
      }
    } finally { sendingFilesRef.current = false; }
  };

  const handleSendThreadReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThreadRootId || !threadReplyDraft.trim()) return;
    sendChatMessage(activeThreadId, threadReplyDraft, {
      parentMessageId: activeThreadRootId,
    });
    setThreadReplyDraft('');
  };

  const openConvertToTaskModal = (msg: ChatMessage) => {
    setTaskModalMsg(msg);
    const defaultLinked =
      msg.linkedRef?.label.split(/[·(\s]/)[0].trim() || activeThreadMeta.linkedCode || '';
    setTaskForm({
      title: msg.text.slice(0, 72),
      description: msg.text,
      assigneeId: msg.mentions?.[0] || 'usr-ops',
      priority: msg.important ? 'URGENT' : 'HIGH',
      dueDate: '2026-12-20',
      taskType:
        activeThreadMeta.channelKind === 'PROFIT_APPROVAL'
          ? 'APPROVAL_REQUEST'
          : activeThreadMeta.channelKind === 'QUOTATION'
          ? 'BOOKING_REQUEST'
          : 'PRICING_REQUEST',
      linkedEntity: defaultLinked,
    });
  };

  const handleCreateTaskFromMsg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskModalMsg) return;
    convertMessageToTask({
      message: taskModalMsg,
      ...taskForm,
    });
    setTaskModalMsg(null);
    setRightTab('record');
    setShowRightPane(true);
  };

  const handleCreateChannelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChanForm.name.trim()) return;
    const id = await createConnectChannel({
      name: newChanForm.name,
      description: newChanForm.description,
      channelKind: newChanForm.channelKind,
      visibility: newChanForm.visibility,
      linkedCode: newChanForm.linkedCode || undefined,
      linkedEntityType: newChanForm.linkedEntityType || undefined,
      participantIds: newChanForm.participantIds,
    });
    if (id) {
      setActiveThreadId(id);
      setMobilePane('chat');
      setNewChannelOpen(false);
      setNewChanForm({
        name: '',
        description: '',
        channelKind: 'GROUP',
        visibility: 'PUBLIC',
        linkedCode: '',
        linkedEntityType: '',
        participantIds: [],
      });
    }
  };

  const handleOpenAttachment = async (attachment: ChatAttachment, message: ChatMessage) => {
    previewRequestRef.current?.abort();
    const controller = new AbortController();
    previewRequestRef.current = controller;
    const result = await downloadPrivateAttachment(attachment, { threadId: message.channel, messageId: message.id }, controller.signal);
    if (controller.signal.aborted) { if (result.blobUrl) URL.revokeObjectURL(result.blobUrl); return; }
    if (!result.ok || !result.blobUrl) {
      pushToast({ title: result.error || (lang === 'vi' ? 'Chưa có tệp gốc.' : 'Original file unavailable.'), tone: 'error' });
      return;
    }
    setPreviewModal({ attachment, blobUrl: result.blobUrl });
  };

  const handleSyncAttachmentToVault = (attachment: ChatAttachment, message: ChatMessage) => {
    if (!can('documents:write') || !hasPrivateFileReceipt(attachment)) {
      pushToast({ title: lang === 'vi' ? 'Không đủ quyền hoặc chưa có tệp gốc để chia sẻ.' : 'Permission or original file is unavailable.', tone: 'error' });
      return;
    }
    const linkedType = activeThreadMeta.linkedEntityType === 'QUOTATION' ? 'QUOTATION'
      : activeThreadMeta.linkedEntityType === 'CUSTOMER' ? 'CUSTOMER'
      : activeThreadMeta.linkedEntityType === 'SHIPMENT' ? 'SHIPMENT' : 'INTERNAL';
    setVaultTarget({ attachment, context: { threadId: message.channel, messageId: message.id },
      document: { name: attachment.fileName, category: attachment.category, linkedType,
        linkedRef: message.linkedRef?.label.split(/[·(\s]/)[0] || activeThreadMeta.linkedCode || 'INTERNAL',
        accessLevel: attachment.accessLevel },
      notes: `Copied from Sunrise Connect (#${activeThreadMeta.name})`,
    });
  };

  const handleRunAiCopilot = async (mode: string) => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await authenticatedFetch('/api/connect/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.sessionToken}`,
        },
        body: JSON.stringify({
          threadId: activeThreadId,
          mode,
          lang,
          prompt: aiCustomPrompt,
          linkedRecordSnapshot: threadLinkedRef,
          tasksSnapshot: threadTasks.map((t) => ({
            title: t.title,
            status: t.status,
            priority: t.priority,
            assignee: t.assigneeName,
            dueDate: t.dueDate,
            linkedEntity: t.linkedEntity,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(data.error || `HTTP ${res.status}`);
      } else {
        setAiResult({ mode, text: data.text });
      }
    } catch {
      setAiError(
        lang === 'vi' ? 'Không thể kết nối tới dịch vụ Gemini AI.' : 'Unable to reach AI Copilot endpoint.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const activeTypers = typingByThread[activeThreadId] || [];
  const canManageActiveThread = canUserManageThread(currentUser, activeThreadMeta);
  const hasActiveThreadFilters = Boolean(dateFilter || filterImportant || filterPinned || filterHasFiles || filterLinkedOnly || threadSearch);

  const renderMessageTextWithMentions = (text: string) => {
    const parts = text.split(/(@[\p{L}0-9_.\s]{2,28}?(?=\s|$|[.,!?]))/gu);
    return parts.map((part, idx) => {
      if (part.startsWith('@')) {
        return (
          <span key={idx} className="font-semibold text-blue-600 dark:text-blue-400">
            {part}
          </span>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <div className={embedded ? '' : 'space-y-3'}>
      <LegacyFileCacheWarning />
      {!embedded && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white tracking-tight truncate">
              Sunrise Connect
            </h1>
            <span
              className={`hidden sm:inline-flex items-center gap-1 text-[11px] font-mono ${
                connectConnectionStatus === 'CONNECTED'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : connectConnectionStatus === 'RECONNECTING'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {connectConnectionStatus === 'OFFLINE' ? (
                <WifiOff className="w-3 h-3" />
              ) : (
                <Wifi className="w-3 h-3" />
              )}
              <span>{connectConnectionStatus}</span>
            </span>
          </div>

          <PrimaryButton size="sm" onClick={() => setNewChannelOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'vi' ? 'Tạo kênh' : 'New Channel'}</span>
          </PrimaryButton>
        </div>
      )}

      {/* Calm 2-Pane Default Workspace (expands to 3-Pane on xl+ when Right Drawer toggled) */}
      <GlassCard
        padding="none"
        className={`relative overflow-hidden grid grid-cols-1 ${
          showRightPane
            ? 'md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[236px_minmax(0,1fr)] xl:grid-cols-[236px_minmax(0,1fr)_328px]'
            : 'md:grid-cols-[224px_minmax(0,1fr)] lg:grid-cols-[248px_minmax(0,1fr)]'
        } ${embedded ? 'h-[600px]' : 'h-[calc(100dvh-16rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-148px)] min-h-[420px]'}`}
      >
        {/* PANE 1: CONVERSATION DIRECTORY & UNIFIED SEARCH */}
        <aside
          className={`${
            mobilePane === 'list' ? 'flex' : 'hidden md:flex'
          } flex-col border-r border-slate-200/80 dark:border-slate-800 bg-slate-50/45 dark:bg-slate-950/35 min-h-0`}
        >
          {/* Single Search Input */}
          <div className="p-2.5 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={unifiedSearch}
                onChange={(e) => setUnifiedSearch(e.target.value)}
                placeholder={lang === 'vi' ? 'Tìm kênh, nhân viên, tin nhắn...' : 'Search channels, staff, messages...'}
                className="w-full pl-8 pr-7 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {unifiedSearch && (
                <button
                  type="button"
                  onClick={() => setUnifiedSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-4">
            {/* Channels */}
            {filteredGeneralChannels.length > 0 && (
              <div>
                <div className="px-2 pb-1 flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                    {lang === 'vi' ? 'Kênh làm việc' : 'Channels'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNewChannelOpen(true)}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    title={lang === 'vi' ? 'Tạo kênh mới' : 'Create channel'}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-0.5">
                  {filteredGeneralChannels.map((ch) => {
                    const unread = getUnreadCount(ch.id);
                    const active = activeThreadId === ch.id;
                    const muted = notificationPrefs.mutedThreads.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setActiveThreadId(ch.id);
                          setActiveThreadRootId(null);
                          setMobilePane('chat');
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-3 min-h-[44px] md:min-h-0 md:py-1.5 rounded-xl md:rounded-lg text-[13px] md:text-xs transition cursor-pointer touch-manipulation ${
                          active
                            ? 'bg-[#2563EB]/12 text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0 font-mono">
                          {ch.visibility === 'PRIVATE' ? (
                            <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                          ) : (
                            <Hash className="w-3 h-3 opacity-55 shrink-0" />
                          )}
                          <span className="truncate">{ch.name}</span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          {muted && <BellOff className="w-3 h-3 text-slate-400" />}
                          {unread > 0 && (
                            <span className="font-mono tabular-nums text-[11px] font-bold text-blue-600 dark:text-blue-400">
                              {unread}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Business Record Conversations */}
            {filteredRecordChannels.length > 0 && (
              <div>
                <p className="px-2 pb-1 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                  {lang === 'vi' ? 'Theo hồ sơ' : 'Records'}
                </p>
                <div className="space-y-0.5">
                  {filteredRecordChannels.map((ch) => {
                    const unread = getUnreadCount(ch.id);
                    const active = activeThreadId === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setActiveThreadId(ch.id);
                          setActiveThreadRootId(null);
                          setMobilePane('chat');
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                          active
                            ? 'bg-blue-600/12 text-blue-700 dark:text-blue-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="min-w-0 text-left">
                          <p className="font-mono text-[11px] font-semibold truncate">
                            {ch.linkedCode || ch.name}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {ch.name}
                          </p>
                        </div>
                        {unread > 0 && (
                          <span className="font-mono tabular-nums text-[11px] font-bold text-blue-600 dark:text-blue-400 shrink-0">
                            {unread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Direct Messages */}
            {filteredColleagues.length > 0 && (
              <div>
                <p className="px-2 pb-1 text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                  {lang === 'vi' ? 'Nhắn riêng' : 'Direct Messages'}
                </p>
                <div className="space-y-0.5">
                  {filteredColleagues.map((u) => {
                    const dmId = getDmThreadId(currentUser.id, u.id);
                    const unread = getUnreadCount(dmId);
                    const active = activeThreadId === dmId;
                    const isOnline = onlineUserIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setActiveThreadId(dmId);
                          setActiveThreadRootId(null);
                          setMobilePane('chat');
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                          active
                            ? 'bg-blue-600/12 text-blue-700 dark:text-blue-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="relative shrink-0">
                            <UserAvatar name={u.name} avatarUrl={u.avatarUrl} size="sm" />
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                                isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                          </div>
                          <span className="truncate text-xs">{u.name}</span>
                        </div>
                        {unread > 0 && (
                          <span className="font-mono tabular-nums text-[11px] font-bold text-blue-600 dark:text-blue-400 shrink-0">
                            {unread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Matching Message Hits when Searching */}
            {searchLower && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1">
                <p className="px-2 text-[10.5px] font-semibold text-slate-500">
                  {lang === 'vi' ? 'Tin nhắn khớp' : 'Message hits'} ({globalSearchResults.length})
                </p>
                {globalSearchResults.length === 0 ? (
                  <p className="px-2 py-2 text-[11px] text-slate-400">
                    {lang === 'vi' ? 'Không có tin nhắn phù hợp.' : 'No matching messages.'}
                  </p>
                ) : (
                  globalSearchResults.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      onClick={() => {
                        setActiveThreadId(hit.channel);
                        setThreadSearch(unifiedSearch);
                        setThreadSearchOpen(true);
                        setUnifiedSearch('');
                        setMobilePane('chat');
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition cursor-pointer space-y-0.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400 truncate">
                          #{hit.channel}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {hit.timestamp.slice(0, 10)}
                        </span>
                      </div>
                      <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {hit.senderName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                        {hit.text}
                      </p>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>

        {/* PANE 2: ACTIVE CONVERSATION TIMELINE & COMPOSER */}
        <section
          className={`${
            mobilePane === 'chat' ? 'flex' : 'hidden md:flex'
          } flex-col min-w-0 min-h-0 bg-white/35 dark:bg-slate-900/25`}
        >
          {/* Single Clean Thread Header */}
          <div className="relative px-3 sm:px-4 py-2 sm:py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobilePane('list')}
                className="md:hidden min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer touch-manipulation"
                aria-label="Back to channels"
              >
                <ArrowLeft className="w-[18px] h-[18px]" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {activeThreadMeta.visibility === 'PRIVATE' ? (
                    <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <Hash className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  )}
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {activeThreadMeta.name}
                  </h2>
                  {activeThreadMeta.linkedCode && (
                    <span className="font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                      · {activeThreadMeta.linkedCode}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeTypers.length > 0
                    ? `${activeTypers.join(', ')} ${lang === 'vi' ? 'đang nhập...' : 'typing...'}`
                    : activeThreadMeta.description ||
                      (lang === 'vi' ? 'Hội thoại nội bộ bảo mật' : 'Internal thread')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setThreadSearchOpen((v) => !v)}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  threadSearchOpen || threadSearch
                    ? 'bg-blue-600/12 text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
                title={lang === 'vi' ? 'Tìm trong hội thoại' : 'Search in thread'}
              >
                <Search className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setFilterPinned((v) => !v)}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  filterPinned
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
                title={lang === 'vi' ? 'Tin đã ghim' : 'Pinned only'}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setThreadOptionsOpen((v) => !v)}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  threadOptionsOpen || hasActiveThreadFilters || isMuted || isMentionsOnly
                    ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
                title={lang === 'vi' ? 'Bộ lọc & Quyền riêng tư' : 'Filters & Privacy'}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowRightPane((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap touch-manipulation ${
                  showRightPane
                    ? 'bg-blue-600 text-white'
                    : 'text-blue-700 dark:text-blue-300 bg-blue-600/10 hover:bg-blue-600/18'
                }`}
                aria-label={lang === 'vi' ? 'Chi tiết & AI' : 'Context & AI'}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'vi' ? 'Chi tiết & AI' : 'Context & AI'}</span>
              </button>
            </div>

            {/* Compact Popover for Filters & Notification Privacy */}
            {threadOptionsOpen && (
              <div className="absolute right-4 top-13 z-30 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {lang === 'vi' ? 'Bộ lọc & Riêng tư' : 'Filters & Privacy'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setThreadOptionsOpen(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] text-slate-500">
                    {lang === 'vi' ? 'Lọc theo ngày' : 'Filter by date'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}
                      className="flex-1 px-2 py-1 rounded-lg text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                    />
                    {dateFilter && (
                      <button
                        type="button"
                        onClick={() => setDateFilter('')}
                        className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                      >
                        {lang === 'vi' ? 'Xóa' : 'Clear'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setFilterImportant((v) => !v)}
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Chỉ xem tin quan trọng' : 'Important messages only'}</span>
                    <span className={`font-mono ${filterImportant ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>
                      {filterImportant ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterHasFiles((v) => !v)}
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Chỉ tin có file / ảnh' : 'With attachments only'}</span>
                    <span className={`font-mono ${filterHasFiles ? 'text-blue-600 font-semibold' : 'text-slate-400'}`}>
                      {filterHasFiles ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterLinkedOnly((v) => !v)}
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Chỉ tin gắn Job / Báo giá' : 'Linked Job / Quote only'}</span>
                    <span className={`font-mono ${filterLinkedOnly ? 'text-emerald-600 font-semibold' : 'text-slate-400'}`}>
                      {filterLinkedOnly ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMuteThread(activeThreadId)}
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Tắt thông báo kênh' : 'Mute channel'}</span>
                    <span className={`font-mono ${isMuted ? 'text-blue-600 font-semibold' : 'text-slate-400'}`}>
                      {isMuted ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMentionsOnlyThread(activeThreadId)}
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Chỉ báo khi @nhắc tên' : '@Mentions only'}</span>
                    <span className={`font-mono ${isMentionsOnly ? 'text-blue-600 font-semibold' : 'text-slate-400'}`}>
                      {isMentionsOnly ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateNotificationPrefs({
                        readReceiptsEnabled: !notificationPrefs.readReceiptsEnabled,
                      })
                    }
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Hiển thị đã đọc' : 'Read receipts'}</span>
                    <span
                      className={`font-mono ${
                        notificationPrefs.readReceiptsEnabled ? 'text-emerald-600 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {notificationPrefs.readReceiptsEnabled ? 'ON' : 'PRIVATE'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateNotificationPrefs({ doNotDisturb: !notificationPrefs.doNotDisturb })
                    }
                    className="w-full flex items-center justify-between py-1 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{lang === 'vi' ? 'Không làm phiền (DND)' : 'Do Not Disturb'}</span>
                    <span
                      className={`font-mono ${
                        notificationPrefs.doNotDisturb ? 'text-amber-600 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {notificationPrefs.doNotDisturb ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Expandable Inline Search Bar (only shown when toggled) */}
          {threadSearchOpen && (
            <div className="px-4 py-2 border-b border-slate-200/70 dark:border-slate-800 flex items-center gap-2 shrink-0 bg-slate-50/50 dark:bg-slate-950/30">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                autoFocus
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                placeholder={lang === 'vi' ? 'Lọc tin nhắn trong kênh này...' : 'Filter messages in this thread...'}
                className="flex-1 bg-transparent text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
              />
              {threadSearch && (
                <button
                  type="button"
                  onClick={() => setThreadSearch('')}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Airy Borderless Message Timeline */}
          <div className="flex-1 overflow-y-auto px-4 py-2 divide-y divide-slate-200/55 dark:divide-slate-800/60">
            {timelineMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10">
                <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-2" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'vi' ? 'Chưa có tin nhắn phù hợp trong hội thoại.' : 'No matching messages in this thread.'}
                </p>
              </div>
            ) : (
              timelineMessages.map((m, idx) => {
                const prev = idx > 0 ? timelineMessages[idx - 1] : null;
                const showDateDivider = !prev || prev.timestamp.slice(0, 10) !== m.timestamp.slice(0, 10);
                const sender = state.users.find((u) => u.id === m.senderId);
                const senderDept = sender ? state.departments.find((d) => d.id === sender.departmentId)?.name : undefined;
                const isOwn = m.senderId === currentUser.id;
                const canDelete =
                  isOwn ||
                  currentUser.role === 'super_admin' ||
                  currentUser.role === 'executive_director' ||
                  (activeThreadMeta.adminIds?.includes(currentUser.id) ?? false);
                const replyCount = replyCountsByRoot[m.id] || 0;
                const readCount = m.readBy
                  ? Object.keys(m.readBy).filter((id) => id !== m.senderId).length
                  : 0;
                const menuOpen = openMessageMenuId === m.id;

                return (
                  <React.Fragment key={m.id}>
                    {showDateDivider && (
                      <div className="flex items-center gap-3 py-2.5 border-none">
                        <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-800" />
                        <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 px-2 py-0.5 rounded-full bg-slate-100/80 dark:bg-slate-800/70">
                          {formatConnectDateDivider(m.timestamp, lang)}
                        </span>
                        <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-800" />
                      </div>
                    )}
                  <div
                    className={`group relative py-3 px-2 -mx-2 rounded-xl transition-colors ${
                      m.important
                        ? 'bg-rose-50/40 dark:bg-rose-950/15'
                        : m.pinned
                        ? 'bg-amber-50/40 dark:bg-amber-950/15'
                        : 'hover:bg-slate-100/45 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <UserAvatar name={m.senderName} avatarUrl={sender?.avatarUrl} size="sm" />
                      <div className="flex-1 min-w-0">
                        {/* Header Line */}
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {m.senderName}
                            </span>
                            {senderDept && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hidden sm:inline">
                                {senderDept}
                              </span>
                            )}
                            <span className="text-[11px] text-slate-400 truncate hidden md:inline">
                              {m.senderRole}
                            </span>
                            {m.important && (
                              <Star className="w-3 h-3 text-rose-500 fill-current shrink-0" />
                            )}
                            {m.pinned && (
                              <Pin className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-slate-400 shrink-0">
                            {m.editedAt && (
                              <button
                                type="button"
                                onClick={() => setHistoryModalMsg(m)}
                                className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                title={lang === 'vi' ? 'Xem lịch sử chỉnh sửa' : 'View edit history'}
                              >
                                <History className="w-3 h-3" />
                                <span>{lang === 'vi' ? 'đã sửa' : 'edited'}</span>
                              </button>
                            )}
                            <span className="tabular-nums">{m.timestamp.slice(11, 16)}</span>
                            {isOwn && (
                              <span title={m.deliveryStatus || 'SENT'}>
                                {m.deliveryStatus === 'FAILED' ? (
                                  <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                                ) : m.deliveryStatus === 'SENDING' ? (
                                  <Clock className="w-3.5 h-3.5 text-amber-500" />
                                ) : readCount > 0 && notificationPrefs.readReceiptsEnabled ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-blue-500" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Hover/Focus Action Toolbar */}
                        {!m.deletedAt && (
                          <div
                            className={`absolute right-2 top-2 flex items-center gap-0.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-900 px-1 py-0.5 shadow-sm transition-opacity ${
                              menuOpen
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                            }`}
                          >
                            {REACTIONS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => toggleChatReaction(m.id, em)}
                                className="px-1 py-0.5 rounded text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {em}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={lang === 'vi' ? 'Trả lời / Trích dẫn' : 'Reply / Quote'}
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveThreadRootId(m.id);
                                setRightTab('thread');
                                setShowRightPane(true);
                              }}
                              className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={lang === 'vi' ? 'Mở Thread' : 'Open Thread'}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openConvertToTaskModal(m)}
                              className="p-1 rounded text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                              title={lang === 'vi' ? 'Chuyển thành Công việc' : 'Convert to Task'}
                            >
                              <ListTodo className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setOpenMessageMenuId(menuOpen ? null : m.id)}
                              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={lang === 'vi' ? 'Thêm tùy chọn' : 'More actions'}
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>

                            {menuOpen && (
                              <div className="absolute right-0 top-full mt-1 z-20 w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    togglePinChatMessage(m.id);
                                    setOpenMessageMenuId(null);
                                  }}
                                  className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Pin className="w-3.5 h-3.5 text-amber-600" />
                                  <span>{m.pinned ? (lang === 'vi' ? 'Bỏ ghim' : 'Unpin') : lang === 'vi' ? 'Ghim tin' : 'Pin'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    toggleImportantChatMessage(m.id);
                                    setOpenMessageMenuId(null);
                                  }}
                                  className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Star className="w-3.5 h-3.5 text-rose-500" />
                                  <span>
                                    {m.important
                                      ? lang === 'vi' ? 'Bỏ quan trọng' : 'Unmark important'
                                      : lang === 'vi' ? 'Đánh dấu quan trọng' : 'Mark important'}
                                  </span>
                                </button>
                                {(isOwn || currentUser.role === 'super_admin') && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMessageId(m.id);
                                      setEditingText(m.text);
                                      setOpenMessageMenuId(null);
                                    }}
                                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-blue-600" />
                                    <span>{lang === 'vi' ? 'Chỉnh sửa' : 'Edit'}</span>
                                  </button>
                                )}
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      deleteChatMessage(m.id);
                                      setOpenMessageMenuId(null);
                                    }}
                                    className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>{lang === 'vi' ? 'Thu hồi' : 'Delete'}</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Soft Reply Quote (no border-l-2) */}
                        {m.replyPreview && (
                          <div className="mt-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/70 px-2.5 py-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {m.replyPreview}
                          </div>
                        )}

                        {/* Inline Editor OR Message Body */}
                        {editingMessageId === m.id ? (
                          <div className="mt-2 space-y-2">
                            <textarea
                              rows={2}
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-blue-400 focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setEditingMessageId(null);
                                  setEditingText('');
                                }}
                              >
                                {lang === 'vi' ? 'Hủy' : 'Cancel'}
                              </SecondaryButton>
                              <PrimaryButton
                                size="sm"
                                onClick={async () => {
                                  const ok = await editChatMessage(m.id, editingText);
                                  if (ok) {
                                    setEditingMessageId(null);
                                    setEditingText('');
                                  }
                                }}
                              >
                                {lang === 'vi' ? 'Lưu' : 'Save'}
                              </PrimaryButton>
                            </div>
                          </div>
                        ) : (
                          <p
                            className={`mt-1 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                              m.deletedAt
                                ? 'italic text-slate-400 dark:text-slate-500'
                                : 'text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {renderMessageTextWithMentions(m.text)}
                          </p>
                        )}

                        {/* Retry banner if failed */}
                        {m.deliveryStatus === 'FAILED' && (
                          <div className="mt-1.5 flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300">
                            <span>
                              {lang === 'vi' ? 'Gửi tin nhắn thất bại.' : 'Failed to deliver.'}
                            </span>
                            <button
                              type="button"
                              onClick={() => retryFailedMessage(m.id)}
                              className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>{lang === 'vi' ? 'Thử lại' : 'Retry'}</span>
                            </button>
                          </div>
                        )}

                        {/* Live RBAC-Checked Business Entity Card */}
                        {m.linkedRef && !m.deletedAt && <BusinessEntityCard linkedRef={m.linkedRef} />}

                        {/* Private Attachments */}
                        {!m.deletedAt && m.attachments && m.attachments.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {m.attachments.map((att) => {
                              const allowedAtt = canUserAccessAttachment(currentUser, att);
                              const originalAvailable = hasPrivateFileReceipt(att);
                              return (
                                <div
                                  key={att.id}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <FolderLock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                      {allowedAtt ? att.fileName : '[Chứng từ mật — Giới hạn RBAC]'}
                                    </span>
                                    <span className="text-[10.5px] font-mono text-slate-400 shrink-0 hidden sm:inline">
                                      {att.fileSizeKb} KB · {att.accessLevel}{!originalAvailable && (lang === 'vi' ? ' · Chưa có tệp gốc' : ' · Original unavailable')}
                                    </span>
                                  </div>
                                  {allowedAtt ? (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => void handleOpenAttachment(att, m)}
                                        className="px-2 py-0.5 rounded text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <Eye className="w-3 h-3" />
                                        <span>{originalAvailable ? (lang === 'vi' ? 'Xem' : 'View') : (lang === 'vi' ? 'Khôi phục/tải tệp cũ' : 'Recover/download legacy file')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSyncAttachmentToVault(att, m)
                                        }
                                        className="px-1.5 py-0.5 rounded text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                        disabled={!originalAvailable || !can('documents:write')}
                                        title={lang === 'vi' ? 'Lưu vào Kho chứng từ' : 'Save to Document Vault'}
                                      >
                                        +Vault
                                      </button>
                                    </div>
                                  ) : (
                                    <Lock className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Existing Reactions & Thread Link (only rendered when present) */}
                        {!m.deletedAt &&
                          ((m.reactions && Object.keys(m.reactions).length > 0) || replyCount > 0) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                              {m.reactions &&
                                Object.entries(m.reactions).map(([emoji, userIds]) => {
                                  const reacted = userIds.includes(currentUser.id);
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => toggleChatReaction(m.id, emoji)}
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md transition cursor-pointer ${
                                        reacted
                                          ? 'bg-blue-600/12 text-blue-700 dark:text-blue-300 font-semibold'
                                          : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      <span className="font-mono tabular-nums">{userIds.length}</span>
                                    </button>
                                  );
                                })}
                              {replyCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveThreadRootId(m.id);
                                    setRightTab('thread');
                                    setShowRightPane(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer"
                                >
                                  <span>
                                    {replyCount} {lang === 'vi' ? 'phản hồi Thread' : 'replies'}
                                  </span>
                                  <ChevronRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}
                      </div>
                    </div>
                  </div>
                  </React.Fragment>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Minimal Unified Composer */}
          <form
            onSubmit={handleSend}
            className="p-3 border-t border-slate-200/80 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 space-y-2 shrink-0"
          >
            {/* Active Reply / Linked Card / Staged Attachment Classification Strip */}
            {(replyTo || attachedRef || stagedAttachments.length > 0) && (
              <div className="px-2.5 py-2 rounded-xl bg-slate-100/85 dark:bg-slate-800/80 space-y-1.5 text-[11px]">
                {replyTo && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300 truncate">
                      {lang === 'vi' ? 'Trả lời' : 'Replying to'} <b>{replyTo.senderName}</b>:{' '}
                      {replyTo.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {attachedRef && (
                  <div className="flex items-center justify-between gap-2 text-blue-700 dark:text-blue-400 font-mono">
                    <span className="truncate">
                      {attachedRef.type} · {attachedRef.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachedRef(undefined)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {stagedAttachments.length > 0 && (
                  <div className="space-y-1.5 pt-0.5">
                    <PrivateChatDraftList files={fileDrafts} />
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                      <select
                        value={attachmentCategory}
                        disabled={fileDrafts.classificationLocked}
                        onChange={(e) => setAttachmentCategory(e.target.value as DocumentCategory)}
                        className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px]"
                      >
                        <option value="COMMERCIAL_INVOICE">Commercial Invoice</option>
                        <option value="BILL_OF_LADING">Bill of Lading</option>
                        <option value="QUOTATION_PDF">Quotation PDF</option>
                        <option value="PACKING_LIST">Packing List</option>
                        <option value="CERT_OF_ORIGIN">C/O</option>
                        <option value="CUSTOMS_DECLARATION">Customs</option>
                        <option value="CONTRACT">Contract</option>
                      </select>
                      <select
                        value={attachmentAccessLevel}
                        disabled={fileDrafts.classificationLocked}
                        onChange={(e) =>
                          setAttachmentAccessLevel(e.target.value as DocumentRecord['accessLevel'])
                        }
                        className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px]"
                      >
                        <option value="DEPARTMENT">Access: Department</option>
                        <option value="PUBLIC_TEAM">Access: Company Team</option>
                        <option value="FINANCE_ONLY">Access: Finance Only</option>
                        <option value="CONFIDENTIAL">Access: Confidential</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* @Mention Autocomplete */}
            {mentionQuery !== null && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-36 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800">
                {state.users
                  .filter(
                    (u) =>
                      !mentionQuery ||
                      u.name.toLowerCase().includes(mentionQuery) ||
                      u.email.toLowerCase().includes(mentionQuery)
                  )
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => insertMention(u.name)}
                      className="w-full px-3 py-1.5 text-left text-xs hover:bg-blue-50 dark:hover:bg-blue-950/30 flex items-center justify-between cursor-pointer"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        @{u.name}
                      </span>
                      <span className="text-[10.5px] text-slate-500">{u.title}</span>
                    </button>
                  ))}
              </div>
            )}

            {/* Business Entity Card Picker */}
            {entityPickerOpen && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 space-y-2">
                <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[10.5px]">
                  {[
                    'ALL',
                    'CUSTOMER',
                    'RFQ',
                    'RATE',
                    'QUOTATION',
                    'BOOKING',
                    'SHIPMENT',
                    'PROFIT_APPROVAL',
                    'DOCUMENT',
                    'TASK',
                  ].map((tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => setEntityFilterType(tp)}
                      className={`px-2 py-0.5 rounded font-mono whitespace-nowrap cursor-pointer ${
                        entityFilterType === tp
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tp}
                    </button>
                  ))}
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800">
                  {linkableEntities.map((item, idx) => (
                    <button
                      key={`${item.type}-${idx}`}
                      type="button"
                      onClick={() => {
                        setAttachedRef(item);
                        setEntityPickerOpen(false);
                      }}
                      className="w-full px-2.5 py-2 text-left text-xs hover:bg-blue-50/70 dark:hover:bg-blue-950/30 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200">{item.label}</span>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">{item.type}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.doc,.docx,.csv,.txt"
                onChange={handleSelectFiles}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                title={lang === 'vi' ? 'Đính kèm chứng từ bảo mật' : 'Attach private document'}
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setEntityPickerOpen((v) => !v)}
                className={`p-2 rounded-lg transition cursor-pointer shrink-0 ${
                  entityPickerOpen || attachedRef
                    ? 'bg-blue-600/12 text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={lang === 'vi' ? 'Gắn Thẻ hồ sơ Live' : 'Link Live Business Card'}
              >
                <Link2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleDraftChange(`${draft}@`)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                title={lang === 'vi' ? 'Nhắc tên (@)' : 'Mention (@)'}
              >
                <AtSign className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMarkImportantDraft((v) => !v)}
                className={`p-2 rounded-lg transition cursor-pointer shrink-0 ${
                  markImportantDraft
                    ? 'bg-rose-500/15 text-rose-600'
                    : 'text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={lang === 'vi' ? 'Đánh dấu tin quan trọng' : 'Mark important'}
              >
                <Star className={`w-4 h-4 ${markImportantDraft ? 'fill-current' : ''}`} />
              </button>

              <textarea
                rows={1}
                value={draft}
                disabled={fileDrafts.uploading}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder={
                  lang === 'vi'
                    ? `Nhắn vào #${activeThreadMeta.name}...`
                    : `Message #${activeThreadMeta.name}...`
                }
                className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none max-h-24"
              />

              <PrimaryButton
                type="submit"
                size="sm"
                disabled={fileDrafts.uploading || (!draft.trim() && stagedAttachments.length === 0)}
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </PrimaryButton>
            </div>
          </form>
        </section>

        {/* PANE 3: COLLAPSIBLE CONTEXTUAL DRAWER (slide-over on mobile/iPad, docked on xl+) */}
        {showRightPane && (
          <>
            <div
              className="xl:hidden fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[2px]"
              onClick={() => setShowRightPane(false)}
              aria-hidden="true"
            />
            <aside className="fixed inset-y-0 right-0 z-50 w-[min(340px,90vw)] h-[100dvh] pb-safe shadow-2xl xl:shadow-none xl:static xl:z-auto xl:w-auto xl:h-auto xl:pb-0 flex flex-col border-l border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 xl:bg-slate-50/40 xl:dark:bg-slate-950/30 min-h-0">
            <div className="px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="grid grid-cols-3 gap-1 flex-1 text-[11px]">
                {[
                  { id: 'record', label: lang === 'vi' ? 'Hồ sơ & Việc' : 'Context' },
                  { id: 'thread', label: 'Thread' },
                  { id: 'ai', label: 'Gemini AI' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRightTab(t.id as typeof rightTab)}
                    className={`py-1 px-2 rounded-lg font-semibold truncate transition cursor-pointer ${
                      rightTab === t.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowRightPane(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                title={lang === 'vi' ? 'Đóng panel' : 'Close panel'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* TAB 1: CONTEXT (LINKED RECORD + PROGRESS + MEMBERS + TASKS + FILES) */}
              {rightTab === 'record' && (
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800 space-y-4">
                  {/* Linked Record */}
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                      {lang === 'vi' ? 'Hồ sơ liên kết' : 'Linked Record'}
                    </h3>
                    {threadLinkedRef ? (
                      <BusinessEntityCard linkedRef={threadLinkedRef} />
                    ) : (
                      <p className="text-[11.5px] text-slate-500">
                        {lang === 'vi'
                          ? 'Gắn thẻ Báo giá, Lô hàng hoặc RFQ trực tiếp trong tin nhắn.'
                          : 'Share a Quotation, Shipment, or RFQ card inside messages.'}
                      </p>
                    )}
                  </div>

                  {/* Workflow Progress */}
                  <div className="pt-3 space-y-2">
                    <button
                      type="button"
                      onClick={() => setWorkflowExpanded((v) => !v)}
                      className="w-full flex items-center justify-between text-xs cursor-pointer"
                    >
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {lang === 'vi' ? 'Tiến độ xử lý' : 'Workflow Progress'}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                        {threadWorkflow.overallPct}%
                        {workflowExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </button>
                    <div className="h-1 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 dark:bg-blue-500 transition-all"
                        style={{ width: `${threadWorkflow.overallPct}%` }}
                      />
                    </div>
                    {threadWorkflow.blockerReason && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        {threadWorkflow.blockerReason}
                      </p>
                    )}
                    {workflowExpanded && (
                      <div className="space-y-1.5 pt-1">
                        {threadWorkflow.stages.map((st) => (
                          <div key={st.key} className="flex items-center gap-2 text-[11px]">
                            {st.completed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : st.active ? (
                              <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            ) : (
                              <span className="w-3.5 h-3.5 rounded-full border border-slate-300 dark:border-slate-700 shrink-0" />
                            )}
                            <span
                              className={
                                st.completed
                                  ? 'text-slate-700 dark:text-slate-200'
                                  : st.active
                                  ? 'text-blue-700 dark:text-blue-300 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {lang === 'vi' ? st.labelVi : st.labelEn}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Linked Tasks */}
                  <div className="pt-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                        {lang === 'vi' ? 'Công việc liên kết' : 'Tasks'} ({threadTasks.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveModule('team')}
                        className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {lang === 'vi' ? 'Kanban →' : 'Kanban →'}
                      </button>
                    </div>
                    {threadTasks.length === 0 ? (
                      <p className="text-[11.5px] text-slate-500">
                        {lang === 'vi'
                          ? 'Dùng biểu tượng Giao việc trên tin nhắn để tạo công việc.'
                          : 'Use the Task action on any message to assign work.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                        {threadTasks.map((tsk) => (
                          <div key={tsk.id} className="py-2 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <StatusText
                                label={tsk.status}
                                tone={
                                  tsk.status === 'DONE'
                                    ? 'success'
                                    : tsk.priority === 'URGENT'
                                    ? 'danger'
                                    : 'info'
                                }
                              />
                              <span className="font-mono text-[10.5px] text-slate-400">
                                {tsk.dueDate}
                              </span>
                            </div>
                            <p className="font-medium text-slate-900 dark:text-white">{tsk.title}</p>
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span>{tsk.assigneeName}</span>
                              {tsk.status !== 'DONE' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateTaskStatus(
                                      tsk.id,
                                      tsk.status === 'TODO'
                                        ? 'IN_PROGRESS'
                                        : tsk.status === 'IN_PROGRESS'
                                        ? 'REVIEW'
                                        : 'DONE'
                                    )
                                  }
                                  className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {tsk.status === 'REVIEW'
                                    ? lang === 'vi' ? 'Hoàn thành ✓' : 'Complete ✓'
                                    : lang === 'vi' ? 'Bước tiếp →' : 'Advance →'}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Channel Members */}
                  {activeThreadMeta.type !== 'DM' && (
                    <div className="pt-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {lang === 'vi' ? 'Thành viên' : 'Members'}
                        </span>
                        {canManageActiveThread && (
                          <button
                            type="button"
                            onClick={() => setMemberModalOpen(true)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>{lang === 'vi' ? 'Quản trị' : 'Manage'}</span>
                          </button>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {(activeThreadMeta.participantIds || state.users.map((u) => u.id)).map(
                          (uid) => {
                            const u = state.users.find((x) => x.id === uid);
                            if (!u) return null;
                            const isChanAdmin = activeThreadMeta.adminIds?.includes(uid);
                            const isOnline = onlineUserIds.includes(uid);
                            return (
                              <div key={uid} className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                                    }`}
                                  />
                                  <span className="truncate text-slate-700 dark:text-slate-200">
                                    {u.name}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                  {isChanAdmin ? 'ADMIN' : u.departmentId.replace('dept-', '')}
                                </span>
                              </div>
                            );
                          }
                        )}
                      </div>
                    </div>
                  )}

                  {/* Shared Private Files */}
                  <div className="pt-3 space-y-2">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                      {lang === 'vi' ? 'Tệp đã chia sẻ' : 'Shared Files'} ({threadAttachments.length})
                    </h3>
                    {threadAttachments.length === 0 ? (
                      <p className="text-[11.5px] text-slate-500">
                        {lang === 'vi' ? 'Chưa có tệp nào.' : 'No shared files yet.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                        {threadAttachments.map(({ msg, att }) => (
                          <div
                            key={att.id}
                            className="py-1.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                                {att.fileName}
                              </p>
                              <p className="text-[10.5px] font-mono text-slate-400">
                                {att.fileSizeKb} KB · {msg.senderName}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleOpenAttachment(att, msg)}
                              className="p-1 rounded text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Admin Retention Policy */}
                  {can('admin:manage') && (
                    <div className="pt-3 space-y-2 text-xs">
                      <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{lang === 'vi' ? 'Lưu giữ dữ liệu' : 'Retention Policy'}</span>
                      </p>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={30}
                          max={3650}
                          value={retentionDaysInput}
                          onChange={(e) => setRetentionDaysInput(Number(e.target.value) || 365)}
                          className="w-20 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                        />
                        <span className="text-[11px] text-slate-500">
                          {lang === 'vi' ? 'ngày' : 'days'}
                        </span>
                        <SecondaryButton
                          size="sm"
                          onClick={() => purgeConnectRetention(retentionDaysInput)}
                        >
                          {lang === 'vi' ? 'Áp dụng' : 'Enforce'}
                        </SecondaryButton>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: NESTED THREAD VIEW */}
              {rightTab === 'thread' && (
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                    {lang === 'vi' ? 'Thảo luận theo chủ đề' : 'Topic Thread'}
                  </h3>
                  {!activeThreadRootMsg ? (
                    <p className="text-xs text-slate-500">
                      {lang === 'vi'
                        ? 'Chọn biểu tượng Thread trên bất kỳ tin nhắn nào để trả lời riêng theo chủ đề.'
                        : 'Select the thread action on any message to reply in focus.'}
                    </p>
                  ) : (
                    <>
                      <div className="p-2.5 rounded-xl bg-white/85 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {activeThreadRootMsg.senderName}
                        </p>
                        <p className="text-slate-700 dark:text-slate-300">
                          {activeThreadRootMsg.text}
                        </p>
                      </div>
                      <div className="divide-y divide-slate-200/70 dark:divide-slate-800 pl-2">
                        {activeThreadReplies.map((r) => (
                          <div key={r.id} className="py-2 text-xs space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {r.senderName}
                              </span>
                              <span className="font-mono tabular-nums text-slate-400">
                                {r.timestamp.slice(11, 16)}
                              </span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-300">{r.text}</p>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={handleSendThreadReply} className="flex gap-1.5 pt-1">
                        <input
                          value={threadReplyDraft}
                          onChange={(e) => setThreadReplyDraft(e.target.value)}
                          placeholder={lang === 'vi' ? 'Trả lời Thread...' : 'Reply in thread...'}
                          className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        />
                        <PrimaryButton type="submit" size="sm" disabled={!threadReplyDraft.trim()}>
                          <Send className="w-3 h-3" />
                        </PrimaryButton>
                      </form>
                    </>
                  )}
                </div>
              )}

              {/* TAB 3: GEMINI AI CONNECT COPILOT */}
              {rightTab === 'ai' && (
                <div className="space-y-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Sunrise Connect AI</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {lang === 'vi'
                        ? 'Chỉ đọc ngữ cảnh kênh được phép theo RBAC. Không tự ý gửi tin hoặc duyệt Profit.'
                        : 'RBAC-scoped to this thread. Read-only advisory.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {[
                      { mode: 'SUMMARIZE_THREAD', vi: 'Tóm tắt kênh', en: 'Summarize' },
                      { mode: 'EXTRACT_TASKS', vi: 'Trích xuất Task', en: 'Extract Tasks' },
                      { mode: 'SHIFT_HANDOVER', vi: 'Bàn giao ca', en: 'Handover' },
                      { mode: 'TRANSLATE', vi: 'Dịch VI ↔ EN', en: 'Translate' },
                      { mode: 'DRAFT_REPLY', vi: 'Gợi ý trả lời', en: 'Draft Reply' },
                      { mode: 'INCOMPLETE_TASKS', vi: 'Việc dang dở', en: 'Blockers' },
                      { mode: 'RECORD_SUMMARY', vi: 'Tóm tắt hồ sơ', en: 'Record Brief' },
                    ].map((btn) => (
                      <button
                        key={btn.mode}
                        type="button"
                        disabled={aiLoading}
                        onClick={() => handleRunAiCopilot(btn.mode)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200/80 dark:border-slate-700 bg-white/85 dark:bg-slate-900/80 hover:border-indigo-400 text-left font-medium text-slate-800 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
                      >
                        {lang === 'vi' ? btn.vi : btn.en}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <textarea
                      rows={2}
                      value={aiCustomPrompt}
                      onChange={(e) => setAiCustomPrompt(e.target.value)}
                      placeholder={
                        lang === 'vi' ? 'Hỏi AI về ngữ cảnh kênh này...' : 'Ask AI about this thread...'
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                    <PrimaryButton
                      size="sm"
                      className="w-full"
                      disabled={aiLoading}
                      onClick={() => handleRunAiCopilot('SUMMARIZE_THREAD')}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{aiLoading ? (lang === 'vi' ? 'Đang phân tích...' : 'Analyzing...') : 'Gemini AI'}</span>
                    </PrimaryButton>
                  </div>

                  {aiError && (
                    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                      {aiError}
                    </div>
                  )}

                  {aiResult && (
                    <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10.5px] font-semibold text-indigo-600 dark:text-indigo-400">
                          {aiResult.mode}
                        </span>
                        {aiResult.mode === 'DRAFT_REPLY' && (
                          <button
                            type="button"
                            onClick={() => setDraft(aiResult.text)}
                            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {lang === 'vi' ? 'Chèn vào ô nhập →' : 'Insert →'}
                          </button>
                        )}
                      </div>
                      <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {aiResult.text}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
          </>
        )}
      </GlassCard>

      {/* CREATE CHANNEL / BUSINESS THREAD MODAL */}
      <ModalDialog
        open={newChannelOpen}
        onClose={() => setNewChannelOpen(false)}
        title={lang === 'vi' ? 'Tạo Kênh / Hội thoại Nghiệp vụ Mới' : 'Create Sunrise Connect Thread'}
      >
        <form onSubmit={handleCreateChannelSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại hội thoại' : 'Thread Type'}</label>
              <select
                value={newChanForm.channelKind}
                onChange={(e) =>
                  setNewChanForm({ ...newChanForm, channelKind: e.target.value as ChatChannelKind })
                }
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                <option value="GROUP">Nhóm phối hợp / Group</option>
                <option value="DEPARTMENT">Phòng ban / Department</option>
                <option value="PROJECT">Dự án / Project</option>
                <option value="CUSTOMER">Theo Khách hàng (CUS)</option>
                <option value="RFQ">Theo RFQ</option>
                <option value="QUOTATION">Theo Báo giá (QT)</option>
                <option value="BOOKING">Theo Booking</option>
                <option value="SHIPMENT">Theo Lô hàng (SR)</option>
                <option value="PROFIT_APPROVAL">Phê duyệt Profit</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phạm vi hiển thị' : 'Visibility'}</label>
              <select
                value={newChanForm.visibility}
                onChange={(e) =>
                  setNewChanForm({
                    ...newChanForm,
                    visibility: e.target.value as 'PUBLIC' | 'PRIVATE',
                  })
                }
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                <option value="PUBLIC">Công khai công ty (Public)</option>
                <option value="PRIVATE">Kênh riêng tư (Private RBAC)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tên kênh *' : 'Channel Name *'}</label>
            <input
              required
              value={newChanForm.name}
              onChange={(e) => setNewChanForm({ ...newChanForm, name: e.target.value })}
              placeholder="vd: han-fra-air-desk"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại hồ sơ gắn kèm' : 'Linked Entity Type'}</label>
              <select
                value={newChanForm.linkedEntityType}
                onChange={(e) =>
                  setNewChanForm({
                    ...newChanForm,
                    linkedEntityType: e.target.value as ChatLinkedEntityType | '',
                  })
                }
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                <option value="">-- Không gắn hồ sơ --</option>
                <option value="CUSTOMER">CUSTOMER</option>
                <option value="RFQ">RFQ</option>
                <option value="QUOTATION">QUOTATION</option>
                <option value="BOOKING">BOOKING</option>
                <option value="SHIPMENT">SHIPMENT</option>
                <option value="PROFIT_APPROVAL">PROFIT_APPROVAL</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã hồ sơ (vd: QT-2026-0412)' : 'Record Code'}</label>
              <input
                value={newChanForm.linkedCode}
                onChange={(e) => setNewChanForm({ ...newChanForm, linkedCode: e.target.value })}
                placeholder="QT-2026-0412 / SR-2026-0102"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mô tả mục tiêu' : 'Description'}</label>
            <input
              value={newChanForm.description}
              onChange={(e) => setNewChanForm({ ...newChanForm, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setNewChannelOpen(false)}>
              {lang === 'vi' ? 'Hủy' : 'Cancel'}
            </SecondaryButton>
            <PrimaryButton type="submit">{lang === 'vi' ? 'Tạo hội thoại' : 'Create Thread'}</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* CONVERT MESSAGE TO TASK MODAL */}
      <ModalDialog
        open={Boolean(taskModalMsg)}
        onClose={() => setTaskModalMsg(null)}
        title={lang === 'vi' ? 'Chuyển tin nhắn thành Công việc / Yêu cầu' : 'Convert Message to Linked Task'}
      >
        <form onSubmit={handleCreateTaskFromMsg} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phân loại nghiệp vụ' : 'Task Category'}</label>
            <select
              value={taskForm.taskType}
              onChange={(e) => setTaskForm({ ...taskForm, taskType: e.target.value as ChatTaskCategory })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              {TASK_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === 'vi' ? c.vi : c.en}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tiêu đề công việc *' : 'Title *'}</label>
            <input
              required
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Người phụ trách' : 'Assignee'}</label>
              <select
                value={taskForm.assigneeId}
                onChange={(e) => setTaskForm({ ...taskForm, assigneeId: e.target.value })}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                {state.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ưu tiên' : 'Priority'}</label>
              <select
                value={taskForm.priority}
                onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as TeamTask['priority'] })}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                <option value="URGENT">URGENT</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Deadline</label>
              <input
                type="date"
                value={taskForm.dueDate}
                onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã hồ sơ liên kết' : 'Linked Record Code'}</label>
            <input
              value={taskForm.linkedEntity}
              onChange={(e) => setTaskForm({ ...taskForm, linkedEntity: e.target.value })}
              placeholder="QT-2026-0412 / SR-2026-0102"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setTaskModalMsg(null)}>
              {lang === 'vi' ? 'Hủy' : 'Cancel'}
            </SecondaryButton>
            <PrimaryButton type="submit">{lang === 'vi' ? 'Tạo & Liên kết công việc' : 'Create Task'}</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* EDIT HISTORY MODAL */}
      <ModalDialog
        open={Boolean(historyModalMsg)}
        onClose={() => setHistoryModalMsg(null)}
        title={lang === 'vi' ? 'Lịch sử chỉnh sửa tin nhắn' : 'Message Edit History'}
      >
        <div className="space-y-3 text-xs">
          {historyModalMsg?.editHistory?.map((h, i) => (
            <div key={i} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex justify-between text-[11px] text-slate-500">
                <span className="font-semibold">{h.editedBy}</span>
                <span className="font-mono">{h.editedAt.slice(0, 19).replace('T', ' ')}</span>
              </div>
              <p className="text-slate-700 dark:text-slate-300">{h.previousText}</p>
            </div>
          ))}
        </div>
      </ModalDialog>

      {/* CHANNEL MEMBER GOVERNANCE MODAL */}
      <ModalDialog
        open={memberModalOpen}
        onClose={() => setMemberModalOpen(false)}
        title={lang === 'vi' ? 'Quản trị Thành viên & Quyền Kênh' : 'Manage Channel Members'}
      >
        <div className="space-y-3 text-xs">
          {state.users.map((u) => {
            const currentMembers = activeThreadMeta.participantIds || [];
            const isMember = currentMembers.includes(u.id);
            const isAdmin = activeThreadMeta.adminIds?.includes(u.id) ?? false;
            return (
              <div key={u.id} className="flex items-center justify-between py-2 border-b border-slate-200/70 dark:border-slate-800">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{u.name}</p>
                  <p className="text-[11px] text-slate-500">{u.title}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = isMember
                        ? currentMembers.filter((id) => id !== u.id)
                        : [...currentMembers, u.id];
                      void updateConnectChannelMembers(activeThreadId, { participantIds: next });
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                      isMember
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isMember ? (lang === 'vi' ? 'Thành viên' : 'Member') : (lang === 'vi' ? '+ Thêm' : '+ Add')}
                  </button>
                  {isMember && (
                    <button
                      type="button"
                      onClick={() => {
                        const admins = activeThreadMeta.adminIds || [];
                        const nextAdmins = isAdmin
                          ? admins.filter((id) => id !== u.id)
                          : [...admins, u.id];
                        void updateConnectChannelMembers(activeThreadId, { adminIds: nextAdmins });
                      }}
                      className={`px-2 py-1 rounded-lg font-mono text-[10.5px] cursor-pointer ${
                        isAdmin ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isAdmin ? 'ADMIN' : 'Set Admin'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </ModalDialog>

      {vaultTarget && state.chatMessages.some((message) => message.id === vaultTarget.context.messageId && message.channel === vaultTarget.context.threadId && !message.deletedAt)
        && <VaultCopyDialog target={vaultTarget} onClose={() => setVaultTarget(null)} />}

      {/* PRIVATE FILE PREVIEW MODAL */}
      <ModalDialog
        open={Boolean(previewModal)}
        onClose={() => {
          if (previewModal?.blobUrl) URL.revokeObjectURL(previewModal.blobUrl);
          setPreviewModal(null);
        }}
        title={previewModal?.attachment.fileName || 'Document Preview'}
      >
        {previewModal && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-mono text-[11px] text-slate-500">
                {previewModal.attachment.category} · {previewModal.attachment.mimeType} ·{' '}
                {previewModal.attachment.fileSizeKb} KB · {previewModal.attachment.accessLevel}
              </p>
              {previewModal.attachment.mimeType.startsWith('image/') && previewModal.blobUrl ? (
                <img
                  src={previewModal.blobUrl}
                  alt={previewModal.attachment.fileName}
                  className="max-h-72 rounded-lg object-contain mx-auto mt-2"
                />
              ) : (
                <div className="p-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] whitespace-pre-wrap mt-2">
                  {previewModal.previewText || previewModal.attachment.fileName}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              {previewModal.blobUrl && (
                <a
                  href={previewModal.blobUrl}
                  download={previewModal.attachment.fileName}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'vi' ? 'Tải xuống riêng tư' : 'Download Private File'}</span>
                </a>
              )}
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
