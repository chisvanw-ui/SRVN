import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpLifecycle, SHUTDOWN_IPC_TYPE } from '../httpLifecycle.ts';

const children = new Map<ChildProcess, Promise<{ code: number | null; signal: NodeJS.Signals | null }>>();
const servers: Server[] = [];
afterEach(async () => {
  for (const [child, done] of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await done;
  }
  children.clear();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function childFixture() {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./fixtures/httpLifecycleChild.mjs', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, PORT: '0', NODE_OPTIONS: '', NODE_PATH: '' },
  });
  const messages: Record<string, unknown>[] = [];
  let output = '';
  child.on('message', (value) => { messages.push(value as Record<string, unknown>); });
  child.stdout!.on('data', (value) => { output += value.toString(); });
  child.stderr!.on('data', (value) => { output += value.toString(); });
  const done = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  children.set(child, done);
  const message = (kind: string) => vi.waitFor(() => {
    const found = messages.find((entry) => entry.kind === kind);
    if (!found) throw new Error(`Missing child event ${kind}. ${output}`);
    return found;
  }, { timeout: 3000, interval: 10 });
  const ready = await message('lifecycle-ready');
  const send = (value: unknown) => new Promise<void>((resolve, reject) => child.send(value as object, (error) => error ? reject(error) : resolve()));
  return { child, done, messages, message, send, origin: 'http://127.0.0.1:' + ready.port };
}

describe('Bounded HTTP process shutdown', () => {
  it('drains an exact slow response and closes SSE after a real parent IPC request', async () => {
    const fixture = await childFixture();
    const original = Buffer.from('Không cắt bản gốc đang tải\n\u0000\u0001');
    const events = await fetch(fixture.origin + '/sse');
    const reader = events.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    const response = fetch(fixture.origin + '/slow', { method: 'POST', body: original })
      .then(async (res) => ({ status: res.status, bytes: Buffer.from(await res.arrayBuffer()) }));
    await fixture.message('slow-started');
    await fixture.send({ type: SHUTDOWN_IPC_TYPE, timeoutMs: 2000 });
    expect((await fixture.message('shutdown-observed')).draining).toBe(true);
    expect((await reader.read()).done).toBe(true);
    expect(await response).toEqual({ status: 200, bytes: original });
    expect(await fixture.done).toEqual({ code: 0, signal: null });
    expect(fixture.messages.filter((entry) => entry.kind === 'sse-cleaned')).toHaveLength(1);
  });

  it('rejects a new request on an accepted socket with 503 during drain', async () => {
    const fixture = await childFixture();
    const port = Number(new URL(fixture.origin).port);
    const socket = createConnection({ port, host: '127.0.0.1' });
    let received = '';
    socket.setEncoding('utf8');
    socket.on('data', (value) => { received += value; });
    socket.on('error', () => undefined);
    try {
      await new Promise<void>((resolve) => socket.once('connect', resolve));
      socket.write('POST /slow HTTP/1.1\r\nHost: localhost\r\nContent-Length: 4\r\nConnection: keep-alive\r\n\r\nbody');
      await fixture.message('slow-started');
      await fixture.send({ type: SHUTDOWN_IPC_TYPE, timeoutMs: 2000 });
      await fixture.message('shutdown-observed');
      socket.write('GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
      expect(await fixture.done).toEqual({ code: 0, signal: null });
      await vi.waitFor(() => expect(received).toContain('SERVER_SHUTTING_DOWN'));
      expect(received.match(/HTTP\/1\.1 \d{3}/g)).toEqual(['HTTP/1.1 200', 'HTTP/1.1 503']);
      expect(received).toMatch(/Cache-Control: no-store/i);
      expect(received).toMatch(/Connection: close/i);
    } finally { socket.destroy(); }
  });

  it('bounds a hanging response and repeated IPC does not reset its deadline', async () => {
    const fixture = await childFixture();
    const hanging = await fetch(fixture.origin + '/hang');
    const body = hanging.text().then(() => 'completed', () => 'interrupted');
    await fixture.send({ type: SHUTDOWN_IPC_TYPE, timeoutMs: 350 });
    await fixture.message('shutdown-observed');
    await delay(50);
    await fixture.send({ type: SHUTDOWN_IPC_TYPE, timeoutMs: 20_000 });
    expect(await fixture.done).toEqual({ code: 1, signal: null });
    expect(await body).toBe('interrupted');
  });

  it('ignores unrelated or malformed IPC and drains after its parent disconnects', async () => {
    const fixture = await childFixture();
    await fixture.send({ type: 'unrelated-command', timeoutMs: 1 });
    await fixture.send({ type: SHUTDOWN_IPC_TYPE, timeoutMs: -1 });
    expect((await fetch(fixture.origin + '/api/health')).status).toBe(200);
    fixture.child.disconnect();
    expect(await fixture.done).toEqual({ code: 0, signal: null });
  });

  it('shares one shutdown result and closes an event stream registered after drain began', async () => {
    const lifecycle = new HttpLifecycle();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let accepted!: () => void;
    const arrived = new Promise<void>((resolve) => { accepted = resolve; });
    const cleaned = vi.fn();
    const server = createServer(async (_req, res) => {
      accepted();
      await gate;
      res.setHeader('Content-Type', 'text/event-stream');
      res.write('data: late authentication\n\n');
      lifecycle.trackEventStream(res, cleaned);
    });
    servers.push(server);
    lifecycle.attach(server);
    server.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected loopback test port');
    const response = fetch('http://127.0.0.1:' + address.port);
    await arrived;
    const first = lifecycle.drain(1000);
    expect(lifecycle.drain(20_000)).toBe(first);
    release();
    expect(await (await response).text()).toContain('late authentication');
    expect(await first).toEqual({ forced: false });
    expect(cleaned).toHaveBeenCalledTimes(1);
  });
});
