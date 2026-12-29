import { describe, expect, it } from 'vitest';
import { preserveCloudRecovery, getCloudRecovery, cloudRecoveryWarning } from '../cloudRecovery';

describe('cloud draft recovery when local storage is unavailable', () => {
  const blocked = { getItem: () => { throw new Error('Blocked'); }, setItem: () => { throw new Error('Quota exceeded'); } };
  it('keeps a per-user in-memory backup and an explicit volatile-storage warning', () => {
    expect(preserveCloudRecovery('memory-user', 'REVOKED', [{ id: 'draft' }], blocked)).toBe('MEMORY_ONLY');
    expect(getCloudRecovery('memory-user', blocked)[0].drafts).toEqual([{ id: 'draft' }]);
    expect(getCloudRecovery('another-user', blocked)).toEqual([]);
    expect(cloudRecoveryWarning('memory-user')).toContain('chỉ giữ trong phiên này');
  });
  it('deduplicates repeated snapshots and strips credentials from all backups', () => {
    const data = { sessionToken: 'secret-not-to-save', nested: { sessionToken: 'nested-secret' }, draft: { id: 'draft-1' } };
    preserveCloudRecovery('safe-user', 'FAILED', data, blocked);
    preserveCloudRecovery('safe-user', 'FAILED', data, blocked);
    const recovered = getCloudRecovery('safe-user', blocked);
    expect(recovered).toHaveLength(1);
    expect(JSON.stringify(recovered)).not.toContain('secret');
    expect(recovered[0].drafts).toEqual({ nested: {}, draft: { id: 'draft-1' } });
  });
});
