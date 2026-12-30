export interface CloudRecoveryEntry { savedAt: string; reason: string; drafts: unknown }
type RecoveryStorage = Pick<Storage, 'getItem' | 'setItem'>;
const recoveryMemory = new Map<string, CloudRecoveryEntry[]>();
const volatileUsers = new Set<string>();
const prefix = 'sunrise_business_os_state_v19_clean:recovery:';

function browserStorage(): RecoveryStorage | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}
function unique(entries: CloudRecoveryEntry[]): CloudRecoveryEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = `${entry.reason}:${JSON.stringify(entry.drafts)}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
export function getCloudRecovery(uid: string, storage = browserStorage()): CloudRecoveryEntry[] {
  let saved: CloudRecoveryEntry[] = [];
  try {
    const value: unknown = JSON.parse(storage?.getItem(`${prefix}${uid}`) || '[]');
    if (Array.isArray(value)) saved = value.filter((entry) => entry && typeof entry.reason === 'string' && 'drafts' in entry);
  } catch { /* In-memory recovery remains available if browser storage is blocked. */ }
  return unique([...saved, ...(recoveryMemory.get(uid) || [])]);
}

export function preserveCloudRecovery(uid: string, reason: string, drafts: unknown, storage = browserStorage()): 'PERSISTED' | 'MEMORY_ONLY' {
  // Session credentials are never stored in a recovery backup.
  const safeDrafts: unknown = JSON.parse(JSON.stringify(drafts, (key, value) => key === 'sessionToken' ? undefined : value));
  const next = unique([...getCloudRecovery(uid, storage), { savedAt: new Date().toISOString(), reason, drafts: safeDrafts }]);
  recoveryMemory.set(uid, next);
  try {
    if (!storage) throw new Error('Browser storage unavailable.');
    storage.setItem(`${prefix}${uid}`, JSON.stringify(next));
    volatileUsers.delete(uid);
    return 'PERSISTED';
  } catch {
    volatileUsers.add(uid);
    return 'MEMORY_ONLY';
  }
}

export function cloudRecoveryWarning(uid: string): string {
  return volatileUsers.has(uid)
    ? ' Lưu trữ trình duyệt không khả dụng; bản nháp chỉ giữ trong phiên này. Hãy xuất bản sao lưu trước khi đóng trang.'
    : '';
}
