import { authenticatedFetch } from '../../lib/apiClient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileText,
  FolderPlus,
  Hash,
  Image as ImageIcon,
  Link2,
  ListTodo,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getDmThreadId, useOs } from '../../store/OsContext';
import {
  canUserAccessThread,
  validateAttachmentUpload,
} from '../../domain/connectEngine';
import type {
  ChatAttachment,
  ChatLinkedRef,
  ChatMessage,
  DocumentCategory,
  ModuleId,
  TeamTask,
} from '../../domain/types';
import { PrimaryButton, SecondaryButton, UserAvatar } from '../ui/GlassPrimitives';
import { BusinessEntityCard } from '../connect/BusinessEntityCard';

interface WorkspaceChatPanelProps {
  variant?: 'docked' | 'drawer' | 'full';
  onClose?: () => void;
  onNavigateModule?: (module: ModuleId) => void;
}

type QuickFilter = 'ALL' | 'PINNED' | 'FILES' | 'LINKED';

const QUICK_REACTIONS = ['👍', '✅', '👀', '⏳', '🔥'];

function getDeptShortLabel(deptName?: string): string {
  if (!deptName) return '';
  const low = deptName.toLowerCase();
  if (low.includes('pricing')) return 'Pricing';
  if (low.includes('kinh doanh') || low.includes('sales')) return 'Kinh doanh';
  if (low.includes('chứng từ') || low.includes('điều độ') || low.includes('ops')) return 'Docs & Ops';
  if (low.includes('giám đốc') || low.includes('director') || low.includes('exec')) return 'BGĐ';
  if (low.includes('kế toán') || low.includes('finance') || low.includes('account')) return 'Kế toán';
  return deptName.slice(0, 12);
}

function getDeptBadgeClass(deptName?: string): string {
  if (!deptName) return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  const low = deptName.toLowerCase();
  if (low.includes('pricing')) return 'bg-sky-500/12 text-sky-700 dark:text-sky-300';
  if (low.includes('kinh doanh') || low.includes('sales')) return 'bg-blue-500/12 text-blue-700 dark:text-blue-300';
  if (low.includes('chứng từ') || low.includes('điều độ') || low.includes('ops')) return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
  if (low.includes('giám đốc') || low.includes('director')) return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
  if (low.includes('kế toán') || low.includes('finance')) return 'bg-violet-500/12 text-violet-700 dark:text-violet-300';
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
}

function formatDateDivider(iso: string, lang: 'vi' | 'en'): string {
  const day = iso.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (day === today) return lang === 'vi' ? 'Hôm nay' : 'Today';
  if (day === yesterday) return lang === 'vi' ? 'Hôm qua' : 'Yesterday';
  const parts = day.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : day;
}

function isWithinGroupingWindow(aIso: string, bIso: string): boolean {
  const a = new Date(aIso).getTime();
  const b = new Date(bIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  return Math.abs(b - a) <= 5 * 60 * 1000 && aIso.slice(0, 10) === bIso.slice(0, 10);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export const WorkspaceChatPanel: React.FC<WorkspaceChatPanelProps> = ({
  variant = 'full',
  onClose,
  onNavigateModule,
}) => {
  const {
    state,
    currentUser,
    lang,
    setActiveModule,
    onlineUserIds,
    typingByThread,
    sendChatMessage,
    createChatChannel,
    togglePinChatMessage,
    toggleChatReaction,
    deleteChatMessage,
    sendTypingSignal,
    markChatThreadRead,
    convertMessageToTask,
    downloadPrivateAttachment,
    uploadDocument,
    pushToast,
  } = useOs();

  const [activeThreadId, setActiveThreadId] = useState<string>('sales-pricing');
  const [draft, setDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ALL');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [threadRootId, setThreadRootId] = useState<string | null>(null);
  const [threadDraft, setThreadDraft] = useState('');
  const [attachedRef, setAttachedRef] = useState<ChatLinkedRef | undefined>(undefined);
  const [stagedAttachments, setStagedAttachments] = useState<ChatAttachment[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [mobileShowThreads, setMobileShowThreads] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Quick Task modal-less inline sheet
  const [taskTargetMsg, setTaskTargetMsg] = useState<ChatMessage | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssigneeId, setTaskAssigneeId] = useState(state.users[0]?.id || currentUser.id);
  const [taskPriority, setTaskPriority] = useState<TeamTask['priority']>('HIGH');

  // AI Summary inline card
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Inline @mention & #ref autocomplete
  const [mentionTrigger, setMentionTrigger] = useState<{ kind: '@' | '#'; query: string } | null>(null);

  // Track initial unread boundary when switching threads
  const [unreadDividerAt, setUnreadDividerAt] = useState<string>('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const channels = useMemo(() => {
    const base = state.chatThreads || [
      { id: 'general', type: 'CHANNEL' as const, name: 'general' },
      { id: 'sales-pricing', type: 'CHANNEL' as const, name: 'sales-pricing' },
      { id: 'ops-desk', type: 'CHANNEL' as const, name: 'ops-desk' },
      {
        id: 'finance-approvals',
        type: 'CHANNEL' as const,
        name: 'finance-approvals',
        visibility: 'PRIVATE' as const,
      },
    ];
    return base.filter((t) => t.type === 'CHANNEL' && canUserAccessThread(currentUser, t));
  }, [currentUser, state.chatThreads]);

  useEffect(() => {
    if (activeThreadId.startsWith('dm:')) return;
    if (!channels.some((c) => c.id === activeThreadId) && channels[0]) {
      setActiveThreadId(channels[0].id);
    }
  }, [activeThreadId, channels]);

  // Capture unread timestamp snapshot BEFORE marking thread as read
  useEffect(() => {
    setUnreadDividerAt(state.chatReadAt?.[activeThreadId] || '');
    setThreadRootId(null);
    setAiSummary(null);
    setAiError(null);
    setAiOpen(false);
    markChatThreadRead(activeThreadId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);

  const userLookup = useMemo(() => {
    const map = new Map<string, (typeof state.users)[number]>();
    state.users.forEach((u) => map.set(u.id, u));
    return map;
  }, [state.users]);

  const deptLookup = useMemo(() => {
    const map = new Map<string, string>();
    state.departments.forEach((d) => map.set(d.id, d.name));
    return map;
  }, [state.departments]);

  const colleagues = useMemo(
    () => state.users.filter((u) => u.id !== currentUser.id),
    [state.users, currentUser.id]
  );

  const onlineCount = useMemo(
    () => onlineUserIds.filter((id) => userLookup.has(id)).length || 1,
    [onlineUserIds, userLookup]
  );

  const getUnreadCount = (threadId: string) => {
    const readAt = state.chatReadAt?.[threadId] || '';
    return state.chatMessages.filter(
      (m) =>
        m.channel === threadId &&
        m.senderId !== currentUser.id &&
        !m.deletedAt &&
        (!readAt || m.timestamp > readAt)
    ).length;
  };

  // Replies count per parent message
  const repliesByParent = useMemo(() => {
    const map = new Map<string, ChatMessage[]>();
    state.chatMessages.forEach((m) => {
      if (m.channel === activeThreadId && m.parentMessageId && !m.deletedAt) {
        const list = map.get(m.parentMessageId) || [];
        list.push(m);
        map.set(m.parentMessageId, list);
      }
    });
    return map;
  }, [activeThreadId, state.chatMessages]);

  const activeThreadRoot = useMemo(
    () =>
      threadRootId
        ? state.chatMessages.find((m) => m.id === threadRootId) || null
        : null,
    [state.chatMessages, threadRootId]
  );

  const threadMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.chatMessages.filter((m) => {
      if (m.channel !== activeThreadId || m.parentMessageId) return false;
      if (quickFilter === 'PINNED' && !m.pinned) return false;
      if (quickFilter === 'FILES' && !(m.attachments && m.attachments.length > 0)) return false;
      if (quickFilter === 'LINKED' && !m.linkedRef) return false;
      if (!q) return true;
      return (
        m.text.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.linkedRef?.label.toLowerCase().includes(q) ?? false) ||
        (m.attachments?.some((a) => a.fileName.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [activeThreadId, quickFilter, searchQuery, state.chatMessages]);

  const pinnedCount = useMemo(
    () => state.chatMessages.filter((m) => m.channel === activeThreadId && m.pinned && !m.deletedAt).length,
    [activeThreadId, state.chatMessages]
  );

  const filesCount = useMemo(
    () =>
      state.chatMessages.filter(
        (m) => m.channel === activeThreadId && !m.deletedAt && m.attachments && m.attachments.length > 0
      ).length,
    [activeThreadId, state.chatMessages]
  );

  const linkedCount = useMemo(
    () =>
      state.chatMessages.filter(
        (m) => m.channel === activeThreadId && !m.deletedAt && Boolean(m.linkedRef)
      ).length,
    [activeThreadId, state.chatMessages]
  );

  const activeTypers = useMemo(() => {
    const ids = typingByThread[activeThreadId] || [];
    return ids
      .filter((id) => id !== currentUser.id)
      .map((id) => userLookup.get(id)?.name)
      .filter((name): name is string => Boolean(name));
  }, [activeThreadId, currentUser.id, typingByThread, userLookup]);

  useEffect(() => {
    if (!threadRootId) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeThreadId, threadMessages.length, threadRootId]);

  const linkableEntities = useMemo<ChatLinkedRef[]>(() => {
    const items: ChatLinkedRef[] = [];
    state.quotations.slice(0, 8).forEach((q) => {
      items.push({ type: 'QUOTATION', entityId: q.id, label: `${q.quoteNo} · ${q.customerName}`, module: 'quotations' });
    });
    state.shipments.slice(0, 8).forEach((s) => {
      items.push({ type: 'SHIPMENT', entityId: s.id, label: `${s.jobNo} (${s.pol} → ${s.pod})`, module: 'shipments' });
    });
    state.customers.slice(0, 6).forEach((c) => {
      items.push({ type: 'CUSTOMER', entityId: c.id, label: `${c.code} · ${c.companyName}`, module: 'crm' });
    });
    return items;
  }, [state.customers, state.quotations, state.shipments]);

  const mentionSuggestions = useMemo(() => {
    if (!mentionTrigger) return [];
    const q = mentionTrigger.query.toLowerCase();
    if (mentionTrigger.kind === '@') {
      const deptItems = state.departments
        .filter((d) => !q || d.name.toLowerCase().includes(q))
        .slice(0, 3)
        .map((d) => ({
          id: `dept-${d.id}`,
          kind: 'DEPT' as const,
          label: getDeptShortLabel(d.name) || d.name,
          sub: d.name,
          insert: `@${(getDeptShortLabel(d.name) || d.name).replace(/\s+/g, '')} `,
        }));
      const userItems = state.users
        .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
        .slice(0, 5)
        .map((u) => ({
          id: u.id,
          kind: 'USER' as const,
          label: u.name,
          sub: getDeptShortLabel(deptLookup.get(u.departmentId)),
          insert: `@${u.name} `,
        }));
      return [...deptItems, ...userItems];
    }
    return linkableEntities
      .filter((ent) => !q || ent.label.toLowerCase().includes(q) || ent.type.toLowerCase().includes(q))
      .slice(0, 6)
      .map((ent) => ({
        id: `${ent.type}-${ent.entityId}`,
        kind: 'REF' as const,
        label: ent.label,
        sub: ent.type,
        ref: ent,
      }));
  }, [deptLookup, linkableEntities, mentionTrigger, state.departments, state.users]);

  const activeMeta = useMemo(() => {
    if (activeThreadId.startsWith('dm:')) {
      const ids = activeThreadId.replace(/^dm:/, '').split(':');
      const peerId = ids.find((id) => id !== currentUser.id) || ids[0];
      const peer = userLookup.get(peerId);
      const isOnline = peer ? onlineUserIds.includes(peer.id) : false;
      return {
        isDm: true,
        isOnline,
        title: peer?.name || 'Direct Message',
        subtitle: peer ? getDeptShortLabel(deptLookup.get(peer.departmentId)) || peer.title : '',
        avatarUrl: peer?.avatarUrl,
      };
    }
    const ch = channels.find((c) => c.id === activeThreadId);
    return {
      isDm: false,
      isOnline: false,
      title: `#${ch?.name || activeThreadId}`,
      subtitle: ch?.description || '',
      avatarUrl: undefined,
    };
  }, [activeThreadId, channels, currentUser.id, deptLookup, onlineUserIds, userLookup]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    const match = /(^|\s)([@#])([^\s@#]{0,24})$/.exec(val);
    if (match) {
      setMentionTrigger({ kind: match[2] as '@' | '#', query: match[3] || '' });
    } else {
      setMentionTrigger(null);
    }
    sendTypingSignal(activeThreadId, val.trim().length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => sendTypingSignal(activeThreadId, false), 2200);
  };

  const applyMentionSuggestion = (item: (typeof mentionSuggestions)[number]) => {
    const cleaned = draft.replace(/(^|\s)([@#])([^\s@#]{0,24})$/, '$1');
    if (item.kind === 'REF' && item.ref) {
      setAttachedRef(item.ref);
      setDraft(cleaned);
    } else if ('insert' in item) {
      setDraft(`${cleaned}${item.insert}`);
    }
    setMentionTrigger(null);
  };

  const stageFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, 4);
    for (const file of files) {
      const sizeKb = Math.max(1, Math.round(file.size / 1024));
      const check = validateAttachmentUpload(file.name, file.type || 'application/octet-stream', sizeKb);
      if (!check.valid) {
        pushToast({ title: check.reason || 'File không hợp lệ', tone: 'error' });
        continue;
      }
      try {
        const base64 = await readFileAsBase64(file);
        const category: DocumentCategory =
          /bl|bill/i.test(file.name)
            ? 'BILL_OF_LADING'
            : /inv|hoa.?don/i.test(file.name)
            ? 'COMMERCIAL_INVOICE'
            : /pack/i.test(file.name)
            ? 'PACKING_LIST'
            : /co|origin/i.test(file.name)
            ? 'CERT_OF_ORIGIN'
            : 'QUOTATION_PDF';
        setStagedAttachments((prev) => [
          ...prev,
          {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileSizeKb: sizeKb,
            category,
            accessLevel: 'DEPARTMENT',
            uploadStatus: 'UPLOADED',
            localDataBase64: base64,
          },
        ]);
      } catch {
        pushToast({ title: lang === 'vi' ? 'Không đọc được tệp.' : 'Could not read file.', tone: 'error' });
      }
    }
  };

  const handleSend = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draft.trim() && stagedAttachments.length === 0) return;
    sendChatMessage(activeThreadId, draft.trim(), {
      replyToId: replyTo?.id,
      linkedRef: attachedRef,
      attachments: stagedAttachments.length > 0 ? stagedAttachments : undefined,
    });
    setDraft('');
    setReplyTo(null);
    setAttachedRef(undefined);
    setStagedAttachments([]);
    setPickerOpen(false);
    setMentionTrigger(null);
    sendTypingSignal(activeThreadId, false);
  };

  const handleSendThreadReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadRootId || !threadDraft.trim()) return;
    sendChatMessage(activeThreadId, threadDraft.trim(), {
      parentMessageId: threadRootId,
    });
    setThreadDraft('');
  };

  const handleSaveAttachmentToVault = (att: ChatAttachment, msg: ChatMessage) => {
    const linkedType: 'SHIPMENT' | 'QUOTATION' | 'CUSTOMER' | 'INTERNAL' =
      msg.linkedRef?.type === 'SHIPMENT'
        ? 'SHIPMENT'
        : msg.linkedRef?.type === 'QUOTATION'
        ? 'QUOTATION'
        : msg.linkedRef?.type === 'CUSTOMER'
        ? 'CUSTOMER'
        : 'INTERNAL';
    uploadDocument(
      {
        name: att.fileName,
        category: att.category,
        linkedType,
        linkedRef: msg.linkedRef?.label.split(' ')[0] || activeThreadId,
        accessLevel: att.accessLevel,
        mimeType: att.mimeType || 'application/octet-stream',
      },
      att.fileSizeKb,
      lang === 'vi' ? `Lưu từ Chat nội bộ (${activeMeta.title})` : `Saved from Team Chat (${activeMeta.title})`
    );
    pushToast({
      title: lang === 'vi' ? `Đã lưu "${att.fileName}" vào Kho chứng từ` : `Saved "${att.fileName}" to Vault`,
      tone: 'success',
    });
  };

  const handleCreateQuickTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTargetMsg || !taskTitle.trim()) return;
    convertMessageToTask({
      message: taskTargetMsg,
      title: taskTitle.trim(),
      description: taskTargetMsg.text,
      assigneeId: taskAssigneeId,
      priority: taskPriority,
      dueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      taskType: 'GENERAL',
      linkedEntity: taskTargetMsg.linkedRef?.label.split(' ')[0],
    });
    setTaskTargetMsg(null);
    setTaskTitle('');
  };

  const handleSummarizeThread = async () => {
    setAiOpen(true);
    setAiLoading(true);
    setAiError(null);
    setAiSummary(null);
    try {
      const res = await authenticatedFetch('/api/connect/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.sessionToken}`,
        },
        body: JSON.stringify({
          threadId: activeThreadId,
          mode: 'SUMMARIZE_THREAD',
          lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(data?.error || (lang === 'vi' ? 'Không thể tóm tắt lúc này.' : 'Unable to summarize now.'));
      } else {
        setAiSummary(data?.result || data?.text || '');
      }
    } catch {
      setAiError(lang === 'vi' ? 'Lỗi kết nối máy chủ.' : 'Server connection error.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreateChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const createdId = createChatChannel(newChannelName, newChannelDesc);
    if (createdId) {
      setActiveThreadId(createdId);
      setNewChannelName('');
      setNewChannelDesc('');
      setNewChannelOpen(false);
      setMobileShowThreads(false);
    }
  };

  const handleOpenLinkedRef = (module: ModuleId) => {
    if (onNavigateModule) onNavigateModule(module);
    else setActiveModule(module);
    if (variant === 'drawer' && onClose) onClose();
  };

  const containerHeightClass = variant === 'full' ? 'h-[600px]' : 'h-full';

  // Render message text highlighting @mentions cleanly
  const renderRichText = (text: string) => {
    const parts = text.split(/(@[\p{L}\p{N}_.-]+(?:\s[\p{L}\p{N}_.-]+)?)/gu);
    return parts.map((part, idx) =>
      part.startsWith('@') ? (
        <span
          key={idx}
          className="px-1 py-0.2 rounded bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold"
        >
          {part}
        </span>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  const firstUnreadIndex = useMemo(() => {
    if (!unreadDividerAt) return -1;
    return threadMessages.findIndex(
      (m) => m.senderId !== currentUser.id && !m.deletedAt && m.timestamp > unreadDividerAt
    );
  }, [currentUser.id, threadMessages, unreadDividerAt]);

  return (
    <div
      className={`relative flex flex-col ${containerHeightClass} min-h-0`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void stageFiles(e.dataTransfer.files);
      }}
    >
      {/* Drag-Drop Upload Overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-40 rounded-xl border-2 border-dashed border-blue-500 bg-blue-50/85 dark:bg-blue-950/75 backdrop-blur-xs flex flex-col items-center justify-center gap-1.5 text-blue-700 dark:text-blue-200">
          <Paperclip className="w-6 h-6" />
          <p className="text-xs font-bold">
            {lang === 'vi' ? 'Thả file B/L, ảnh EIR hoặc báo giá để gửi' : 'Drop PDF, image, or document to attach'}
          </p>
        </div>
      )}

      {/* Header */}
      {(variant === 'docked' || variant === 'drawer') && (
        <div
          className={`${
            variant === 'docked' ? 'h-11 px-3' : 'h-13 px-4'
          } border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-white/60 dark:bg-slate-900/40`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            <h2 className="font-display text-xs font-bold text-slate-900 dark:text-white truncate">
              {lang === 'vi' ? 'Chat nội bộ' : 'Team Chat'}
            </h2>
            <span className="font-mono tabular-nums text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">
              {onlineCount}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleSummarizeThread}
              title={lang === 'vi' ? 'AI tóm tắt cuộc hội thoại' : 'AI summarize thread'}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[10.5px] font-semibold text-violet-600 dark:text-violet-300 hover:bg-violet-500/12 transition cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              {variant !== 'docked' && <span>{lang === 'vi' ? 'Tóm tắt' : 'Summary'}</span>}
            </button>
            <button
              type="button"
              onClick={() => handleOpenLinkedRef('connect')}
              title={lang === 'vi' ? 'Mở Sunrise Connect đầy đủ' : 'Open full Sunrise Connect'}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg text-[10.5px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer whitespace-nowrap"
            >
              <span>Connect</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
            {variant === 'docked' && (
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-label="Search messages"
                className={`p-1 rounded-lg transition cursor-pointer ${
                  searchOpen
                    ? 'bg-blue-600/12 text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            )}
            {variant === 'drawer' && (
              <button
                type="button"
                onClick={() => setMobileShowThreads((v) => !v)}
                className="px-2.5 min-h-[34px] rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {mobileShowThreads
                  ? lang === 'vi' ? 'Ẩn kênh' : 'Hide'
                  : lang === 'vi' ? 'Kênh' : 'Threads'}
              </button>
            )}
            {variant === 'drawer' && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close workspace chat"
                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Docked Thread Selector + Filter Pills */}
      {variant === 'docked' && (
        <div className="px-2.5 py-2 border-b border-slate-200/70 dark:border-slate-800/80 space-y-1.5 shrink-0 bg-slate-50/50 dark:bg-slate-950/30">
          <div className="flex items-center gap-1.5">
            <select
              value={activeThreadId}
              onChange={(e) => setActiveThreadId(e.target.value)}
              aria-label="Select conversation"
              className="flex-1 min-w-0 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <optgroup label={lang === 'vi' ? 'Kênh phòng ban' : 'Channels'}>
                {channels.map((ch) => {
                  const unread = getUnreadCount(ch.id);
                  return (
                    <option key={ch.id} value={ch.id}>
                      {ch.visibility === 'PRIVATE' ? '🔒 ' : '#'}
                      {ch.name}
                      {unread > 0 ? ` (${unread})` : ''}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label={lang === 'vi' ? 'Nhắn riêng (DM)' : 'Direct Messages'}>
                {colleagues.map((u) => {
                  const dmId = getDmThreadId(currentUser.id, u.id);
                  const unread = getUnreadCount(dmId);
                  return (
                    <option key={u.id} value={dmId}>
                      {onlineUserIds.includes(u.id) ? '● ' : '○ '}
                      {u.name}
                      {unread > 0 ? ` (${unread})` : ''}
                    </option>
                  );
                })}
              </optgroup>
            </select>
            <button
              type="button"
              onClick={() => setNewChannelOpen((v) => !v)}
              aria-label={lang === 'vi' ? 'Tạo kênh mới' : 'New channel'}
              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-white dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'ALL' as const, label: lang === 'vi' ? 'Tất cả' : 'All' },
                { id: 'PINNED' as const, label: `${lang === 'vi' ? 'Ghim' : 'Pin'}${pinnedCount ? ` ${pinnedCount}` : ''}` },
                { id: 'FILES' as const, label: `${lang === 'vi' ? 'File' : 'Files'}${filesCount ? ` ${filesCount}` : ''}` },
                { id: 'LINKED' as const, label: `Job${linkedCount ? ` ${linkedCount}` : ''}` },
              ]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setQuickFilter(f.id)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap transition cursor-pointer ${
                  quickFilter === f.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white/75 dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {newChannelOpen && (
            <form onSubmit={handleCreateChannel} className="flex gap-1 pt-0.5">
              <input
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder={lang === 'vi' ? 'tên-kênh...' : 'channel...'}
                className="flex-1 min-w-0 px-2 py-1 rounded-lg text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <PrimaryButton type="submit" size="sm">
                {lang === 'vi' ? 'Tạo' : 'Add'}
              </PrimaryButton>
            </form>
          )}

          {searchOpen && (
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'vi' ? 'Tìm tin nhắn, file, mã job...' : 'Search messages, files, jobs...'}
              className="w-full px-2.5 py-1 rounded-lg text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {variant !== 'docked' && (
          <aside
            className={`${
              variant === 'drawer'
                ? mobileShowThreads
                  ? 'w-full sm:w-56 border-r border-slate-200/80 dark:border-slate-800 flex flex-col shrink-0'
                  : 'hidden'
                : 'w-64 border-r border-slate-200/80 dark:border-slate-800 hidden md:flex flex-col shrink-0'
            } bg-slate-50/60 dark:bg-slate-950/35 overflow-y-auto p-3 space-y-4`}
          >
            <div>
              <div className="px-2 pb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {lang === 'vi' ? 'Kênh phòng ban' : 'Channels'}
                </span>
                <button
                  type="button"
                  onClick={() => setNewChannelOpen((v) => !v)}
                  className="p-1 rounded text-slate-500 hover:text-blue-600 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {newChannelOpen && (
                <form onSubmit={handleCreateChannel} className="mb-2 space-y-1.5">
                  <input
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    placeholder={lang === 'vi' ? 'tên-kênh...' : 'channel-name'}
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                  <div className="flex justify-end gap-1.5">
                    <SecondaryButton type="button" size="sm" onClick={() => setNewChannelOpen(false)}>
                      {lang === 'vi' ? 'Hủy' : 'Cancel'}
                    </SecondaryButton>
                    <PrimaryButton type="submit" size="sm">
                      {lang === 'vi' ? 'Tạo' : 'Add'}
                    </PrimaryButton>
                  </div>
                </form>
              )}
              <div className="space-y-0.5">
                {channels.map((ch) => {
                  const unread = getUnreadCount(ch.id);
                  const active = activeThreadId === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setActiveThreadId(ch.id);
                        setMobileShowThreads(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate font-mono">
                        {ch.visibility === 'PRIVATE' ? (
                          <Lock className="w-3 h-3 shrink-0 opacity-80" />
                        ) : (
                          <Hash className="w-3 h-3 opacity-60 shrink-0" />
                        )}
                        <span className="truncate">{ch.name}</span>
                      </span>
                      {unread > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-[#2563EB] text-white font-mono tabular-nums text-[10px] font-bold">
                          {unread}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="px-2 pb-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                {lang === 'vi' ? 'Nhắn riêng' : 'Direct Messages'}
              </p>
              <div className="space-y-0.5">
                {colleagues.map((u) => {
                  const dmId = getDmThreadId(currentUser.id, u.id);
                  const unread = getUnreadCount(dmId);
                  const active = activeThreadId === dmId;
                  const online = onlineUserIds.includes(u.id);
                  const deptLabel = getDeptShortLabel(deptLookup.get(u.departmentId));
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setActiveThreadId(dmId);
                        setMobileShowThreads(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="relative shrink-0">
                          <UserAvatar name={u.name} avatarUrl={u.avatarUrl} size="sm" />
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                              online ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="min-w-0 text-left">
                          <p className="truncate leading-tight">{u.name}</p>
                          {deptLabel && (
                            <p className={`text-[10px] truncate ${active ? 'opacity-75' : 'text-slate-400'}`}>
                              {deptLabel}
                            </p>
                          )}
                        </div>
                      </div>
                      {unread > 0 && (
                        <span className="px-1.5 rounded-full bg-[#2563EB] text-white font-mono tabular-nums text-[10px] font-bold">
                          {unread}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        )}

        {/* Active Thread or Main Conversation */}
        <div
          className={`${
            variant === 'drawer' && mobileShowThreads ? 'hidden sm:flex' : 'flex'
          } flex-1 min-w-0 flex-col bg-white/40 dark:bg-transparent`}
        >
          {/* Non-docked conversation header */}
          {variant !== 'docked' && (
            <div className="px-3 sm:px-4 py-2 border-b border-slate-200/80 dark:border-slate-800 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {activeThreadRoot && (
                    <button
                      type="button"
                      onClick={() => setThreadRootId(null)}
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {activeThreadRoot
                        ? lang === 'vi' ? 'Trả lời trong chủ đề' : 'Thread Replies'
                        : activeMeta.title}
                    </p>
                    {!activeThreadRoot && activeMeta.subtitle && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {activeMeta.subtitle}
                      </p>
                    )}
                  </div>
                </div>
                {!activeThreadRoot && (
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={lang === 'vi' ? 'Tìm tin, file, job...' : 'Search...'}
                    className="w-28 sm:w-40 px-2.5 py-1 rounded-lg text-xs bg-slate-100/80 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 focus:outline-none"
                  />
                )}
              </div>

              {!activeThreadRoot && (
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'ALL' as const, label: lang === 'vi' ? 'Tất cả' : 'All' },
                      { id: 'PINNED' as const, label: `${lang === 'vi' ? 'Đã ghim' : 'Pinned'}${pinnedCount ? ` (${pinnedCount})` : ''}` },
                      { id: 'FILES' as const, label: `${lang === 'vi' ? 'Có file' : 'Files'}${filesCount ? ` (${filesCount})` : ''}` },
                      { id: 'LINKED' as const, label: `${lang === 'vi' ? 'Gắn Job / BG' : 'Linked'}${linkedCount ? ` (${linkedCount})` : ''}` },
                    ]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setQuickFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                        quickFilter === f.id
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'bg-slate-100/90 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Docked thread reply bar */}
          {variant === 'docked' && activeThreadRoot && (
            <div className="px-2.5 py-1.5 border-b border-slate-200/70 dark:border-slate-800 bg-blue-50/50 dark:bg-blue-950/30 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setThreadRootId(null)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" />
                {lang === 'vi' ? 'Quay lại kênh' : 'Back to channel'}
              </button>
              <span className="text-[10px] font-mono text-slate-500 truncate">
                {lang === 'vi' ? 'Chủ đề của' : 'Thread by'} {activeThreadRoot.senderName}
              </span>
            </div>
          )}

          {/* AI Summary Banner */}
          {aiOpen && (
            <div className="mx-2.5 mt-2 p-2.5 rounded-xl border border-violet-300/70 dark:border-violet-800/70 bg-violet-50/80 dark:bg-violet-950/40 text-[11px] shrink-0 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-violet-800 dark:text-violet-200 flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3" />
                  {lang === 'vi' ? 'Tóm tắt nhanh kênh' : 'AI Thread Summary'}
                </span>
                <button
                  type="button"
                  onClick={() => setAiOpen(false)}
                  className="text-violet-500 hover:text-violet-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {aiLoading && (
                <p className="text-violet-700 dark:text-violet-300 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {lang === 'vi' ? 'Đang phân tích tin nhắn...' : 'Analyzing thread...'}
                </p>
              )}
              {aiError && <p className="text-rose-600 dark:text-rose-400">{aiError}</p>}
              {aiSummary && (
                <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                  {aiSummary}
                </p>
              )}
            </div>
          )}

          {/* Quick Task Inline Form */}
          {taskTargetMsg && (
            <form
              onSubmit={handleCreateQuickTask}
              className="mx-2.5 mt-2 p-2.5 rounded-xl border border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40 space-y-2 text-[11px] shrink-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                  <ListTodo className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Tạo công việc từ tin nhắn' : 'Create Task from Message'}
                </span>
                <button
                  type="button"
                  onClick={() => setTaskTargetMsg(null)}
                  className="text-emerald-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                required
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder={lang === 'vi' ? 'Tiêu đề công việc...' : 'Task title...'}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-xs"
              />
              <div className="flex items-center gap-1.5">
                <select
                  value={taskAssigneeId}
                  onChange={(e) => setTaskAssigneeId(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px]"
                >
                  {state.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as TeamTask['priority'])}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px]"
                >
                  <option value="URGENT">URGENT</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                </select>
                <PrimaryButton type="submit" size="sm">
                  {lang === 'vi' ? 'Tạo' : 'Add'}
                </PrimaryButton>
              </div>
            </form>
          )}

          {/* THREAD REPLY VIEW vs MAIN STREAM */}
          {activeThreadRoot ? (
            <>
              <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
                <div className="p-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">{activeThreadRoot.senderName}</span>
                    <span className="font-mono tabular-nums text-[10px] text-slate-400">
                      {activeThreadRoot.timestamp.slice(11, 16)}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{activeThreadRoot.text}</p>
                </div>

                <div className="space-y-2.5 pl-2.5 border-l-2 border-blue-500/40">
                  {(repliesByParent.get(activeThreadRoot.id) || []).map((rep) => {
                    const author = userLookup.get(rep.senderId);
                    return (
                      <div key={rep.id} className="flex items-start gap-2 text-xs">
                        <UserAvatar name={rep.senderName} avatarUrl={author?.avatarUrl} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">{rep.senderName}</span>
                            <span className="font-mono tabular-nums text-[10px] text-slate-400">
                              {rep.timestamp.slice(11, 16)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                            {renderRichText(rep.text)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {(repliesByParent.get(activeThreadRoot.id) || []).length === 0 && (
                    <p className="text-[11px] text-slate-400 py-2">
                      {lang === 'vi' ? 'Chưa có phản hồi nào trong chủ đề này.' : 'No thread replies yet.'}
                    </p>
                  )}
                </div>
              </div>

              <form
                onSubmit={handleSendThreadReply}
                className="p-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-1.5 shrink-0"
              >
                <input
                  value={threadDraft}
                  onChange={(e) => setThreadDraft(e.target.value)}
                  placeholder={lang === 'vi' ? 'Trả lời trong chủ đề...' : 'Reply in thread...'}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <PrimaryButton type="submit" size="sm">
                  <Send className="w-3.5 h-3.5" />
                </PrimaryButton>
              </form>
            </>
          ) : (
            <>
              {/* Modern Grouped Message Stream */}
              <div
                className={`flex-1 overflow-y-auto ${
                  variant === 'docked' ? 'px-2.5 py-2' : 'px-4 py-3'
                } space-y-1`}
              >
                {threadMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4 gap-1.5">
                    <MessageSquare className="w-6 h-6 text-slate-300 dark:text-slate-600" />
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {lang === 'vi' ? 'Chưa có tin nhắn phù hợp.' : 'No matching messages.'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {lang === 'vi' ? 'Gõ @ để nhắc đồng nghiệp hoặc # để gắn nhanh Job / Báo giá.' : 'Type @ to mention or # to link a Job/Quote.'}
                    </p>
                  </div>
                ) : (
                  threadMessages.map((m, idx) => {
                    const prev = idx > 0 ? threadMessages[idx - 1] : null;
                    const showDateDivider = !prev || prev.timestamp.slice(0, 10) !== m.timestamp.slice(0, 10);
                    const showUnreadDivider = idx === firstUnreadIndex;
                    const grouped =
                      !showDateDivider &&
                      !showUnreadDivider &&
                      prev &&
                      prev.senderId === m.senderId &&
                      isWithinGroupingWindow(prev.timestamp, m.timestamp);

                    const author = userLookup.get(m.senderId);
                    const deptName = author ? deptLookup.get(author.departmentId) : undefined;
                    const deptShort = getDeptShortLabel(deptName);
                    const isOnline = onlineUserIds.includes(m.senderId);
                    const isOwn = m.senderId === currentUser.id;
                    const canDelete =
                      isOwn ||
                      currentUser.role === 'super_admin' ||
                      currentUser.role === 'executive_director';
                    const threadReplies = repliesByParent.get(m.id) || [];

                    return (
                      <React.Fragment key={m.id}>
                        {showDateDivider && (
                          <div className="flex items-center gap-2 py-2">
                            <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-800" />
                            <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 px-1.5">
                              {formatDateDivider(m.timestamp, lang)}
                            </span>
                            <span className="h-px flex-1 bg-slate-200/80 dark:bg-slate-800" />
                          </div>
                        )}

                        {showUnreadDivider && (
                          <div className="flex items-center gap-2 py-1">
                            <span className="h-px flex-1 bg-[#2563EB]/45 dark:bg-[#60A5FA]/45" />
                            <span className="text-[10px] font-bold text-[#2563EB] dark:text-[#60A5FA] whitespace-nowrap">
                              {lang === 'vi' ? 'Tin nhắn chưa đọc' : 'New messages'}
                            </span>
                            <span className="h-px flex-1 bg-[#2563EB]/45 dark:bg-[#60A5FA]/45" />
                          </div>
                        )}

                        <div
                          className={`group relative rounded-xl px-2 ${
                            grouped ? 'py-0.5' : 'pt-2 pb-1 mt-1'
                          } hover:bg-slate-100/70 dark:hover:bg-slate-800/45 transition-colors`}
                        >
                          {/* Floating Hover Action Toolbar */}
                          {!m.deletedAt && (
                            <div className="hidden group-hover:flex focus-within:flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 shadow-sm absolute right-2 -top-2.5 z-10">
                              {QUICK_REACTIONS.map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => toggleChatReaction(m.id, em)}
                                  className="px-1 text-[11px] hover:scale-125 transition-transform cursor-pointer"
                                  title={em}
                                >
                                  {em}
                                </button>
                              ))}
                              <span className="w-px h-3.5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
                              <button
                                type="button"
                                onClick={() => setThreadRootId(m.id)}
                                title={lang === 'vi' ? 'Trả lời trong chủ đề' : 'Reply in thread'}
                                className="p-1 text-slate-500 hover:text-blue-600 cursor-pointer"
                              >
                                <Reply className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTaskTargetMsg(m);
                                  setTaskTitle(m.text.slice(0, 60));
                                }}
                                title={lang === 'vi' ? 'Tạo việc cần làm' : 'Convert to Task'}
                                className="p-1 text-slate-500 hover:text-emerald-600 cursor-pointer"
                              >
                                <ListTodo className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => togglePinChatMessage(m.id)}
                                title={lang === 'vi' ? 'Ghim' : 'Pin'}
                                className={`p-1 cursor-pointer ${
                                  m.pinned ? 'text-amber-600' : 'text-slate-500 hover:text-amber-600'
                                }`}
                              >
                                <Pin className="w-3 h-3" />
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => deleteChatMessage(m.id)}
                                  title={lang === 'vi' ? 'Xóa' : 'Delete'}
                                  className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex items-start gap-2">
                            {grouped ? (
                              <span className="w-7 shrink-0 text-[9.5px] font-mono tabular-nums text-transparent group-hover:text-slate-400 text-right pt-0.5 select-none">
                                {m.timestamp.slice(11, 16)}
                              </span>
                            ) : (
                              <div className="relative shrink-0 mt-0.5">
                                <UserAvatar name={m.senderName} avatarUrl={author?.avatarUrl} size="sm" />
                                {isOnline && (
                                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-900" />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              {!grouped && (
                                <div className="flex items-center flex-wrap gap-1.5 text-[11px] mb-0.5">
                                  <span className="font-bold text-slate-900 dark:text-white truncate">
                                    {m.senderName}
                                  </span>
                                  {deptShort && (
                                    <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-semibold ${getDeptBadgeClass(deptName)}`}>
                                      {deptShort}
                                    </span>
                                  )}
                                  {m.pinned && <Pin className="w-2.5 h-2.5 text-amber-600 shrink-0" />}
                                  <span className="font-mono tabular-nums text-[10px] text-slate-400 ml-auto">
                                    {m.timestamp.slice(11, 16)}
                                  </span>
                                </div>
                              )}

                              {m.replyPreview && (
                                <p className="mb-1 pl-2 border-l-2 border-slate-300 dark:border-slate-600 text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                  {m.replyPreview}
                                </p>
                              )}

                              {m.text && (
                                <p
                                  className={`${
                                    variant === 'docked' ? 'text-[11.5px]' : 'text-xs'
                                  } leading-relaxed whitespace-pre-wrap break-words ${
                                    m.deletedAt
                                      ? 'italic text-slate-400'
                                      : 'text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  {m.deletedAt ? m.text : renderRichText(m.text)}
                                </p>
                              )}

                              {/* Attachments with image preview + 1-click Vault save */}
                              {m.attachments && m.attachments.length > 0 && !m.deletedAt && (
                                <div className="mt-1.5 space-y-1.5">
                                  {m.attachments.map((att) => {
                                    const isImg = att.mimeType.startsWith('image/');
                                    return (
                                      <div
                                        key={att.id}
                                        className="rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/70 p-2 flex items-center gap-2 text-[11px]"
                                      >
                                        {isImg && att.localDataBase64 ? (
                                          <img
                                            src={`data:${att.mimeType};base64,${att.localDataBase64}`}
                                            alt={att.fileName}
                                            className="w-10 h-10 rounded object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                          />
                                        ) : isImg ? (
                                          <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                                        ) : (
                                          <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                            {att.fileName}
                                          </p>
                                          <p className="text-[10px] font-mono tabular-nums text-slate-400">
                                            {att.fileSizeKb} KB
                                          </p>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => handleSaveAttachmentToVault(att, m)}
                                            title={lang === 'vi' ? 'Lưu vào Kho chứng từ' : 'Save to Document Vault'}
                                            className="p-1 rounded hover:bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                                          >
                                            <FolderPlus className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => void downloadPrivateAttachment(att)}
                                            title={lang === 'vi' ? 'Tải xuống' : 'Download'}
                                            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                                          >
                                            <Download className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {m.linkedRef && !m.deletedAt && (
                                <div className="mt-1.5">
                                  <BusinessEntityCard
                                    linkedRef={m.linkedRef}
                                    compact
                                    onNavigateModule={handleOpenLinkedRef}
                                  />
                                </div>
                              )}

                              {/* Reactions + Thread replies pill */}
                              {((m.reactions && Object.keys(m.reactions).length > 0) || threadReplies.length > 0) &&
                                !m.deletedAt && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                                    {m.reactions &&
                                      Object.entries(m.reactions).map(([emoji, userIds]) => (
                                        <button
                                          key={emoji}
                                          type="button"
                                          onClick={() => toggleChatReaction(m.id, emoji)}
                                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border cursor-pointer transition ${
                                            userIds.includes(currentUser.id)
                                              ? 'bg-blue-500/12 border-blue-500/35 text-blue-700 dark:text-blue-300 font-semibold'
                                              : 'bg-slate-100/80 dark:bg-slate-800/70 border-transparent text-slate-600 dark:text-slate-300'
                                          }`}
                                        >
                                          <span>{emoji}</span>
                                          <span className="font-mono tabular-nums">{userIds.length}</span>
                                        </button>
                                      ))}
                                    {threadReplies.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setThreadRootId(m.id)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
                                      >
                                        <Reply className="w-2.5 h-2.5" />
                                        {threadReplies.length}{' '}
                                        {lang === 'vi' ? 'phản hồi' : 'replies'}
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

              {/* Live Typing Indicator */}
              {activeTypers.length > 0 && (
                <div className="px-3 pb-1 text-[10.5px] text-slate-500 dark:text-slate-400 italic flex items-center gap-1.5 shrink-0">
                  <span className="inline-flex gap-0.5">
                    <span className="w-1 h-1 rounded-full bg-blue-500 animate-bounce" />
                    <span className="w-1 h-1 rounded-full bg-blue-500 animate-bounce [animation-delay:0.12s]" />
                    <span className="w-1 h-1 rounded-full bg-blue-500 animate-bounce [animation-delay:0.24s]" />
                  </span>
                  <span className="truncate">
                    {activeTypers.join(', ')} {lang === 'vi' ? 'đang nhập...' : 'typing...'}
                  </span>
                </div>
              )}

              {/* Modern Sticky Composer */}
              <form
                onSubmit={handleSend}
                className="relative px-2.5 py-2 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5 shrink-0 bg-white/75 dark:bg-slate-900/55"
              >
                {/* Autocomplete popup for @mention and #ref */}
                {mentionTrigger && mentionSuggestions.length > 0 && (
                  <div className="absolute bottom-full inset-x-2.5 mb-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden z-30 max-h-48 overflow-y-auto">
                    {mentionSuggestions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => applyMentionSuggestion(item)}
                        className="w-full px-3 py-1.5 text-left text-[11px] hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {item.kind === 'REF' ? '# ' : '@ '}
                          {item.label}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">{item.sub}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Staged reply / linked ref / attachments */}
                {(replyTo || attachedRef || stagedAttachments.length > 0) && (
                  <div className="space-y-1">
                    {(replyTo || attachedRef) && (
                      <div className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="truncate text-slate-700 dark:text-slate-200 font-medium">
                          {replyTo ? `${replyTo.senderName}: ${replyTo.text}` : `${attachedRef?.type} · ${attachedRef?.label}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo(null);
                            setAttachedRef(undefined);
                          }}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    {stagedAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {stagedAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800 text-[10px] text-blue-700 dark:text-blue-200"
                          >
                            <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate max-w-[110px]">{att.fileName}</span>
                            <button
                              type="button"
                              onClick={() => setStagedAttachments((p) => p.filter((x) => x.id !== att.id))}
                              className="cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {pickerOpen && (
                  <div className="max-h-36 overflow-y-auto rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1 space-y-0.5 shadow-sm">
                    {linkableEntities.map((ent) => (
                      <button
                        key={`${ent.type}-${ent.entityId}`}
                        type="button"
                        onClick={() => {
                          setAttachedRef(ent);
                          setPickerOpen(false);
                        }}
                        className="w-full text-left px-2 py-1 rounded text-[11px] hover:bg-blue-50 dark:hover:bg-blue-950/35 truncate cursor-pointer"
                      >
                        <span className="font-mono text-[9.5px] text-slate-400 mr-1.5">{ent.type}</span>
                        {ent.label}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void stageFiles(e.target.files);
                    e.target.value = '';
                  }}
                />

                <div className="flex items-center gap-1 rounded-xl bg-slate-100/85 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 p-1 focus-within:ring-1 focus-within:ring-blue-500">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach file"
                    title={lang === 'vi' ? 'Đính kèm file / ảnh (hoặc kéo thả)' : 'Attach file or image'}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerOpen((v) => !v)}
                    aria-label="Attach entity"
                    title={lang === 'vi' ? 'Gắn báo giá / lô hàng (hoặc gõ #)' : 'Link quote/job (or type #)'}
                    className={`p-1.5 rounded-lg cursor-pointer shrink-0 ${
                      pickerOpen || attachedRef
                        ? 'text-blue-600 dark:text-blue-400 bg-blue-500/12'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <input
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    placeholder={
                      lang === 'vi'
                        ? 'Nhắn tin... (@ tên, # job)'
                        : 'Message... (@ user, # job)'
                    }
                    className="flex-1 min-w-0 bg-transparent px-1.5 py-1 text-xs focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={!draft.trim() && stagedAttachments.length === 0}
                    className="p-1.5 rounded-lg bg-[#111315] dark:bg-white text-white dark:text-[#111315] disabled:opacity-35 hover:opacity-90 transition cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
