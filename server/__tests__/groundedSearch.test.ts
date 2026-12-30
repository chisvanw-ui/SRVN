import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoogleGenAI } from '@google/genai';

beforeEach(() => vi.resetModules());
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
const client = (create: ReturnType<typeof vi.fn>) => ({ interactions: { create } } as unknown as GoogleGenAI);

describe('grounded search provider fallback', () => {
  it('falls back on an unavailable model without automatic SDK retries', async () => {
    const { runGroundedSearchWithFallback } = await import('../groundedSearch.ts');
    const create = vi.fn().mockRejectedValueOnce(new Error('404 unsupported model')).mockResolvedValue({ output_text: 'Grounded schedule', steps: [] });
    const result = await runGroundedSearchWithFallback(client(create), { systemInstruction: 'system', input: 'lane' });
    expect(create).toHaveBeenCalledTimes(2);
    expect(result.model).toBe('gemini-helium');
    expect(create.mock.calls[0][1].maxRetries).toBe(0);
  });

  it('aborts the timed-out primary request before trying the fallback', async () => {
    vi.useFakeTimers();
    const { runGroundedSearchWithFallback } = await import('../groundedSearch.ts');
    let primarySignal!: AbortSignal;
    const create = vi.fn().mockImplementationOnce((_args, options) => { primarySignal = options.signal; return new Promise(() => {}); }).mockResolvedValue({ output_text: 'Fallback route' });
    const result = runGroundedSearchWithFallback(client(create), { systemInstruction: 'system', input: 'lane' });
    await vi.advanceTimersByTimeAsync(14_000);
    expect((await result).model).toBe('gemini-helium');
    expect(primarySignal.aborted).toBe(true);
  });

  it('does not let forced refresh bypass a provider quota cooldown', async () => {
    const { runGroundedSearchWithFallback } = await import('../groundedSearch.ts');
    const create = vi.fn().mockRejectedValue(new Error('429 RESOURCE_EXHAUSTED'));
    await expect(runGroundedSearchWithFallback(client(create), { systemInstruction: 'system', input: 'lane' })).rejects.toThrow('429');
    await expect(runGroundedSearchWithFallback(client(create), { systemInstruction: 'system', input: 'lane', bypassCooldown: true })).rejects.toThrow('429');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('does not start a fallback after the client cancels', async () => {
    const { runGroundedSearchWithFallback } = await import('../groundedSearch.ts');
    const abort = new AbortController();
    const create = vi.fn(() => new Promise(() => {}));
    const work = runGroundedSearchWithFallback(client(create), { systemInstruction: 'system', input: 'lane', signal: abort.signal });
    await Promise.resolve();
    const rejection = expect(work).rejects.toBeDefined();
    abort.abort();
    await rejection;
    expect(create).toHaveBeenCalledTimes(1);
  });
});
