import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { sha256, MAX_PRIVATE_FILE_BYTES } from '../privateFileStore.ts';
import { SupabasePrivateFileStore } from '../supabasePrivateFileStore.ts';
import { createPrivateFileStore } from '../privateFileStoreFactory.ts';

// These requests use a real Node HTTP transport on loopback only. They exercise
// cancellation and bounded streaming, not hosted Supabase credentials or data.
const config = { url: 'https://abcdefghijklmnopqrst.supabase.co', bucket: 'originals-test',
  secretKey: 'sb_secret_synthetic_test_key_never_a_provider_credential' };
const original = Buffer.from('%PDF-1.7\nSunrise synthetic original bytes\n');
const identity = () => ({ fileId: 'fil_' + sha256(randomUUID()), sizeBytes: original.length, checksumSha256: sha256(original) });
type Fault = 'none' | 'missing' | 'forbidden' | 'quota' | 'corrupt' | 'oversize' | 'truncated' | 'gzip' | 'redirect' | 'stall-headers' | 'stall-body';
let server: Server;
let origin: string;
let objects: Map<string, Buffer>;
let requests: { method: string; path: string; apiKey?: string; authorization?: string; upsert?: string }[];
let publicBucket: boolean;
let metadataFault: 'none' | 'oversize' | 'malformed' | 'wrong-id' | 'stall';
let readFault: Fault;
let uploadFault: 'none' | 'lose-ack' | 'stall' | 'corrupt' | 'quota' | 'fake-success';
let conflictStyle: 'legacy' | 'current';
let closedStalledResponse: Promise<void>;
let notifyClosed: () => void;

function json(response: ServerResponse, status: number, data: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(data));
}
function stall(response: ServerResponse, body = false) {
  response.once('close', notifyClosed);
  if (body) { response.writeHead(200); response.write(original.subarray(0, 1)); }
}
async function handle(request: IncomingMessage, response: ServerResponse) {
  const route = request.url!;
  requests.push({ method: request.method!, path: route, apiKey: request.headers.apikey as string,
    authorization: request.headers.authorization, upsert: request.headers['x-upsert'] as string });
  if (route === '/unexpected-redirect') return json(response, 500, { error: 'must not follow' });
  if (route === `/storage/v1/bucket/${config.bucket}`) {
    if (metadataFault === 'stall') return stall(response);
    if (metadataFault === 'oversize') return response.end('x'.repeat(17 * 1024));
    if (metadataFault === 'malformed') return response.end('not JSON');
    return json(response, 200, { id: metadataFault === 'wrong-id' ? 'another-bucket' : config.bucket, public: publicBucket });
  }
  const key = route.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?/, '');
  if (request.method === 'POST') {
    const chunks = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    if (uploadFault === 'stall') return stall(response);
    if (uploadFault === 'quota') return json(response, 402, { error: config.secretKey });
    if (uploadFault === 'fake-success') return json(response, 200, { Key: key });
    if (objects.has(key)) return conflictStyle === 'legacy'
      ? json(response, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
      : json(response, 409, { code: 'ResourceAlreadyExists' });
    objects.set(key, uploadFault === 'corrupt' ? Buffer.alloc(original.length, 88) : Buffer.concat(chunks));
    if (uploadFault === 'lose-ack') { uploadFault = 'none'; response.destroy(); return; }
    return json(response, 200, { Key: key });
  }
  if (readFault === 'stall-headers') return stall(response);
  if (readFault === 'stall-body') return stall(response, true);
  if (readFault === 'redirect') { response.writeHead(307, { location: '/unexpected-redirect' }); response.end(); return; }
  if (readFault === 'forbidden') return json(response, 403, { error: config.secretKey });
  if (readFault === 'quota') return json(response, 402, { error: config.secretKey });
  if (readFault === 'missing' || !objects.has(key)) return json(response, 404, { code: 'NoSuchKey' });
  const bytes = objects.get(key)!;
  if (readFault === 'corrupt') return response.end(Buffer.alloc(bytes.length, 88));
  if (readFault === 'oversize') { response.write(bytes); response.end(Buffer.alloc(1)); return; }
  if (readFault === 'truncated') return response.end(bytes.subarray(0, bytes.length - 1));
  if (readFault === 'gzip') { response.writeHead(200, { 'content-encoding': 'gzip' }); response.end(gzipSync(bytes)); return; }
  response.writeHead(200, { 'content-length': bytes.length }); response.end(bytes);
}
beforeEach(async () => {
  objects = new Map(); requests = []; publicBucket = false; readFault = 'none'; metadataFault = 'none';
  uploadFault = 'none'; conflictStyle = 'legacy';
  closedStalledResponse = new Promise<void>((resolve) => { notifyClosed = resolve; });
  server = createServer((request, response) => { void handle(request, response).catch(() => response.destroy()); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('Missing fixture port');
  origin = `http://127.0.0.1:${address.port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); });

function store(deadlineMs?: number) {
  const fetcher: typeof fetch = (input, init) => {
    const url = new URL(String(input));
    expect(url.origin).toBe(config.url);
    return fetch(origin + url.pathname, init);
  };
  return new SupabasePrivateFileStore(config, { fetcher, deadlineMs });
}
function objectKey(file: ReturnType<typeof identity>) { return `${config.bucket}/private-files/v1/${file.fileId}.blob`; }

describe('Cloud originals: private REST storage with real HTTP transport', () => {
  it('keeps exact bytes across new store instances and concurrent create-only retries', async () => {
    const file = identity();
    await Promise.all(Array.from({ length: 4 }, () => store().put(file, original)));
    expect(await store().read(file)).toEqual(original);
    expect(objects.size).toBe(1);
    expect(requests.filter((r) => r.method === 'POST').every((r) => r.upsert === 'false')).toBe(true);
    expect(requests.every((r) => r.apiKey === config.secretKey && r.authorization === undefined)).toBe(true);
    expect(requests.every((r) => ['POST', 'GET'].includes(r.method))).toBe(true);
  });
  it.each(['legacy', 'current'] as const)('refuses different bytes at an existing key (%s conflict) without overwriting or deleting', async (style) => {
    const file = identity(); await store().put(file, original); conflictStyle = style;
    const changed = Buffer.alloc(original.length, 65);
    await expect(store().put({ ...file, checksumSha256: sha256(changed) }, changed)).rejects.toMatchObject({ code: 'FILE_INTEGRITY_ERROR' });
    expect(objects.get(objectKey(file))).toEqual(original);
    expect(requests.some((r) => ['PUT', 'PATCH', 'DELETE'].includes(r.method))).toBe(false);
  });
  it('recovers the same original on retry after the upload was saved but its ACK was lost', async () => {
    const file = identity(); uploadFault = 'lose-ack';
    await expect(store().put(file, original)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    expect(objects.get(objectKey(file))).toEqual(original);
    await store().put(file, original);
    expect(objects.size).toBe(1);
    expect(await store().read(file)).toEqual(original);
  });
  it.each(['corrupt', 'fake-success'] as const)('does not ACK a provider %s response until original bytes are verified', async (fault) => {
    const file = identity(); uploadFault = fault;
    await expect(store().put(file, original)).rejects.toMatchObject({ code: fault === 'corrupt' ? 'FILE_INTEGRITY_ERROR' : 'ORIGINAL_FILE_MISSING' });
    expect(requests.some((r) => r.method === 'DELETE')).toBe(false);
  });
  it('fails before object access when the bucket is public, including after a previous successful operation', async () => {
    const file = identity(); await store().put(file, original); publicBucket = true; requests = [];
    await expect(store().read(file)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    await expect(store().put(identity(), original)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    expect(requests.every((r) => r.path.includes('/bucket/'))).toBe(true);
  });
  it.each(['oversize', 'malformed', 'wrong-id'] as const)('rejects %s bucket metadata before uploading', async (fault) => {
    metadataFault = fault;
    await expect(store().put(identity(), original)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    expect(objects.size).toBe(0);
  });
  it.each(['corrupt', 'oversize', 'truncated', 'gzip'] as const)('rejects %s original bodies', async (fault) => {
    const file = identity(); await store().put(file, original); readFault = fault;
    await expect(store().read(file)).rejects.toMatchObject({ code: 'FILE_INTEGRITY_ERROR' });
  });
  it('reports a missing original and does not follow redirects with the secret key', async () => {
    const file = identity();
    await expect(store().read(file)).rejects.toMatchObject({ code: 'ORIGINAL_FILE_MISSING' });
    readFault = 'redirect';
    await expect(store().read(file)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    expect(requests.some((r) => r.path === '/unexpected-redirect')).toBe(false);
  });
  it.each(['forbidden', 'quota'] as const)('redacts provider details on %s and does not retry automatically', async (fault) => {
    const file = identity(); readFault = fault;
    const result = await store().read(file).catch((error) => error);
    expect(result.code).toBe('FILE_STORAGE_UNAVAILABLE');
    expect(String(result)).not.toContain(config.secretKey);
    expect(String(result)).not.toContain(config.url);
    expect(requests).toHaveLength(2);
  });
  it.each(['metadata', 'upload', 'read-headers', 'read-body'] as const)('aborts the actual HTTP request when %s stalls', async (phase) => {
    const file = identity(); objects.set(objectKey(file), original);
    if (phase === 'metadata') metadataFault = 'stall';
    if (phase === 'upload') { uploadFault = 'stall'; objects.clear(); }
    if (phase === 'read-headers') readFault = 'stall-headers';
    if (phase === 'read-body') readFault = 'stall-body';
    const started = performance.now();
    const operation = phase === 'upload' ? store(150).put(file, original) : store(150).read(file);
    await expect(operation).rejects.toMatchObject({ code: 'FILE_STORAGE_TIMEOUT' });
    await Promise.race([closedStalledResponse, new Promise((_, reject) => setTimeout(() => reject(new Error('HTTP transport stayed open after timeout')), 1000))]);
    expect(performance.now() - started).toBeLessThan(1500);
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(phase === 'upload' ? 1 : 0);
  });
  it('refuses invalid identity or payload before making a provider request', async () => {
    for (const file of [ { ...identity(), fileId: '../file' }, { ...identity(), sizeBytes: MAX_PRIVATE_FILE_BYTES + 1 },
      { ...identity(), checksumSha256: 'invalid' } ]) {
      await expect(store().read(file)).rejects.toMatchObject({ code: 'INVALID_FILE' });
    }
    await expect(store().put(identity(), Buffer.from('different'))).rejects.toMatchObject({ code: 'INVALID_FILE' });
    expect(requests).toHaveLength(0);
  });
  it('selects an explicit cloud provider without requiring a disk and refuses an invalid configuration', () => {
    expect(createPrivateFileStore({ SRVN_FILES_PROVIDER: 'supabase', SUPABASE_URL: config.url,
      SUPABASE_SECRET_KEY: config.secretKey, SRVN_FILES_BUCKET: config.bucket })).toBeInstanceOf(SupabasePrivateFileStore);
    expect(() => createPrivateFileStore({ SRVN_FILES_PROVIDER: 's3' })).toThrow(/SRVN_FILES_PROVIDER/);
    for (const url of [config.url + '/', config.url + '/path', config.url + '\n', 'http://127.0.0.1', config.url + '.attacker.test']) {
      expect(() => new SupabasePrivateFileStore({ ...config, url })).toThrow(/SUPABASE_URL/);
    }
    expect(() => new SupabasePrivateFileStore({ ...config, secretKey: 'sb_publishable_not_a_server_key' })).toThrow(/SUPABASE_SECRET_KEY/);
    expect(() => new SupabasePrivateFileStore({ ...config, secretKey: config.secretKey + '\n' })).toThrow(/SUPABASE_SECRET_KEY/);
    expect(() => new SupabasePrivateFileStore({ ...config, bucket: config.bucket + '\n' })).toThrow(/SRVN_FILES_BUCKET/);
  });
});
