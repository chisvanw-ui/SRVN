import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../seedData';
import { getDmThreadId } from '../../store/OsContext';

describe('Local Workspace Message Chat', () => {
  it('generates symmetric deterministic DM thread IDs regardless of user order', () => {
    expect(getDmThreadId('usr-ceo', 'usr-ops')).toBe('dm:usr-ceo:usr-ops');
    expect(getDmThreadId('usr-ops', 'usr-ceo')).toBe('dm:usr-ceo:usr-ops');
  });

  it('seeds core workspace channels, pinned messages, and linked business references', () => {
    const seed = createInitialSeedState();
    const channelIds = (seed.chatThreads || []).map((t) => t.id);

    expect(channelIds).toContain('general');
    expect(channelIds).toContain('sales-pricing');
    expect(channelIds).toContain('ops-desk');
    expect(channelIds).toContain('finance-approvals');

    expect(seed.chatMessages.some((m) => m.pinned)).toBe(true);
    expect(seed.chatMessages.some((m) => m.linkedRef?.type === 'QUOTATION')).toBe(true);
    expect(seed.chatMessages.some((m) => m.channel.startsWith('dm:'))).toBe(true);
  });
});
