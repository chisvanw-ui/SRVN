import { afterEach, describe, expect, it, vi } from 'vitest';
import { SharedRequestCache, withAbortableTimeout } from '../requestControl.ts';

afterEach(() => vi.useRealTimers());

describe('AI request deadlines and shared work', () => {
  it('aborts the underlying HTTP signal when the deadline expires', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const task = withAbortableTimeout((value) => { signal = value; return new Promise(() => {}); }, 100, 'test');
    const rejection = expect(task).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(100);
    await rejection;
    expect(signal?.aborted).toBe(true);
  });

  it('coalesces 15 matching requests, then serves the result from cache', async () => {
    const cache = new SharedRequestCache<string>({ ttlMs: 1000, maxEntries: 2 });
    let resolve!: (value: string) => void;
    const provider = vi.fn(() => new Promise<string>((done) => { resolve = done; }));
    const requests = Array.from({ length: 15 }, () => cache.get('same-lane', provider));
    await Promise.resolve();
    resolve('verified-result');
    const values = await Promise.all(requests);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(values.filter((item) => item.coalesced)).toHaveLength(14);
    expect((await cache.get('same-lane', provider)).cached).toBe(true);
  });

  it('keeps shared provider work alive when only one caller disconnects', async () => {
    const cache = new SharedRequestCache<string>({ ttlMs: 1000, maxEntries: 2 });
    const first = new AbortController();
    let providerSignal!: AbortSignal;
    let resolve!: (value: string) => void;
    const run = (signal: AbortSignal) => { providerSignal = signal; return new Promise<string>((done) => { resolve = done; }); };
    const one = cache.get('lane', run, { signal: first.signal });
    const two = cache.get('lane', run);
    await Promise.resolve();
    const rejection = expect(one).rejects.toBeDefined();
    first.abort();
    await rejection;
    expect(providerSignal.aborted).toBe(false);
    resolve('result');
    expect((await two).value).toBe('result');
  });

  it('cancels provider work when every caller has disconnected', async () => {
    const cache = new SharedRequestCache<string>({ ttlMs: 1000, maxEntries: 2 });
    const client = new AbortController();
    let providerSignal!: AbortSignal;
    const request = cache.get('lane', (signal) => { providerSignal = signal; return new Promise(() => {}); }, { signal: client.signal });
    await Promise.resolve();
    const rejected = expect(request).rejects.toBeDefined();
    client.abort();
    await rejected;
    expect(providerSignal.aborted).toBe(true);
  });

  it('never caches failed calls, and refresh bypasses a successful cache entry', async () => {
    const cache = new SharedRequestCache<string>({ ttlMs: 1000, maxEntries: 2 });
    const run = vi.fn().mockRejectedValueOnce(new Error('temporary')).mockResolvedValue('fresh');
    await expect(cache.get('lane', run)).rejects.toThrow('temporary');
    await cache.get('lane', run);
    await cache.get('lane', run, { bypassCache: true });
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('expires cached data and rejects excessive concurrent unique searches', async () => {
    vi.useFakeTimers();
    const cache = new SharedRequestCache<string>({ ttlMs: 100, maxEntries: 2, maxPending: 1 });
    const run = vi.fn().mockResolvedValue('value');
    await cache.get('cached', run);
    await vi.advanceTimersByTimeAsync(101);
    expect((await cache.get('cached', run)).cached).toBe(false);
    const client = new AbortController();
    const pending = cache.get('one', async () => new Promise<string>(() => {}), { signal: client.signal });
    await expect(cache.get('two', run)).rejects.toMatchObject({ status: 429 });
    const rejection = expect(pending).rejects.toBeDefined();
    client.abort();
    await rejection;
  });
});
