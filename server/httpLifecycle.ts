import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

export const HTTP_DRAIN_TIMEOUT_MS = 20_000;
export const SHUTDOWN_IPC_TYPE = 'srvn:shutdown';

export interface HttpDrainResult { forced: boolean; }

/** Stops HTTP admission and waits for existing responses, not detached background
 * work. The parent retains a separate force-kill deadline if this event loop hangs. */
export class HttpLifecycle {
  private server?: Server;
  private readonly sockets = new Set<Socket>();
  private readonly streams = new Map<ServerResponse, () => void>();
  private shutdown?: Promise<HttpDrainResult>;
  private draining = false;

  get isDraining(): boolean { return this.draining; }

  readonly middleware = (_req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (!this.draining) { next(); return; }
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Connection', 'close');
    res.setHeader('Retry-After', '5');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, status: 'draining', service: 'sunrise-business-os',
      code: 'SERVER_SHUTTING_DOWN', error: 'Máy chủ đang khởi động lại. Vui lòng thử lại sau ít giây.' }));
  };

  attach(server: Server): void {
    if (this.server) throw new Error('HTTP lifecycle is already attached.');
    this.server = server;
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    });
    server.on('request', (_req, response) => {
      response.once('finish', () => {
        // A response with keep-alive headers already sent (notably SSE) may
        // become idle only after close() took its initial idle-socket snapshot.
        if (this.draining) server.closeIdleConnections();
      });
    });
  }

  trackEventStream(response: ServerResponse, cleanup: () => void): void {
    const forget = () => this.streams.delete(response);
    const close = () => {
      forget();
      try { cleanup(); }
      catch { response.destroy(); return; }
      if (!response.destroyed && !response.writableEnded) response.end();
    };
    response.once('finish', forget);
    response.once('close', forget);
    // Authentication may have begun before shutdown and completed after it.
    if (this.draining) close();
    else if (!response.destroyed && !response.writableEnded) this.streams.set(response, close);
  }

  drain(timeoutMs = HTTP_DRAIN_TIMEOUT_MS): Promise<HttpDrainResult> {
    if (this.shutdown) return this.shutdown;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > HTTP_DRAIN_TIMEOUT_MS) {
      throw new Error('Invalid HTTP drain deadline.');
    }
    this.draining = true;
    let resolve!: (result: HttpDrainResult) => void;
    this.shutdown = new Promise((done) => { resolve = done; });
    let completed = false;
    let forced = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = () => {
      if (completed) return;
      completed = true;
      clearTimeout(timer);
      resolve({ forced });
    };
    const server = this.server;
    if (!server) { finish(); return this.shutdown; }
    timer = setTimeout(() => {
      forced = true;
      server.closeAllConnections();
      // Also bound connections upgraded outside normal HTTP handling.
      for (const socket of this.sockets) socket.destroy();
      finish();
    }, timeoutMs);
    timer.unref();
    // Node 24 closes idle keep-alive sockets here and waits for active responses.
    // The middleware rejects any request already queued on an existing socket.
    server.close(finish);
    for (const close of [...this.streams.values()]) close();
    return this.shutdown;
  }
}

/** IPC is available only to the process parent; no HTTP shutdown endpoint exists.
 * SIGTERM handlers help POSIX deployments. Windows child.kill('SIGTERM') is
 * forceful, so the Windows supervisor must send IPC before its kill fallback. */
export function installProcessShutdown(lifecycle: HttpLifecycle): () => void {
  let requested = false;
  const shutdown = (timeoutMs = HTTP_DRAIN_TIMEOUT_MS) => {
    if (requested) return;
    requested = true;
    void lifecycle.drain(timeoutMs).then(
      ({ forced }) => process.exit(forced ? 1 : 0),
      () => process.exit(1),
    );
  };
  const onSignal = () => shutdown();
  const onMessage = (message: unknown) => {
    if (!message || typeof message !== 'object') return;
    const input = message as Record<string, unknown>;
    if (input.type !== SHUTDOWN_IPC_TYPE) return;
    if (input.timeoutMs !== undefined && (!Number.isSafeInteger(input.timeoutMs)
      || Number(input.timeoutMs) < 1 || Number(input.timeoutMs) > HTTP_DRAIN_TIMEOUT_MS)) return;
    shutdown(input.timeoutMs === undefined ? HTTP_DRAIN_TIMEOUT_MS : Number(input.timeoutMs));
  };
  process.on('message', onMessage);
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  process.on('disconnect', onSignal);
  return () => {
    process.off('message', onMessage);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    process.off('disconnect', onSignal);
  };
}
