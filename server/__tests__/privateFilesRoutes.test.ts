import express from 'express';
import type { Server } from 'node:http';
import { createConnection, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPrivateFilesRouter } from '../privateFilesRoutes.ts';
import type { PrivateFilesService } from '../privateFilesService.ts';
import type { ApiIdentity } from '../firebaseAuth.ts';
import { sha256 } from '../privateFileStore.ts';
import { ApiError } from '../requestControl.ts';

const body = Buffer.from('Original test document\nTệp gốc.');
const receipt = { fileId: 'fil_' + 'a'.repeat(64), fileName: 'Báo giá.txt', mimeType: 'text/plain', sizeBytes: body.length,
  checksumSha256: sha256(body), uploadedAt: '2026-12-29T00:00:00.000Z' };
const stub = {
  uploadChat: vi.fn(async (_actor, _metadata, _bytes) => ({ ok: true, file: receipt })),
  uploadDocument: vi.fn(async (_actor, _metadata, _bytes) => ({ ok: true, file: receipt })),
  copyToVault: vi.fn(async (_actor, _input) => ({ ok: true, file: receipt })),
  downloadChat: vi.fn(async (_actor, _input) => ({ file: receipt, bytes: body })),
  downloadDocument: vi.fn(async (_actor, _id, _version) => ({ file: receipt, bytes: body })),
};
const identity = { uid: 'tester', role: 'sales_executive', departmentId: 'sales' } as ApiIdentity;
let server: Server;
let origin: string;
beforeAll(async () => {
  const app = express();
  app.use((req, _res, next) => { if (req.get('X-Test-Identity') === 'present') req.apiIdentity = identity; next(); });
  app.use('/api/files', createPrivateFilesRouter(stub as unknown as PrivateFilesService));
  server = app.listen(0, '127.0.0.1'); await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No test listener');
  origin = 'http://127.0.0.1:' + address.port;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
const headers = (input: unknown = {}) => ({ 'X-Test-Identity': 'present', 'Content-Type': 'application/octet-stream',
  'X-Sunrise-File-Metadata': Buffer.from(JSON.stringify(input), 'utf8').toString('base64url') });

describe('File HTTP transport', () => {
  it('passes untouched binary bytes and Unicode metadata to the authenticated service', async () => {
    const metadata = { operationId: 'test', fileName: 'Báo giá.txt' };
    const response = await fetch(origin + '/api/files/documents', { method: 'POST', headers: headers(metadata), body });
    expect(response.status).toBe(200);
    expect(stub.uploadDocument).toHaveBeenLastCalledWith(identity, metadata, body);
  });
  it('never exposes an object ID download route or accepts missing authentication', async () => {
    const denied = await fetch(origin + '/api/files/documents/doc1/versions/1');
    expect(denied.status).toBe(401);
    const idOnly = await fetch(origin + '/api/files/' + receipt.fileId, { headers: { 'X-Test-Identity': 'present' } });
    expect(idOnly.status).toBe(404);
  });
  it('returns original bytes with private cache policy, attachment disposition and verified checksum', async () => {
    const response = await fetch(origin + '/api/files/documents/doc1/versions/1', { headers: { 'X-Test-Identity': 'present' } });
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(body);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vary')).toContain('Authorization');
    expect(response.headers.get('content-disposition')).toContain("filename*=UTF-8''B%C3%A1o%20gi%C3%A1.txt");
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-checksum-sha256')).toBe(receipt.checksumSha256);
    expect(stub.downloadDocument).toHaveBeenLastCalledWith(identity, 'doc1', '1');
  });
  it('rejects missing, excessive or invalid metadata and compressed or oversized uploads', async () => {
    const baseline = stub.uploadChat.mock.calls.length;
    for (const metadata of ['', 'a'.repeat(8193), '!!!', Buffer.from('invalid JSON').toString('base64url')]) {
      const response = await fetch(origin + '/api/files/chat', { method: 'POST', headers: { ...headers(), 'X-Sunrise-File-Metadata': metadata }, body });
      expect(response.status).toBe(400);
    }
    const compressed = await fetch(origin + '/api/files/chat', { method: 'POST', headers: { ...headers(), 'Content-Encoding': 'gzip' }, body });
    expect(compressed.status).toBe(415);
    const excessive = await fetch(origin + '/api/files/chat', { method: 'POST', headers: headers(), body: Buffer.alloc(10 * 1024 * 1024 + 1) });
    expect(excessive.status).toBe(413);
    expect(stub.uploadChat.mock.calls).toHaveLength(baseline);
  });
  it('keeps disk/provider errors as failures and never downloads placeholder content', async () => {
    stub.downloadChat.mockRejectedValueOnce(new ApiError(503, 'ORIGINAL_FILE_MISSING', 'Original unavailable'));
    const response = await fetch(origin + '/api/files/chat/general/messages/message1/attachments/attachment1', { headers: { 'X-Test-Identity': 'present' } });
    expect(response.status).toBe(503);
    expect(response.headers.get('content-disposition')).toBeNull();
    expect(await response.json()).toMatchObject({ ok: false, code: 'ORIGINAL_FILE_MISSING' });
  });
  it('limits concurrent upload bodies and backend operations to two slots', async () => {
    let release: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let started = 0;
    stub.uploadChat.mockImplementation(async () => { started += 1; await gate; return { ok: true, file: receipt }; });
    const one = fetch(origin + '/api/files/chat', { method: 'POST', headers: headers(), body });
    const two = fetch(origin + '/api/files/chat', { method: 'POST', headers: headers(), body });
    await vi.waitFor(() => expect(started).toBe(2));
    const third = await fetch(origin + '/api/files/chat', { method: 'POST', headers: headers(), body });
    expect(third.status).toBe(429);
    expect((await third.json()).code).toBe('FILE_UPLOAD_BUSY');
    release!();
    expect((await one).status).toBe(200); expect((await two).status).toBe(200);
  });

  it('retains download slots until slow clients finish or close their response streams', async () => {
    const large = Buffer.alloc(10 * 1024 * 1024, 65);
    const baseline = stub.downloadChat.mock.calls.length;
    stub.downloadChat.mockImplementation(async () => ({ file: { ...receipt, sizeBytes: large.length }, bytes: large }));
    const sockets: Socket[] = [];
    try {
      const port = Number(new URL(origin).port);
      for (let index = 0; index < 6; index += 1) {
        const socket = createConnection({ port, host: '127.0.0.1' }); sockets.push(socket);
        socket.on('error', () => undefined);
        await new Promise<void>((resolve) => socket.once('connect', resolve));
        socket.pause();
        socket.write('GET /api/files/chat/general/messages/message1/attachments/attachment1 HTTP/1.1\r\nHost: localhost\r\nX-Test-Identity: present\r\nConnection: close\r\n\r\n');
      }
      await vi.waitFor(() => expect(stub.downloadChat.mock.calls.length).toBe(baseline + 6));
      const response = await fetch(origin + '/api/files/chat/general/messages/message1/attachments/attachment1', { headers: { 'X-Test-Identity': 'present' } });
      expect(response.status).toBe(429);
      expect((await response.json()).code).toBe('FILE_DOWNLOAD_BUSY');
    } finally { for (const socket of sockets) socket.destroy(); }
  });

  it('expires stalled download connections so all six slots cannot remain occupied indefinitely', async () => {
    const large = Buffer.alloc(10 * 1024 * 1024, 65);
    let started = 0;
    let closed = 0;
    const app = express();
    app.use((req, res, next) => {
      req.apiIdentity = identity;
      if (req.path.includes('/chat/')) res.once('close', () => { closed += 1; });
      next();
    });
    app.use('/api/files', createPrivateFilesRouter({
      downloadChat: async () => { started += 1; return { file: { ...receipt, sizeBytes: large.length, checksumSha256: sha256(large) }, bytes: large }; },
      downloadDocument: async () => ({ file: receipt, bytes: body }),
    } as unknown as PrivateFilesService, { downloadTimeoutMs: 500 }));
    const isolated = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => isolated.once('listening', resolve));
    const address = isolated.address();
    if (!address || typeof address === 'string') throw new Error('No test listener');
    const sockets: Socket[] = [];
    try {
      for (let index = 0; index < 6; index += 1) {
        const socket = createConnection({ port: address.port, host: '127.0.0.1' }); sockets.push(socket);
        socket.on('error', () => undefined);
        await new Promise<void>((resolve) => socket.once('connect', resolve));
        socket.pause();
        socket.write('GET /api/files/chat/general/messages/m/attachments/a HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
      }
      await vi.waitFor(() => expect(started).toBe(6));
      const url = 'http://127.0.0.1:' + address.port + '/api/files/documents/doc1/versions/1';
      expect((await fetch(url)).status).toBe(429);
      await vi.waitFor(() => expect(closed).toBe(6), { timeout: 2500 });
      const healthy = await fetch(url);
      expect(healthy.status).toBe(200);
      expect(Buffer.from(await healthy.arrayBuffer())).toEqual(body);
    } finally {
      for (const socket of sockets) socket.destroy();
      isolated.closeAllConnections();
      await new Promise<void>((resolve) => isolated.close(() => resolve()));
    }
  });
});
