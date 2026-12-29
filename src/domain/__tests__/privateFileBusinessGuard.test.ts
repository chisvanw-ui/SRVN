import { describe, expect, it } from 'vitest';
import { applyChatDeliveryReceipts, canCompleteTaskWithBusinessGuard } from '../connectEngine';
import type { BusinessOsState, ChatMessage, DocumentRecord, TeamTask } from '../types';

const task = { taskType: 'DOCUMENT_REQUEST', linkedEntity: 'SHP-1' } as TeamTask;
const file = { fileId: 'fil_' + 'a'.repeat(64), sizeBytes: 50, checksumSha256: 'b'.repeat(64) };
const state = (documents: DocumentRecord[] = [], chatMessages: ChatMessage[] = []) => ({ documents, chatMessages, shipments: [] }) as unknown as BusinessOsState;

describe('document task completion requires confirmed original files', () => {
  it('keeps identity on repeated failed or successful receipts, preventing a new sync loop', () => {
    const initial = [{ id: 'm1', deliveryStatus: 'SENDING' }, { id: 'm2', deliveryStatus: 'SENT' }] as ChatMessage[];
    const failed = applyChatDeliveryReceipts(initial, new Set(), new Set(['m1']));
    expect(failed[0].deliveryStatus).toBe('FAILED');
    expect(failed[1]).toBe(initial[1]);
    expect(applyChatDeliveryReceipts(failed, new Set(), new Set(['m1']))).toBe(failed);
    const retried = [{ ...failed[0], deliveryStatus: 'SENDING' as const }, failed[1]];
    const acknowledged = applyChatDeliveryReceipts(retried, new Set(['m1']), new Set());
    expect(acknowledged[0].deliveryStatus).toBe('SENT');
    expect(applyChatDeliveryReceipts(acknowledged, new Set(['m1', 'm2']), new Set())).toBe(acknowledged);
  });
  it('rejects a legacy document placeholder and accepts a stored current version', () => {
    const legacy = { id: 'doc-1', linkedRef: 'SHP-1', currentVersion: 1, versions: [{ version: 1, checksumSha256: 'fake...', fileSizeKb: 320 }] } as DocumentRecord;
    expect(canCompleteTaskWithBusinessGuard(task, state([legacy]), 'en').allowed).toBe(false);
    const stored = { ...legacy, versions: [{ ...legacy.versions[0], ...file }] };
    expect(canCompleteTaskWithBusinessGuard(task, state([stored]), 'en').allowed).toBe(true);
    expect(canCompleteTaskWithBusinessGuard(task, state([{ ...stored, currentVersion: 2 }]), 'en').allowed).toBe(false);
  });
  it('requires both a file receipt and a server-acknowledged nondeleted chat message', () => {
    const message = { id: 'msg-1', linkedRef: { label: 'SHP-1' }, deliveryStatus: 'SENT', attachments: [{ id: 'att-1', uploadStatus: 'UPLOADED' }] } as ChatMessage;
    expect(canCompleteTaskWithBusinessGuard(task, state([], [message]), 'en').allowed).toBe(false);
    const stored = { ...message, attachments: [{ ...message.attachments![0], ...file }] };
    expect(canCompleteTaskWithBusinessGuard(task, state([], [{ ...stored, deliveryStatus: 'SENDING' }]), 'en').allowed).toBe(false);
    expect(canCompleteTaskWithBusinessGuard(task, state([], [{ ...stored, deliveryStatus: 'FAILED' }]), 'en').allowed).toBe(false);
    expect(canCompleteTaskWithBusinessGuard(task, state([], [{ ...stored, deletedAt: new Date().toISOString() }]), 'en').allowed).toBe(false);
    expect(canCompleteTaskWithBusinessGuard(task, state([], [stored]), 'en').allowed).toBe(true);
  });
});
