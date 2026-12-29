import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  setDoc: vi.fn(), onSnapshot: vi.fn(), stop: vi.fn(), timestamp: { serverTimestamp: true },
  listeners: [] as Array<{ onData: (snapshot: unknown) => void; onError?: (error: unknown) => void }>,
}));
vi.mock('../firebase', () => ({
  db: {}, BOOTSTRAPPED_ADMIN_EMAIL: 'admin@example.test',
  OperationType: { WRITE: 'write' }, handleFirestoreError: (error: unknown) => { throw error; },
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...await importOriginal<typeof import('firebase/firestore')>(),
  doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
  serverTimestamp: () => sdk.timestamp,
  setDoc: sdk.setDoc,
  onSnapshot: (reference: unknown, options: unknown, onData: (snapshot: unknown) => void, onError?: (error: unknown) => void) => {
    sdk.onSnapshot(reference, options);
    sdk.listeners.push({ onData, onError });
    return sdk.stop;
  },
}));
import { saveCompanySettingsToCloud, subscribeCompanySettings, validateCompanySettingsPatch, type CloudCompanySettingsPatch } from '../cloudStore';

const patch = (value: Record<string, unknown>) => ({ updatedBy: 'admin', ...value }) as CloudCompanySettingsPatch;
beforeEach(() => {
  vi.clearAllMocks(); sdk.listeners.length = 0; sdk.setDoc.mockResolvedValue(undefined);
});

describe('company settings validation and acknowledged partial saves', () => {
  it.each([
    ['usdToVnd', 1_000_000], ['usdToEur', 1_000], ['usdToCny', 1_000], ['usdToSgd', 1_000], ['usdToJpy', 100_000],
  ] as const)('rejects invalid %s without substituting a sample rate', async (field, ceiling) => {
    for (const value of [0, -1, NaN, Infinity, -Infinity, ceiling + 1, '1', null, undefined]) {
      await expect(saveCompanySettingsToCloud(patch({ [field]: value }))).rejects.toThrow(field);
    }
    expect(sdk.setDoc).not.toHaveBeenCalled();
    for (const value of [0.0001, ceiling]) {
      expect(validateCompanySettingsPatch(patch({ [field]: value }))).toEqual(patch({ [field]: value }));
    }
  });
  it.each(['minMarginApprovalPct', 'maxDiscountNoApprovalPct'] as const)('validates %s without clamping or coercion', async (field) => {
    for (const value of [-1, 100.1, NaN, Infinity, '50', null, undefined]) {
      await expect(saveCompanySettingsToCloud(patch({ [field]: value }))).rejects.toThrow(field);
    }
    expect(sdk.setDoc).not.toHaveBeenCalled();
    for (const value of [0, 12.5, 100]) expect(validateCompanySettingsPatch(patch({ [field]: value }))[field]).toBe(value);
  });
  it('validates names, booleans, actor identity and supported fields without silently changing them', async () => {
    for (const companyName of ['', '   ', 'x'.repeat(161), 42, undefined]) {
      await expect(saveCompanySettingsToCloud(patch({ companyName }))).rejects.toThrow('companyName');
    }
    for (const enforceMakerCheckerProfit of ['false', 0, null, undefined]) {
      await expect(saveCompanySettingsToCloud(patch({ enforceMakerCheckerProfit }))).rejects.toThrow('enforceMakerCheckerProfit');
    }
    for (const updatedBy of ['', 'x'.repeat(129), 42, undefined]) {
      await expect(saveCompanySettingsToCloud(patch({ updatedBy }))).rejects.toThrow('updatedBy');
    }
    await expect(saveCompanySettingsToCloud(patch({ usdToEuro: 0.9 }))).rejects.toThrow('Unsupported');
    await expect(saveCompanySettingsToCloud(patch({ updatedAt: 'forged' }))).rejects.toThrow('Unsupported');
    expect(sdk.setDoc).not.toHaveBeenCalled();
    expect(validateCompanySettingsPatch(patch({ companyName: '  Confirmed name  ', enforceMakerCheckerProfit: false }))).toEqual(
      patch({ companyName: 'Confirmed name', enforceMakerCheckerProfit: false }),
    );
  });
  it('writes only confirmed fields with merge and does not invent omitted exchange rates', async () => {
    const input = patch({ companyName: 'Confirmed company', minMarginApprovalPct: 0 });
    await saveCompanySettingsToCloud(input);
    expect(sdk.setDoc).toHaveBeenCalledExactlyOnceWith('settings/company', {
      ...input, updatedAt: sdk.timestamp,
    }, { merge: true });
    expect(input).not.toHaveProperty('updatedAt');
  });
  it('waits for the server acknowledgement and propagates save failure', async () => {
    let rejectWrite!: (error: Error) => void;
    sdk.setDoc.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectWrite = reject; }));
    const settled = vi.fn();
    const pending = saveCompanySettingsToCloud(patch({ usdToEur: 0.873 }));
    void pending.then(settled, settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    const denied = new Error('permission-denied');
    rejectWrite(denied);
    await expect(pending).rejects.toBe(denied);
  });
});

describe('company settings subscription', () => {
  it('ignores cached and pending snapshots, then emits the confirmed snapshot and confirmed absence', () => {
    const onData = vi.fn(); const onError = vi.fn();
    const stop = subscribeCompanySettings(onData, onError);
    expect(sdk.onSnapshot).toHaveBeenCalledExactlyOnceWith('settings/company', { includeMetadataChanges: true });
    const settings = { companyName: 'Confirmed', usdToVnd: 26000 };
    const snapshot = (fromCache: boolean, hasPendingWrites: boolean, exists = true) => ({
      metadata: { fromCache, hasPendingWrites }, exists: () => exists, data: () => settings,
    });
    for (const [cache, pending] of [[true, false], [false, true], [true, true]]) sdk.listeners[0].onData(snapshot(cache, pending));
    expect(onData).not.toHaveBeenCalled();
    sdk.listeners[0].onData(snapshot(false, false));
    expect(onData).toHaveBeenCalledExactlyOnceWith(settings);
    sdk.listeners[0].onData(snapshot(true, false, false));
    expect(onData).toHaveBeenCalledTimes(1);
    sdk.listeners[0].onData(snapshot(false, false, false));
    expect(onData).toHaveBeenLastCalledWith(null);
    const denied = new Error('permission-denied');
    sdk.listeners[0].onError?.(denied);
    expect(onError).toHaveBeenCalledExactlyOnceWith(denied);
    stop(); expect(sdk.stop).toHaveBeenCalledOnce();
  });
});
