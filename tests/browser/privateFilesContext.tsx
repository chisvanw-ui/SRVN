import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createCleanWorkspaceState } from '../../src/domain/seedData';
import type { ChatAttachment, ChatMessage, DocumentRecord, UserAccount } from '../../src/domain/types';
import type { useOs as useApplicationOs } from '../../src/store/OsContext';
import {
  privateFilesApi, privateFileErrorMessage, writeMetadataCache,
  type AttachmentClassification, type AttachmentContext, type DocumentUploadInput,
} from '../../src/lib/privateFilesApi';
import { auth, fixtureUser } from './privateFilesAuth';

// The fixture mounts the production views and HTTP client. It deliberately does
// not pretend to exercise OsProvider hydration, Firestore persistence or RBAC.
type ApplicationContext = ReturnType<typeof useApplicationOs>;
const Context = createContext<ApplicationContext | null>(null);
export const useOs = () => {
  const value = useContext(Context);
  if (!value) throw new Error('Private-file UI fixture provider is missing.');
  return value;
};
export const getDmThreadId = (a: string, b: string) => 'dm:' + [a, b].sort().join(':');

const actor: UserAccount = {
  id: 'files-fixture-admin', name: 'Files Fixture Admin', email: 'files-admin@example.test',
  role: 'super_admin', departmentId: 'dept-sales', title: 'Isolated file regression', phone: '',
  status: 'ACTIVE', commissionRate: 0, lastLoginAt: '', mfaEnabled: false,
};
const peer = { ...actor, id: 'files-fixture-peer', name: 'Files Fixture Peer', email: 'files-peer@example.test' };
const observations = {
  realViews: true, realHttpClient: true, realOsProvider: false,
  pendingOperations: 0,
  calls: [] as { kind: string; operationId?: string; fileName?: string; size?: number; isFile?: boolean }[],
  sentMessages: [] as ChatMessage[],
  toasts: [] as { title: string; tone?: string }[],
};
interface FixtureControl {
  observations: typeof observations;
  authenticated: boolean;
  documents: DocumentRecord[];
  chatMessages: ChatMessage[];
  applyDocument(document: DocumentRecord, revision: number): void;
  seedAttachment(attachment: ChatAttachment): void;
  applySoftDeletedSnapshot(messageId: string): void;
  changeScope(): void;
  logout(): void;
}
declare global { interface Window { __privateFilesTest: FixtureControl } }
const noOperation = () => undefined;
async function observed<T>(promise: Promise<T>): Promise<T> {
  observations.pendingOperations += 1;
  try { return await promise; }
  finally { observations.pendingOperations -= 1; }
}

export function PrivateFilesFixtureProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState(() => {
    const next = createCleanWorkspaceState();
    next.users = [actor, peer]; next.currentUserId = actor.id; next.isAuthenticated = true;
    next.sessionToken = null; next.documents = []; next.chatMessages = []; next.tasks = [];
    next.chatThreads = ['sales-pricing', 'ops-desk'].map((id) => ({
      id, name: id, type: 'CHANNEL', channelKind: 'COMPANY', visibility: 'PUBLIC',
      createdBy: actor.id, participantIds: [], adminIds: [actor.id],
      createdAt: '2026-12-29T00:00:00.000Z', companyId: 'sunrise-vn',
    }));
    return next;
  });
  const [toasts, setToasts] = useState<typeof observations.toasts>([]);
  const revisions = useRef(new Map<string, number>());
  const currentUser = state.users.find((user) => user.id === state.currentUserId)!;
  const pushToast = useCallback((value: { title: string; tone?: string }) => {
    observations.toasts.push(value); setToasts([...observations.toasts]);
  }, []);
  useEffect(() => {
    // Exercise the actual metadata-only writer on synthetic business state. File
    // draft objects must never reach this state or this cache through the UI.
    writeMetadataCache(localStorage, 'isolated-private-files-fixture', state);
  }, [state]);
  const record = (kind: string, file?: File, operationId?: string) => observations.calls.push({
    kind, operationId, ...(file ? { fileName: file.name, size: file.size, isFile: file instanceof File } : {}),
  });
  window.__privateFilesTest = {
    observations, authenticated: state.isAuthenticated, documents: state.documents, chatMessages: state.chatMessages,
    applyDocument(document, revision) {
      revisions.current.set(document.id, revision);
      setState((previous) => ({ ...previous, documents: [...previous.documents.filter((item) => item.id !== document.id), document] }));
    },
    seedAttachment(attachment) {
      setState((previous) => ({ ...previous, chatMessages: [{
        id: 'files-fixture-source-message', channel: 'sales-pricing', senderId: peer.id,
        senderName: peer.name, senderRole: peer.title, text: 'Synthetic original for explicit Vault sharing.',
        timestamp: '2026-12-29T00:00:00.000Z', deliveryStatus: 'SENT', attachments: [attachment],
      }] }));
    },
    applySoftDeletedSnapshot(messageId) {
      // Simulates the authoritative deletion snapshot: receipts remain immutable;
      // only lifecycle/text fields change, as in the real soft-delete command.
      setState((previous) => ({ ...previous, chatMessages: previous.chatMessages.map((message) => message.id === messageId
        ? { ...message, deletedAt: '2026-12-29T00:01:00.000Z', deletedBy: actor.name,
          text: '[Tin nhắn đã được thu hồi theo chính sách / Message deleted by policy]' } : message) }));
    },
    changeScope() {
      setState((previous) => ({ ...previous, users: previous.users.map((user) => user.id === actor.id
        ? { ...user, departmentId: user.departmentId === 'dept-sales' ? 'dept-finance' : 'dept-sales' } : user) }));
    },
    logout() {
      auth.currentUser = null;
      setState((previous) => ({ ...previous, isAuthenticated: false, sessionToken: null }));
    },
  };
  const value = {
    state, currentUser, lang: 'en', can: () => state.isAuthenticated,
    legacyFileCachePresent: false, connectConnectionStatus: 'CONNECTED',
    onlineUserIds: [actor.id, peer.id], typingByThread: {},
    notificationPrefs: { doNotDisturb: false, mutedThreads: [], mentionsOnlyThreads: [], readReceiptsEnabled: true },
    pushToast, setActiveModule: noOperation, markChatThreadRead: noOperation, sendTypingSignal: noOperation,
    togglePinChatMessage: noOperation, toggleChatReaction: noOperation, deleteChatMessage: noOperation,
    convertMessageToTask: noOperation, retryFailedMessage: noOperation, editChatMessage: noOperation,
    createChatChannel: noOperation, createConnectChannel: noOperation, updateConnectChannelMembers: noOperation,
    toggleImportantChatMessage: noOperation, updateTaskStatus: noOperation, purgeConnectRetention: noOperation,
    updateNotificationPrefs: noOperation, toggleMuteThread: noOperation, toggleMentionsOnlyThread: noOperation,
    sendChatMessage(channel: string, text: string, options?: { attachments?: ChatAttachment[] }) {
      const message: ChatMessage = { id: 'fixture-sent-' + observations.sentMessages.length, channel, text,
        senderId: actor.id, senderName: actor.name, senderRole: actor.title,
        timestamp: '2026-12-29T00:00:00.000Z', deliveryStatus: 'SENT', attachments: options?.attachments };
      observations.sentMessages.push(message);
      setState((previous) => ({ ...previous, chatMessages: [...previous.chatMessages, message] }));
    },
    async uploadDocument(document: DocumentUploadInput, file: File, notes: string, operationId: string, signal?: AbortSignal) {
      record('document', file, operationId);
      return (await observed(privateFilesApi.uploadDocument(file, { document, notes, operationId }, { signal }))).document;
    },
    async addDocumentVersion(documentId: string, file: File, notes: string, operationId: string, signal?: AbortSignal) {
      record('version', file, operationId);
      return (await observed(privateFilesApi.uploadVersion(file, { documentId, notes, operationId,
        expectedRevision: revisions.current.get(documentId) || 1 }, { signal }))).document;
    },
    async uploadChatAttachment(threadId: string, attachmentId: string, file: File,
      classification: AttachmentClassification, operationId: string, signal?: AbortSignal) {
      record('chat', file, operationId);
      return (await observed(privateFilesApi.uploadChat(file, { threadId, attachmentId, operationId, ...classification }, { signal }))).attachment;
    },
    async saveAttachmentToVault(attachment: ChatAttachment, context: AttachmentContext,
      document: DocumentUploadInput, notes: string, operationId: string, signal?: AbortSignal) {
      record('vault', undefined, operationId);
      return (await observed(privateFilesApi.copyToVault({ ...context, attachmentId: attachment.id,
        document, notes, operationId, confirmShare: true }, { signal }))).document;
    },
    async downloadDocumentVersion(document: DocumentRecord, version: number, signal?: AbortSignal) {
      try { return { ok: true, blobUrl: URL.createObjectURL(await privateFilesApi.downloadDocument(document, version, { signal })) }; }
      catch (error) { return { ok: false, error: privateFileErrorMessage(error, 'en') }; }
    },
    async downloadPrivateAttachment(attachment: ChatAttachment, context: AttachmentContext, signal?: AbortSignal) {
      try { return { ok: true, blobUrl: URL.createObjectURL(await privateFilesApi.downloadChat(attachment, context, { signal })) }; }
      catch (error) { return { ok: false, error: privateFileErrorMessage(error, 'en') }; }
    },
  } as unknown as ApplicationContext;
  return <Context.Provider value={value}>{children}
    <aside data-testid="private-files-toasts" className="m-3 text-sm">{toasts.map((toast, index) => <p key={index}>{toast.title}</p>)}</aside>
  </Context.Provider>;
}

export function resetFixtureIdentity() { auth.currentUser = fixtureUser(); }
