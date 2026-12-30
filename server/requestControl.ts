import type { Request, Response, RequestHandler } from 'express';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendApiError(res: Response, error: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  if (error instanceof ApiError) {
    res.status(error.status).json({ ok: false, code: error.code, error: error.message, ...error.details });
    return;
  }
  // Do not return credentials, provider URLs or raw backend exceptions.
  res.status(503).json({ ok: false, code: 'SERVICE_UNAVAILABLE', error: 'Dịch vụ tạm thời chưa sẵn sàng. Vui lòng thử lại sau.' });
}

export function boundedEnvInt(name: string, fallback: number, minimum: number, maximum: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= minimum && value <= maximum ? value : fallback;
}

export function abortError(message = 'Request cancelled.'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

export async function withAbortableTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  label: string,
  parentSignal?: AbortSignal,
): Promise<T> {
  if (parentSignal?.aborted) throw parentSignal.reason || abortError();
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parentSignal?.reason || abortError());
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  const timeoutError = new Error(`Timeout after ${timeoutMs}ms (${label})`);
  timeoutError.name = 'TimeoutError';
  const timer = setTimeout(() => controller.abort(timeoutError), timeoutMs);
  let onAbort: (() => void) | undefined;
  try {
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(controller.signal.reason || abortError());
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    // Passing the signal cancels HTTP work, while the race also bounds clients
    // that fail to honor AbortSignal. Both branches have rejection handlers.
    return await Promise.race([Promise.resolve().then(() => run(controller.signal)), aborted]);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
    if (onAbort) controller.signal.removeEventListener('abort', onAbort);
  }
}

export function requestCancellation(req: Request, res: Response) {
  const controller = new AbortController();
  const cancel = () => {
    if (!res.writableEnded) controller.abort(abortError('Client disconnected.'));
  };
  req.once('aborted', cancel);
  res.once('close', cancel);
  if (req.aborted || res.destroyed) cancel();
  return {
    signal: controller.signal,
    dispose() {
      req.off('aborted', cancel);
      res.off('close', cancel);
    },
  };
}

interface PendingRequest<T> {
  controller: AbortController;
  promise: Promise<T>;
  consumers: number;
  settled: boolean;
}

export class SharedRequestCache<T> {
  private readonly cache = new Map<string, { expiresAt: number; value: T }>();
  private readonly pending = new Map<string, PendingRequest<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly maxPending: number;

  constructor(options: { ttlMs: number; maxEntries: number; maxPending?: number }) {
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries;
    this.maxPending = options.maxPending ?? 24;
  }

  async get(
    key: string,
    run: (signal: AbortSignal) => Promise<T>,
    options: { bypassCache?: boolean; signal?: AbortSignal } = {},
  ): Promise<{ value: T; cached: boolean; coalesced: boolean }> {
    if (options.signal?.aborted) throw options.signal.reason || abortError();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt <= Date.now()) this.cache.delete(key);
    else if (cached && !options.bypassCache) return { value: cached.value, cached: true, coalesced: false };

    let entry = this.pending.get(key);
    const coalesced = Boolean(entry);
    if (!entry) {
      if (this.pending.size >= this.maxPending) throw new ApiError(429, 'SEARCH_BUSY', 'Hệ thống đang xử lý nhiều yêu cầu. Vui lòng thử lại sau.');
      entry = { controller: new AbortController(), consumers: 0, settled: false, promise: undefined as unknown as Promise<T> };
      const created = entry;
      created.promise = Promise.resolve().then(() => run(created.controller.signal)).then((value) => {
        if (!created.controller.signal.aborted) {
          this.cache.delete(key);
          while (this.cache.size >= this.maxEntries) this.cache.delete(this.cache.keys().next().value!);
          this.cache.set(key, { expiresAt: Date.now() + this.ttlMs, value });
        }
        return value;
      }).finally(() => {
        created.settled = true;
        if (this.pending.get(key) === created) this.pending.delete(key);
      });
      this.pending.set(key, created);
    }
    const active = entry;
    active.consumers += 1;
    let onAbort: (() => void) | undefined;
    try {
      const cancelled = new Promise<never>((_, reject) => {
        onAbort = () => reject(options.signal?.reason || abortError());
        options.signal?.addEventListener('abort', onAbort, { once: true });
        if (options.signal?.aborted) onAbort();
      });
      const value = await Promise.race([active.promise, cancelled]);
      return { value, cached: false, coalesced };
    } finally {
      if (onAbort) options.signal?.removeEventListener('abort', onAbort);
      active.consumers -= 1;
      if (active.consumers === 0 && !active.settled) {
        active.controller.abort(abortError('All callers disconnected.'));
        if (this.pending.get(key) === active) this.pending.delete(key);
      }
    }
  }
}

export function createRateLimiter(options: { maxRequests: number; windowMs: number; key?: (req: Request) => string }): RequestHandler {
  const windows = new Map<string, { count: number; endsAt: number }>();
  return (req, res, next) => {
    const now = Date.now();
    if (windows.size > 2000) for (const [key, entry] of windows) if (entry.endsAt <= now) windows.delete(key);
    const key = options.key?.(req) || req.apiIdentity?.uid || req.ip || 'unknown';
    let entry = windows.get(key);
    if (!entry || entry.endsAt <= now) {
      if (windows.size >= 5000) {
        res.status(429).json({ error: 'Too many active clients.' });
        return;
      }
      entry = { count: 0, endsAt: now + options.windowMs };
      windows.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > options.maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.endsAt - now) / 1000))));
      res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: 'Vượt giới hạn yêu cầu. Vui lòng thử lại sau.' });
      return;
    }
    next();
  };
}
