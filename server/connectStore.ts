import crypto from 'node:crypto';
import type { Response } from 'express';
import { createInitialSeedState } from '../src/domain/seedData.ts';
import {
  COMPANY_TENANT_ID,
  canUserAccessAttachment,
  canUserAccessThread,
  canUserManageThread,
  extractMentionsFromText,
  sanitizeChatText,
  validateAttachmentUpload,
} from '../src/domain/connectEngine.ts';
import { hasPermission } from '../src/domain/rbac.ts';
import type {
  AuditLog,
  ChatAttachment,
  ChatMessage,
  ChatThreadMeta,
  UserAccount,
} from '../src/domain/types.ts';

export interface SseSubscriber {
  id: string;
  user: UserAccount;
  res: Response;
}

interface StoredPrivateFile {
  attachment: ChatAttachment;
  channelId: string;
  uploaderId: string;
  contentBase64: string;
  createdAt: string;
}

export class SunriseConnectStore {
  private users: UserAccount[];
  private threads: ChatThreadMeta[];
  private messages: ChatMessage[];
  private auditLogs: AuditLog[] = [];
  private privateFiles = new Map<string, StoredPrivateFile>();
  private subscribers = new Map<string, SseSubscriber>();
  private typingMap = new Map<string, Map<string, number>>(); // threadId -> (userId -> expiresAt)
  private rateLimitMap = new Map<string, number[]>(); // userId -> timestamps ms
  private onlineUserIds = new Set<string>();
  private qaFilesEnabled: boolean;

  constructor(options: { qaSeed?: boolean } = {}) {
    // Cloud chat remains backed by the existing Firestore workspace sync. This
    // optional SSE store is ephemeral; never load demo records in production.
    const qaSeed = process.env.NODE_ENV !== 'production'
      && (options.qaSeed === true || (process.env.ENABLE_QA_LOGIN === 'true' && Boolean(process.env.QA_DEMO_PASSWORD)));
    const seed = qaSeed ? createInitialSeedState() : null;
    this.qaFilesEnabled = qaSeed;
    this.users = seed?.users || [];
    this.threads = seed?.chatThreads || [];
    this.messages = seed?.chatMessages || [];
    this.auditLogs = seed?.auditLogs || [];
  }

  upsertUser(user: UserAccount): void {
    const index = this.users.findIndex((entry) => entry.id === user.id);
    if (index < 0) this.users.push(user);
    else this.users[index] = user;
  }

  getUsers(): UserAccount[] {
    return this.users;
  }

  findUserByEmail(email: string): UserAccount | undefined {
    const norm = email.trim().toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === norm);
  }

  getOnlineUserIds(): string[] {
    const active = new Set(this.onlineUserIds);
    for (const sub of this.subscribers.values()) {
      active.add(sub.user.id);
    }
    return Array.from(active);
  }

  addSubscriber(sub: SseSubscriber): void {
    this.subscribers.set(sub.id, sub);
    this.onlineUserIds.add(sub.user.id);
    this.broadcastPresence();
  }

  removeSubscriber(subId: string): void {
    const sub = this.subscribers.get(subId);
    this.subscribers.delete(subId);
    if (sub) {
      const stillOnline = Array.from(this.subscribers.values()).some((s) => s.user.id === sub.user.id);
      if (!stillOnline) {
        this.onlineUserIds.delete(sub.user.id);
      }
      this.broadcastPresence();
    }
  }

  private broadcastToAuthorizedThread(thread: ChatThreadMeta, eventName: string, payload: unknown): void {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const sub of this.subscribers.values()) {
      if (canUserAccessThread(sub.user, thread)) {
        try {
          sub.res.write(data);
        } catch {
          // Ignore broken pipe; cleanup happens on req close
        }
      }
    }
  }

  private broadcastPresence(): void {
    const payload = { onlineUserIds: this.getOnlineUserIds(), timestamp: new Date().toISOString() };
    const data = `event: presence:update\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const sub of this.subscribers.values()) {
      try {
        sub.res.write(data);
      } catch {
        // Ignore broken pipe
      }
    }
  }

  private appendSecurityAudit(
    user: UserAccount,
    action: string,
    summary: string,
    entityId?: string,
    severity: AuditLog['severity'] = 'INFO'
  ): void {
    this.auditLogs.unshift({
      id: `aud-conn-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      userId: user.id,
      userName: user.name,
      role: user.role,
      module: 'connect',
      action,
      entityId,
      summary,
      severity,
      ipAddress: 'not-recorded',
    });
    if (this.auditLogs.length > 250) {
      this.auditLogs = this.auditLogs.slice(0, 250);
    }
  }

  getAuditLogs(user: UserAccount): AuditLog[] {
    if (!hasPermission(user.role, 'audit:view')) return [];
    return this.auditLogs;
  }

  getStateForUser(user: UserAccount): {
    threads: ChatThreadMeta[];
    messages: ChatMessage[];
    onlineUserIds: string[];
  } {
    const accessibleThreads = this.threads.filter((t) => canUserAccessThread(user, t));
    const accessibleThreadIds = new Set(accessibleThreads.map((t) => t.id));
    const accessibleMessages = this.messages.filter((m) => accessibleThreadIds.has(m.channel));
    return {
      threads: accessibleThreads,
      messages: accessibleMessages,
      onlineUserIds: this.getOnlineUserIds(),
    };
  }

  checkRateLimit(userId: string): { allowed: boolean; retryAfterMs?: number } {
    const now = Date.now();
    const windowMs = 10_000;
    const maxRequests = 25;
    const recent = (this.rateLimitMap.get(userId) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      const oldest = recent[0];
      return { allowed: false, retryAfterMs: Math.max(500, windowMs - (now - oldest)) };
    }
    recent.push(now);
    this.rateLimitMap.set(userId, recent);
    return { allowed: true };
  }

  getThread(threadId: string): ChatThreadMeta | undefined {
    let thread = this.threads.find((t) => t.id === threadId);
    // Lazily materialize valid 1-on-1 DM threads between two known users in the same company
    if (!thread && threadId.startsWith('dm:')) {
      const ids = threadId.replace(/^dm:/, '').split(':');
      if (ids.length === 2 && ids.every((id) => this.users.some((u) => u.id === id))) {
        const sortedIds = [...ids].sort();
        const canonical = `dm:${sortedIds.join(':')}`;
        thread = this.threads.find((t) => t.id === canonical);
        if (!thread) {
          thread = {
            id: canonical,
            type: 'DM',
            channelKind: 'DM',
            name: sortedIds.join(' & '),
            companyId: COMPANY_TENANT_ID,
            visibility: 'PRIVATE',
            participantIds: sortedIds,
            createdAt: new Date().toISOString().slice(0, 10),
          };
          this.threads.push(thread);
        }
      }
    }
    return thread;
  }

  createChannel(
    user: UserAccount,
    input: {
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
  ): { ok: true; thread: ChatThreadMeta } | { ok: false; status: number; error: string } {
    const cleanName = sanitizeChatText(input.name)
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);

    if (!cleanName) {
      return { ok: false, status: 400, error: 'Channel name is invalid.' };
    }

    const baseId = input.linkedCode
      ? `${(input.channelKind || 'GROUP').toLowerCase()}-${input.linkedCode.toLowerCase().replace(/[^a-z0-9-]/g, '')}`
      : cleanName;
    const existing = this.threads.find((t) => t.id === baseId);
    if (existing) {
      if (!canUserAccessThread(user, existing)) {
        return { ok: false, status: 403, error: 'Access denied to existing private channel.' };
      }
      return { ok: true, thread: existing };
    }

    const participants = Array.from(new Set([user.id, ...(input.participantIds || [])]));
    const thread: ChatThreadMeta = {
      id: baseId,
      type: 'CHANNEL',
      channelKind: input.channelKind || 'GROUP',
      name: cleanName,
      description: sanitizeChatText(input.description || '') || 'Sunrise Connect channel',
      companyId: COMPANY_TENANT_ID,
      departmentId: input.departmentId,
      visibility: input.visibility || 'PUBLIC',
      participantIds: participants,
      adminIds: [user.id],
      linkedEntityType: input.linkedEntityType,
      linkedEntityId: input.linkedEntityId,
      linkedCode: input.linkedCode ? sanitizeChatText(input.linkedCode) : undefined,
      createdBy: user.id,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    if (!canUserAccessThread(user, thread)) {
      return { ok: false, status: 403, error: 'Role lacks permission to create a channel for this entity.' };
    }

    this.threads.push(thread);
    this.appendSecurityAudit(user, 'CONNECT_CHANNEL_CREATED', `Tạo kênh ${thread.name} (${thread.visibility})`, thread.id);
    this.broadcastToAuthorizedThread(thread, 'channel:created', { thread });
    return { ok: true, thread };
  }

  updateThreadMembership(
    actor: UserAccount,
    threadId: string,
    payload: { participantIds?: string[]; adminIds?: string[]; visibility?: 'PUBLIC' | 'PRIVATE' }
  ): { ok: true; thread: ChatThreadMeta } | { ok: false; status: number; error: string } {
    const thread = this.getThread(threadId);
    if (!thread) return { ok: false, status: 404, error: 'Thread not found.' };
    if (!canUserManageThread(actor, thread)) {
      this.appendSecurityAudit(actor, 'CONNECT_UNAUTHORIZED_MEMBER_CHANGE', `Từ chối sửa thành viên kênh ${thread.id}`, thread.id, 'WARNING');
      return { ok: false, status: 403, error: 'Only channel admins or executive roles can manage members.' };
    }
    if (payload.participantIds) {
      const validIds = payload.participantIds.filter((id) => this.users.some((u) => u.id === id));
      thread.participantIds = Array.from(new Set(validIds));
    }
    if (payload.adminIds) {
      thread.adminIds = payload.adminIds.filter((id) => this.users.some((u) => u.id === id));
    }
    if (payload.visibility) {
      thread.visibility = payload.visibility;
    }
    this.appendSecurityAudit(actor, 'CONNECT_MEMBERSHIP_UPDATED', `Cập nhật thành viên/quyền kênh #${thread.name}`, thread.id);
    this.broadcastToAuthorizedThread(thread, 'channel:updated', { thread });
    return { ok: true, thread };
  }

  sendMessage(
    user: UserAccount,
    input: {
      channel: string;
      text: string;
      clientMessageId?: string;
      parentMessageId?: string;
      replyToId?: string;
      important?: boolean;
      linkedRef?: ChatMessage['linkedRef'];
      attachments?: Array<{
        id?: string;
        fileName: string;
        mimeType: string;
        fileSizeKb: number;
        category: ChatAttachment['category'];
        accessLevel: ChatAttachment['accessLevel'];
        previewSnippet?: string;
        localDataBase64?: string;
      }>;
    }
  ): { ok: true; message: ChatMessage; duplicate: boolean } | { ok: false; status: number; error: string; retryAfterMs?: number } {
    const rate = this.checkRateLimit(user.id);
    if (!rate.allowed) {
      this.appendSecurityAudit(user, 'CONNECT_RATE_LIMITED', `Vượt giới hạn tốc độ gửi tin nhắn (${user.email})`, input.channel, 'WARNING');
      return { ok: false, status: 429, error: 'Rate limit exceeded. Please wait briefly.', retryAfterMs: rate.retryAfterMs };
    }

    const thread = this.getThread(input.channel);
    if (!thread) {
      return { ok: false, status: 404, error: 'Conversation thread not found.' };
    }
    if (!canUserAccessThread(user, thread)) {
      this.appendSecurityAudit(user, 'CONNECT_FORBIDDEN_POST', `Chặn gửi tin trái phép vào ${thread.id}`, thread.id, 'CRITICAL');
      return { ok: false, status: 403, error: 'Access denied to this conversation.' };
    }

    // Deduplicate retries via clientMessageId
    if (input.clientMessageId) {
      const existing = this.messages.find(
        (m) => m.channel === thread.id && m.clientMessageId === input.clientMessageId && m.senderId === user.id
      );
      if (existing) {
        return { ok: true, message: existing, duplicate: true };
      }
    }

    const cleanText = sanitizeChatText(input.text || '');
    const rawAttachments = input.attachments || [];
    if (rawAttachments.length && !this.qaFilesEnabled) {
      return { ok: false, status: 409, error: 'Upload originals through /api/files and use the confirmed Firestore message. The compatibility chat store cannot persist files.' };
    }
    if (rawAttachments.length > 4) return { ok: false, status: 400, error: 'Up to four attachments per message.' };
    if (!cleanText && rawAttachments.length === 0) {
      return { ok: false, status: 400, error: 'Message text or valid attachment is required.' };
    }

    const storedAttachments: ChatAttachment[] = [];
    const pendingFiles: StoredPrivateFile[] = [];
    for (const att of rawAttachments) {
      const encoded = att.localDataBase64;
      if (typeof encoded !== 'string' || !encoded || encoded.length > 14 * 1024 * 1024) {
        return { ok: false, status: 400, error: 'Original bytes are required. Preview metadata is not a file.' };
      }
      const bytes = Buffer.from(encoded, 'base64');
      if (bytes.toString('base64') !== encoded) return { ok: false, status: 400, error: 'Invalid original file encoding.' };
      const check = validateAttachmentUpload(att.fileName, att.mimeType, bytes.length);
      if (!check.valid) {
        return { ok: false, status: 400, error: check.reason || 'Invalid attachment.' };
      }
      const attId = att.id || `att-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
      if (this.privateFiles.has(attId) || storedAttachments.some((entry) => entry.id === attId)) {
        return { ok: false, status: 409, error: 'Attachment ID already exists. Use a new attachment ID.' };
      }
      const cleanAtt: ChatAttachment = {
        id: attId,
        fileName: sanitizeChatText(att.fileName),
        mimeType: att.mimeType,
        fileSizeKb: Math.ceil(bytes.length / 1024),
        category: att.category || 'COMMERCIAL_INVOICE',
        accessLevel: att.accessLevel || 'DEPARTMENT',
        uploadStatus: 'UPLOADED',
        retentionPolicyDays: 365,
        previewSnippet: att.previewSnippet ? sanitizeChatText(att.previewSnippet) : undefined,
      };
      pendingFiles.push({
        attachment: cleanAtt,
        channelId: thread.id,
        uploaderId: user.id,
        contentBase64: encoded,
        createdAt: new Date().toISOString(),
      });
      storedAttachments.push(cleanAtt);
    }
    for (const file of pendingFiles) this.privateFiles.set(file.attachment.id, file);

    const parent = input.replyToId ? this.messages.find((m) => m.id === input.replyToId && m.channel === thread.id) : undefined;
    const timestamp = new Date().toISOString();
    const mentions = extractMentionsFromText(cleanText, this.users);

    const msg: ChatMessage = {
      id: `msg-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      clientMessageId: input.clientMessageId,
      channel: thread.id,
      parentMessageId: input.parentMessageId,
      senderId: user.id,
      senderName: user.name,
      senderRole: user.title,
      text: cleanText,
      timestamp,
      replyToId: parent?.id,
      replyPreview: parent ? `${parent.senderName}: ${parent.text.slice(0, 72)}` : undefined,
      mentions,
      important: Boolean(input.important),
      deliveryStatus: 'SENT',
      readBy: { [user.id]: timestamp },
      linkedRef: input.linkedRef,
      attachments: storedAttachments.length > 0 ? storedAttachments : undefined,
    };

    this.messages.push(msg);
    this.broadcastToAuthorizedThread(thread, 'message:created', { message: msg });
    return { ok: true, message: msg, duplicate: false };
  }

  editMessage(
    user: UserAccount,
    messageId: string,
    newText: string
  ): { ok: true; message: ChatMessage } | { ok: false; status: number; error: string } {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return { ok: false, status: 404, error: 'Message not found.' };
    const thread = this.getThread(msg.channel);
    if (!thread || !canUserAccessThread(user, thread)) {
      return { ok: false, status: 403, error: 'Access denied.' };
    }
    if (msg.senderId !== user.id && user.role !== 'super_admin') {
      return { ok: false, status: 403, error: 'Only the sender can edit their message.' };
    }
    if (msg.deletedAt) {
      return { ok: false, status: 400, error: 'Deleted messages cannot be edited.' };
    }
    const clean = sanitizeChatText(newText);
    if (!clean) return { ok: false, status: 400, error: 'Message text cannot be empty.' };

    const history = msg.editHistory ? [...msg.editHistory] : [];
    history.push({
      editedAt: new Date().toISOString(),
      editedBy: user.name,
      previousText: msg.text,
    });
    msg.text = clean;
    msg.editedAt = new Date().toISOString();
    msg.editHistory = history;
    msg.mentions = extractMentionsFromText(clean, this.users);

    this.broadcastToAuthorizedThread(thread, 'message:updated', { message: msg });
    return { ok: true, message: msg };
  }

  deleteMessage(
    user: UserAccount,
    messageId: string
  ): { ok: true; message: ChatMessage } | { ok: false; status: number; error: string } {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return { ok: false, status: 404, error: 'Message not found.' };
    const thread = this.getThread(msg.channel);
    if (!thread || !canUserAccessThread(user, thread)) {
      return { ok: false, status: 403, error: 'Access denied.' };
    }
    const isAdmin =
      user.role === 'super_admin' ||
      user.role === 'executive_director' ||
      (thread.adminIds?.includes(user.id) ?? false);
    if (msg.senderId !== user.id && !isAdmin) {
      this.appendSecurityAudit(user, 'CONNECT_FORBIDDEN_DELETE', `Từ chối xóa tin nhắn ${messageId}`, messageId, 'WARNING');
      return { ok: false, status: 403, error: 'Policy denies deleting messages sent by other employees.' };
    }

    msg.deletedAt = new Date().toISOString();
    msg.deletedBy = user.name;
    msg.text = '[Tin nhắn đã được thu hồi theo chính sách / Message deleted by policy]';
    msg.attachments = undefined;

    this.appendSecurityAudit(user, 'CONNECT_MESSAGE_DELETED', `Xóa tin nhắn ${messageId} trong ${thread.id}`, messageId);
    this.broadcastToAuthorizedThread(thread, 'message:updated', { message: msg });
    return { ok: true, message: msg };
  }

  toggleReaction(
    user: UserAccount,
    messageId: string,
    emoji: string
  ): { ok: true; message: ChatMessage } | { ok: false; status: number; error: string } {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return { ok: false, status: 404, error: 'Message not found.' };
    const thread = this.getThread(msg.channel);
    if (!thread || !canUserAccessThread(user, thread)) {
      return { ok: false, status: 403, error: 'Access denied.' };
    }
    const cleanEmoji = emoji.slice(0, 8);
    const current = msg.reactions ? { ...msg.reactions } : {};
    const list = current[cleanEmoji] || [];
    if (list.includes(user.id)) {
      const filtered = list.filter((id) => id !== user.id);
      if (filtered.length === 0) delete current[cleanEmoji];
      else current[cleanEmoji] = filtered;
    } else {
      current[cleanEmoji] = [...list, user.id];
    }
    msg.reactions = current;
    this.broadcastToAuthorizedThread(thread, 'message:updated', { message: msg });
    return { ok: true, message: msg };
  }

  toggleFlag(
    user: UserAccount,
    messageId: string,
    flag: 'pinned' | 'important'
  ): { ok: true; message: ChatMessage } | { ok: false; status: number; error: string } {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg) return { ok: false, status: 404, error: 'Message not found.' };
    const thread = this.getThread(msg.channel);
    if (!thread || !canUserAccessThread(user, thread)) {
      return { ok: false, status: 403, error: 'Access denied.' };
    }
    msg[flag] = !msg[flag];
    this.broadcastToAuthorizedThread(thread, 'message:updated', { message: msg });
    return { ok: true, message: msg };
  }

  setTyping(user: UserAccount, threadId: string, isTyping: boolean): void {
    const thread = this.getThread(threadId);
    if (!thread || !canUserAccessThread(user, thread)) return;
    const threadTyping = this.typingMap.get(threadId) || new Map<string, number>();
    if (isTyping) {
      threadTyping.set(user.id, Date.now() + 4500);
    } else {
      threadTyping.delete(user.id);
    }
    this.typingMap.set(threadId, threadTyping);
    const now = Date.now();
    const activeNames = Array.from(threadTyping.entries())
      .filter(([uid, exp]) => exp > now && uid !== user.id)
      .map(([uid]) => this.users.find((u) => u.id === uid)?.name || uid);
    this.broadcastToAuthorizedThread(thread, 'typing:update', {
      threadId,
      userId: user.id,
      userName: user.name,
      isTyping,
      activeTypers: activeNames,
    });
  }

  markRead(user: UserAccount, threadId: string, readReceiptsEnabled: boolean): void {
    const thread = this.getThread(threadId);
    if (!thread || !canUserAccessThread(user, thread)) return;
    if (!readReceiptsEnabled) return;
    const now = new Date().toISOString();
    let changed = false;
    for (const m of this.messages) {
      if (m.channel === threadId && m.senderId !== user.id) {
        if (!m.readBy?.[user.id]) {
          m.readBy = { ...(m.readBy || {}), [user.id]: now };
          changed = true;
        }
      }
    }
    if (changed) {
      this.broadcastToAuthorizedThread(thread, 'read:updated', {
        threadId,
        userId: user.id,
        readAt: now,
      });
    }
  }

  getPrivateAttachment(
    user: UserAccount,
    attachmentId: string
  ): { ok: true; file: StoredPrivateFile } | { ok: false; status: number; error: string } {
    const stored = this.privateFiles.get(attachmentId);
    if (!stored) {
      // Fallback check inside seeded chat messages (preview metadata only)
      for (const m of this.messages) {
        const found = m.attachments?.find((a) => a.id === attachmentId);
        if (found) {
          const thread = this.getThread(m.channel);
          if (!thread || !canUserAccessThread(user, thread) || !canUserAccessAttachment(user, found)) {
            this.appendSecurityAudit(user, 'CONNECT_FORBIDDEN_FILE_DOWNLOAD', `Chặn tải tệp trái phép ${attachmentId}`, attachmentId, 'WARNING');
            return { ok: false, status: 403, error: 'Access denied to private document attachment.' };
          }
          return { ok: false, status: 404, error: 'The original file is unavailable. Preview metadata cannot be downloaded as the original.' };
        }
      }
      return { ok: false, status: 404, error: 'Attachment not found.' };
    }

    const thread = this.getThread(stored.channelId);
    if (!thread || !canUserAccessThread(user, thread) || !canUserAccessAttachment(user, stored.attachment)) {
      this.appendSecurityAudit(user, 'CONNECT_FORBIDDEN_FILE_DOWNLOAD', `Chặn tải tệp trái phép ${attachmentId}`, attachmentId, 'WARNING');
      return { ok: false, status: 403, error: 'Access denied to private document attachment.' };
    }
    return { ok: true, file: stored };
  }

  purgeRetentionExpired(user: UserAccount, retentionDays: number): { ok: boolean; purgedCount: number; error?: string } {
    if (!hasPermission(user.role, 'admin:manage')) {
      this.appendSecurityAudit(user, 'CONNECT_UNAUTHORIZED_PURGE', 'Từ chối thao tác xóa dữ liệu theo chính sách lưu giữ', 'RETENTION', 'CRITICAL');
      return { ok: false, purgedCount: 0, error: 'Admin permission required.' };
    }
    const cutoffMs = Date.now() - Math.max(1, retentionDays) * 86400_000;
    const before = this.messages.length;
    this.messages = this.messages.filter((m) => m.pinned || new Date(m.timestamp).getTime() >= cutoffMs);
    const purgedCount = before - this.messages.length;
    this.appendSecurityAudit(user, 'CONNECT_RETENTION_PURGE', `Thực thi chính sách lưu giữ ${retentionDays} ngày (đã dọn ${purgedCount} tin nhắn cũ)`, 'RETENTION', 'WARNING');
    return { ok: true, purgedCount };
  }
}

export const connectStore = new SunriseConnectStore();
