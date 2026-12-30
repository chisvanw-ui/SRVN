#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPrivateFileStorageConfig } from '../server/privateFileStorageConfig.mjs';

// Storage REST contract: https://supabase.com/docs/reference/self-hosting-storage/start
// Error codes: https://supabase.com/docs/guides/storage/debugging/error-codes
// Only GET bucket metadata and create-only POST /bucket are supported here.
export const BUCKET_FILE_SIZE_LIMIT = 10 * 1024 * 1024;
export const BUCKET_ALLOWED_MIME_TYPES = Object.freeze(['application/octet-stream']);
const RESPONSE_LIMIT_BYTES = 16 * 1024;
const MAX_DEADLINE_MS = 25_000;

const messages = Object.freeze({
  INVALID_ARGUMENTS: 'Use --check (default), or --apply --project <20-character-project-ref>. Do not pass credentials as arguments.',
  STORAGE_CONFIGURATION_INVALID: 'Configure SRVN_FILES_PROVIDER=supabase, SUPABASE_URL, SUPABASE_SECRET_KEY and SRVN_FILES_BUCKET in the server environment.',
  PROJECT_CONFIRMATION_REQUIRED: 'Creating a bucket requires --project matching the configured Supabase project.',
  PROJECT_MISMATCH: 'The confirmed project does not match the configured Supabase project. No request was sent.',
  STORAGE_RESPONSE_INVALID: 'Storage returned an invalid or oversized response. No automatic retry or repair was attempted.',
  STORAGE_REQUEST_FAILED: 'Storage could not confirm the requested bucket. Check provider access and status; no automatic retry was attempted.',
  BUCKET_CONFIGURATION_MISMATCH: 'The existing bucket must have the exact configured ID/name, be private, and allow only application/octet-stream files up to 10485760 bytes. It was not modified.',
  BUCKET_CREATION_UNCONFIRMED: 'A create request was sent but the resulting bucket was not confirmed. Run the default read-only check before deciding the next action.',
  STORAGE_TIMEOUT: 'Storage exceeded the deadline. Run the default read-only check before deciding the next action; no automatic retry was attempted.',
});

export class CloudStorageProvisionError extends Error {
  constructor(code) {
    super(messages[code] || messages.STORAGE_REQUEST_FAILED);
    this.name = 'CloudStorageProvisionError';
    this.code = Object.hasOwn(messages, code) ? code : 'STORAGE_REQUEST_FAILED';
    this.writeAttempted = false;
  }
}
function fail(code) { throw new CloudStorageProvisionError(code); }

export function parseProvisionArguments(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help: true, apply: false };
  let mode;
  let expectedProject;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--check' || argument === '--apply') {
      if (mode !== undefined) fail('INVALID_ARGUMENTS');
      mode = argument;
    } else if (argument === '--project') {
      if (expectedProject !== undefined || !/^[a-z0-9]{20}$/.test(argv[index + 1] || '')) fail('INVALID_ARGUMENTS');
      expectedProject = argv[++index];
    } else fail('INVALID_ARGUMENTS');
  }
  if (mode === '--apply' && !expectedProject) fail('PROJECT_CONFIRMATION_REQUIRED');
  return { help: false, apply: mode === '--apply', expectedProject };
}

async function responseJson(response, signal) {
  signal.throwIfAborted();
  const encoding = response.headers.get('content-encoding');
  const length = response.headers.get('content-length');
  if (response.redirected || (encoding && encoding !== 'identity')
    || (length !== null && (!/^\d+$/.test(length) || Number(length) > RESPONSE_LIMIT_BYTES))
    || !response.body) fail('STORAGE_RESPONSE_INVALID');
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const item = await reader.read();
      signal.throwIfAborted();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > RESPONSE_LIMIT_BYTES) fail('STORAGE_RESPONSE_INVALID');
      parts.push(Buffer.from(item.value));
    }
    if (length !== null && Number(length) !== size) fail('STORAGE_RESPONSE_INVALID');
    let data;
    try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts, size))); }
    catch { fail('STORAGE_RESPONSE_INVALID'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail('STORAGE_RESPONSE_INVALID');
    return data;
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

function isProviderError(status, body, expectedStatus, codes, legacyError) {
  const matchesCode = codes.includes(body.code) || codes.includes(body.error)
    || (body.code === undefined && body.error === legacyError);
  const bodyStatus = body.statusCode === undefined ? null : String(body.statusCode);
  return matchesCode && ((status === expectedStatus && (bodyStatus === null || bodyStatus === String(expectedStatus)))
    || (status === 400 && bodyStatus === String(expectedStatus)));
}

function verifyBucket(bucket, expected) {
  if (bucket.id !== expected || bucket.name !== expected || bucket.public !== false
    || (bucket.type !== undefined && bucket.type !== 'STANDARD')
    || bucket.file_size_limit !== BUCKET_FILE_SIZE_LIMIT
    || !Array.isArray(bucket.allowed_mime_types) || bucket.allowed_mime_types.length !== 1
    || bucket.allowed_mime_types[0] !== BUCKET_ALLOWED_MIME_TYPES[0]) fail('BUCKET_CONFIGURATION_MISMATCH');
}

/** Server-admin tool. Merely importing this module performs no network or writes.
 * apply defaults to false; a create requires an independent project confirmation.
 * A timeout/transport error never causes a second POST, an update or a delete.
 */
export async function provisionCloudStorage({ env = process.env, apply = false, expectedProject,
  fetcher = globalThis.fetch, deadlineMs = MAX_DEADLINE_MS } = {}) {
  let config;
  try { config = readPrivateFileStorageConfig(env); }
  catch { fail('STORAGE_CONFIGURATION_INVALID'); }
  if (config.provider !== 'supabase') fail('STORAGE_CONFIGURATION_INVALID');
  if (typeof apply !== 'boolean' || typeof fetcher !== 'function'
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > MAX_DEADLINE_MS) fail('INVALID_ARGUMENTS');
  const project = new URL(config.url).hostname.split('.')[0];
  if (apply && !expectedProject) fail('PROJECT_CONFIRMATION_REQUIRED');
  if (expectedProject !== undefined && expectedProject !== project) fail('PROJECT_MISMATCH');
  const controller = new AbortController();
  let writeAttempted = false;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new CloudStorageProvisionError('STORAGE_TIMEOUT')); }, deadlineMs);
  });
  const request = async (route, method = 'GET', body) => {
    controller.signal.throwIfAborted();
    const response = await fetcher(`${config.url}/storage/v1/${route}`, {
      method, redirect: 'error', signal: controller.signal,
      headers: { apikey: config.secretKey, accept: 'application/json', 'accept-encoding': 'identity',
        ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    controller.signal.throwIfAborted();
    return { status: response.status, ok: response.ok, body: await responseJson(response, controller.signal) };
  };
  const readBucket = async () => {
    const result = await request(`bucket/${config.bucket}`);
    if (result.ok) { verifyBucket(result.body, config.bucket); return true; }
    if (isProviderError(result.status, result.body, 404, ['NoSuchBucket'], 'Bucket not found')) return false;
    fail('STORAGE_REQUEST_FAILED');
  };
  const report = (status, action) => ({ status, action, project, bucket: config.bucket,
    writeAttempted, public: false, fileSizeLimit: BUCKET_FILE_SIZE_LIMIT,
    allowedMimeTypes: [...BUCKET_ALLOWED_MIME_TYPES] });
  try {
    return await Promise.race([timeout, (async () => {
      if (await readBucket()) return report('READY', 'unchanged');
      if (!apply) return report('MISSING', 'read-only');
      controller.signal.throwIfAborted();
      writeAttempted = true;
      const created = await request('bucket', 'POST', { id: config.bucket, name: config.bucket, public: false,
        file_size_limit: BUCKET_FILE_SIZE_LIMIT, allowed_mime_types: [...BUCKET_ALLOWED_MIME_TYPES] });
      const conflict = isProviderError(created.status, created.body, 409,
        ['BucketAlreadyExists', 'ResourceAlreadyExists'], 'Duplicate');
      if (!created.ok && !conflict) fail('BUCKET_CREATION_UNCONFIRMED');
      if (created.ok && created.body.name !== config.bucket) fail('BUCKET_CREATION_UNCONFIRMED');
      if (!await readBucket()) fail('BUCKET_CREATION_UNCONFIRMED');
      controller.signal.throwIfAborted();
      return report('READY', conflict ? 'verified-after-conflict' : 'created');
    })()]);
  } catch (error) {
    const safe = controller.signal.aborted ? new CloudStorageProvisionError('STORAGE_TIMEOUT')
      : error instanceof CloudStorageProvisionError ? error
        : new CloudStorageProvisionError(writeAttempted ? 'BUCKET_CREATION_UNCONFIRMED' : 'STORAGE_REQUEST_FAILED');
    safe.writeAttempted = writeAttempted;
    throw safe;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function main() {
  try {
    const options = parseProvisionArguments(process.argv.slice(2));
    if (options.help) {
      console.log('Usage: node scripts/provision-cloud-storage.mjs [--check] [--project <project-ref>]\n'
        + 'Create only if missing: node scripts/provision-cloud-storage.mjs --apply --project <project-ref>\n'
        + 'Reads server environment settings; never pass keys in arguments. Existing buckets are checked and never modified.');
      return;
    }
    const result = await provisionCloudStorage(options);
    console.log(JSON.stringify(result));
    process.exitCode = result.status === 'READY' ? 0 : 2;
  } catch (error) {
    const safe = error instanceof CloudStorageProvisionError ? error : new CloudStorageProvisionError('STORAGE_REQUEST_FAILED');
    console.error(JSON.stringify({ status: 'FAILED', code: safe.code, message: safe.message, writeAttempted: safe.writeAttempted }));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) void main();
