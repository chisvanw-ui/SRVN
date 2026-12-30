import type { BusinessOsState, UserAccount } from './types';
import { WORKSPACE_COLLECTION_TO_KIND } from './workspaceAccess';

export interface ProjectionRecord {
  id: string;
  value: unknown;
  signature: string;
  deleted: boolean;
}

/** Complete authorized snapshots prune revoked records; local edits never overwrite a newer remote revision. */
export function reconcileWorkspaceItems(
  current: unknown[], incoming: ProjectionRecord[], previous: Map<string, ProjectionRecord>,
  identify: (value: unknown) => string | null, serialize: (value: unknown) => string,
): { items: unknown[]; conflicts: Array<{ id: string; local: unknown; remote: unknown; reason: string }> } {
  const local = new Map(current.map((value) => [identify(value), value]).filter(([id]) => Boolean(id)) as Array<[string, unknown]>);
  const remote = new Map(incoming.map((row) => [row.id, row]));
  const items = new Map<string, unknown>();
  const conflicts: Array<{ id: string; local: unknown; remote: unknown; reason: string }> = [];
  for (const [id, value] of local) {
    const old = previous.get(id);
    const row = remote.get(id);
    const localSignature = serialize(value);
    if (!row) {
      if (!old) items.set(id, value); // A new local draft created in this authorized session.
      else if (localSignature !== old.signature) conflicts.push({ id, local: value, remote: null, reason: 'ACCESS_REMOVED_OR_DELETED' });
      continue;
    }
    if (row.deleted) {
      if (old && localSignature !== old.signature) conflicts.push({ id, local: value, remote: null, reason: 'REMOTE_DELETED' });
      continue;
    }
    const localChanged = old ? localSignature !== old.signature : localSignature !== row.signature;
    const remoteChanged = old ? row.signature !== old.signature : true;
    if (localChanged && remoteChanged && localSignature !== row.signature) {
      conflicts.push({ id, local: value, remote: row.value, reason: 'CONCURRENT_CHANGE' });
      items.set(id, row.value);
    } else items.set(id, localChanged ? value : row.value);
  }
  for (const [id, row] of remote) {
    if (row.deleted || local.has(id)) continue;
    const old = previous.get(id);
    if (!old || old.deleted) items.set(id, row.value);
    else if (old.signature !== row.signature) {
      // A pending local deletion loses to an independently changed remote record, and is recoverable.
      conflicts.push({ id, local: null, remote: row.value, reason: 'DELETE_CONFLICT' });
      items.set(id, row.value);
    }
  }
  return { items: [...items.values()], conflicts };
}

/** Cached business data is never restored as a new draft when a cloud session begins. */
export function clearCloudProjection(state: BusinessOsState): BusinessOsState {
  const next = { ...state, chatReadAt: {}, auditLogs: [], sessions: [] };
  for (const key of Object.keys(WORKSPACE_COLLECTION_TO_KIND)) {
    (next as unknown as Record<string, unknown>)[key] = [];
  }
  return next;
}

export function prepareCloudSession(state: BusinessOsState, user: UserAccount): BusinessOsState {
  return { ...clearCloudProjection(state), users: [user], currentUserId: user.id, isAuthenticated: true, sessionToken: null };
}
