import { test } from 'vitest';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BUCKET_FILE_SIZE_LIMIT, parseProvisionArguments, provisionCloudStorage } from '../provision-cloud-storage.mjs';

const project = 'abcdefghijklmnopqrst';
const env = { SRVN_FILES_PROVIDER: 'supabase', SUPABASE_URL: `https://${project}.supabase.co`,
  SUPABASE_SECRET_KEY: 'sb_secret_fixture_only_not_an_actual_provider_key', SRVN_FILES_BUCKET: 'srvn-originals' };
const bucket = { id: env.SRVN_FILES_BUCKET, name: env.SRVN_FILES_BUCKET, public: false,
  file_size_limit: BUCKET_FILE_SIZE_LIMIT, allowed_mime_types: ['application/octet-stream'], type: 'STANDARD' };
const missing = () => Response.json({ code: 'NoSuchBucket', statusCode: '404' }, { status: 400 });
const ready = () => Response.json(bucket);
function transport(responses) {
  const requests = [];
  return { requests, fetcher: async (url, options) => {
    requests.push({ url, ...options });
    assert.ok(responses.length, 'Unexpected extra provider request');
    const next = responses.shift();
    return typeof next === 'function' ? next(url, options) : next;
  } };
}

test('importing the tool and requesting help do not contact a provider', () => {
  const url = new URL('../provision-cloud-storage.mjs', import.meta.url);
  const source = `globalThis.fetch = () => { throw new Error('Network must not run on import'); }; await import(${JSON.stringify(url.href)});`;
  execFileSync(process.execPath, ['--input-type=module', '-e', source], { env: {}, timeout: 5000 });
  const help = execFileSync(process.execPath, [fileURLToPath(url), '--help'], { env: {}, timeout: 5000, encoding: 'utf8' });
  assert.match(help, /Existing buckets are checked and never modified/);
});

test('argument parsing defaults to read-only and requires explicit matching-project intent for apply', () => {
  assert.deepEqual(parseProvisionArguments([]), { help: false, apply: false, expectedProject: undefined });
  assert.equal(parseProvisionArguments(['--apply', '--project', project]).apply, true);
  assert.throws(() => parseProvisionArguments(['--apply']), { code: 'PROJECT_CONFIRMATION_REQUIRED' });
  for (const args of [['--apply', '--check'], ['--check', '--check'], ['--project'], ['--project', project, '--project', project], ['--secret', env.SUPABASE_SECRET_KEY]]) {
    assert.throws(() => parseProvisionArguments(args), { code: 'INVALID_ARGUMENTS' });
  }
});

test('invalid provider configuration and a mismatched project fail before any HTTP request', async () => {
  const calls = transport([]);
  for (const settings of [{ ...env, SRVN_FILES_PROVIDER: 'disk' }, { ...env, SUPABASE_URL: 'http://localhost:9999' }, { ...env, SUPABASE_SECRET_KEY: 'sb_publishable_not_a_secret' }]) {
    await assert.rejects(provisionCloudStorage({ env: settings, fetcher: calls.fetcher }), { code: 'STORAGE_CONFIGURATION_INVALID' });
  }
  await assert.rejects(provisionCloudStorage({ env, apply: true, fetcher: calls.fetcher }), { code: 'PROJECT_CONFIRMATION_REQUIRED' });
  await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: 'zzzzzzzzzzzzzzzzzzzz', fetcher: calls.fetcher }), { code: 'PROJECT_MISMATCH' });
  assert.equal(calls.requests.length, 0);
});

test('read-only checks report an absent bucket without sending a create request', async () => {
  const calls = transport([missing()]);
  const result = await provisionCloudStorage({ env, fetcher: calls.fetcher });
  assert.equal(result.status, 'MISSING');
  assert.equal(result.writeAttempted, false);
  assert.deepEqual(calls.requests.map((request) => request.method), ['GET']);
});

test('an existing valid bucket is unchanged even with apply enabled', async () => {
  const calls = transport([ready()]);
  const result = await provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher });
  assert.equal(result.action, 'unchanged');
  assert.equal(result.writeAttempted, false);
  assert.equal(calls.requests.length, 1);
});

test('apply uses the Storage HTTP API, exact private limits and a read-back before reporting created', async () => {
  const seen = [];
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    seen.push({ method: request.method, path: request.url, headers: request.headers,
      body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined });
    const index = seen.length;
    response.writeHead(index === 1 ? 400 : 200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(index === 1 ? { statusCode: '404', code: 'NoSuchBucket' } : index === 2 ? { name: bucket.name } : bucket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const fetcher = (url, options) => {
      assert.equal(new URL(url).origin, env.SUPABASE_URL);
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      // Test transport alone remaps the validated provider origin to loopback.
      return fetch(origin + new URL(url).pathname, options);
    };
    const result = await provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher });
    assert.equal(result.action, 'created');
    assert.equal(result.writeAttempted, true);
    assert.deepEqual(seen.map(({ method, path }) => [method, path]), [
      ['GET', '/storage/v1/bucket/srvn-originals'], ['POST', '/storage/v1/bucket'], ['GET', '/storage/v1/bucket/srvn-originals'],
    ]);
    assert.deepEqual(seen[1].body, { id: bucket.id, name: bucket.name, public: false,
      file_size_limit: 10485760, allowed_mime_types: ['application/octet-stream'] });
    for (const request of seen) {
      assert.equal(request.headers.apikey, env.SUPABASE_SECRET_KEY);
      assert.equal(request.headers.authorization, undefined);
    }
    assert.ok(!JSON.stringify(result).includes(env.SUPABASE_SECRET_KEY));
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('both documented and legacy not-found shapes can be checked without mutating', async () => {
  for (const response of [Response.json({ code: 'NoSuchBucket' }, { status: 404 }),
    Response.json({ statusCode: '404', error: 'Bucket not found' }, { status: 400 })]) {
    const calls = transport([response]);
    assert.equal((await provisionCloudStorage({ env, fetcher: calls.fetcher })).status, 'MISSING');
    assert.equal(calls.requests.length, 1);
  }
});

test('auth, tenant, quota, server errors and a generic 404 never trigger POST', async () => {
  for (const [status, body] of [[401, { code: 'InvalidJWT' }], [403, { code: 'AccessDenied' }],
    [404, { code: 'TenantNotFound' }], [402, { error: 'Quota exceeded' }], [500, { code: 'InternalError' }],
    [404, { statusCode: '404' }], [400, { statusCode: '403', code: 'NoSuchBucket' }]]) {
    const calls = transport([Response.json(body, { status })]);
    await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher }), { code: 'STORAGE_REQUEST_FAILED', writeAttempted: false });
    assert.deepEqual(calls.requests.map((request) => request.method), ['GET']);
  }
});

test('an existing public bucket or wrong ID, name, size or MIME restriction is never repaired', async () => {
  for (const override of [{ public: true }, { id: 'another-bucket' }, { name: 'another-bucket' }, { type: 'ANALYTICS' },
    { file_size_limit: null }, { file_size_limit: BUCKET_FILE_SIZE_LIMIT + 1 }, { file_size_limit: BUCKET_FILE_SIZE_LIMIT - 1 },
    { allowed_mime_types: null }, { allowed_mime_types: ['*/*'] }, { allowed_mime_types: ['application/octet-stream', 'application/pdf'] }]) {
    const calls = transport([Response.json({ ...bucket, ...override })]);
    await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher }), { code: 'BUCKET_CONFIGURATION_MISMATCH', writeAttempted: false });
    assert.equal(calls.requests.length, 1);
  }
});

test('create conflicts require re-reading and validating the bucket without another POST', async () => {
  for (const response of [Response.json({ code: 'BucketAlreadyExists' }, { status: 409 }),
    Response.json({ code: 'BucketAlreadyExists', statusCode: '409' }, { status: 400 })]) {
    const calls = transport([missing(), response, ready()]);
    const result = await provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher });
    assert.equal(result.action, 'verified-after-conflict');
    assert.deepEqual(calls.requests.map((request) => request.method), ['GET', 'POST', 'GET']);
  }
});

test('an upload ACK or create conflict does not certify wrong post-create bucket settings', async () => {
  const calls = transport([missing(), Response.json({ name: bucket.name }), Response.json({ ...bucket, public: true })]);
  await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher }), { code: 'BUCKET_CONFIGURATION_MISMATCH', writeAttempted: true });
  assert.deepEqual(calls.requests.map((request) => request.method), ['GET', 'POST', 'GET']);
});

test('ambiguous create responses never retry, update, delete, or claim creation success', async () => {
  for (const response of [Response.json({ code: 'InternalError' }, { status: 500 }),
    Response.json({ code: 'AccessDenied' }, { status: 409 }), Response.json({ name: 'another-bucket' })]) {
    const calls = transport([missing(), response]);
    await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher }), { code: 'BUCKET_CREATION_UNCONFIRMED', writeAttempted: true });
    assert.deepEqual(calls.requests.map((request) => request.method), ['GET', 'POST']);
  }
});

test('malformed, oversized or encoded response bodies fail closed before a write', async () => {
  for (const response of [new Response('<html>not storage</html>'), Response.json([]),
    new Response('x'.repeat(16 * 1024 + 1)), new Response('{}', { headers: { 'content-length': '16385' } }),
    new Response('{}', { headers: { 'content-length': '100' } }), new Response('{}', { headers: { 'content-encoding': 'gzip' } })]) {
    const calls = transport([response]);
    await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher }), { code: 'STORAGE_RESPONSE_INVALID', writeAttempted: false });
    assert.equal(calls.requests.length, 1);
  }
});

test('redirects are refused and raw transport/provider errors never expose secrets', async () => {
  const raw = `transport ${env.SUPABASE_SECRET_KEY} ${env.SUPABASE_URL} private-error-content`;
  const calls = transport([() => { throw new Error(raw); }]);
  await assert.rejects(provisionCloudStorage({ env, fetcher: calls.fetcher }), (error) => {
    assert.equal(error.code, 'STORAGE_REQUEST_FAILED');
    for (const value of [env.SUPABASE_SECRET_KEY, env.SUPABASE_URL, 'private-error-content']) assert.ok(!String(error).includes(value));
    return true;
  });
  assert.equal(calls.requests[0].redirect, 'error');
  const redirect = transport([Response.redirect('https://unrelated.example.test/', 302)]);
  await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: redirect.fetcher }));
  assert.equal(redirect.requests.length, 1);
});

test('deadline aborts a stalled response body and cannot continue into a POST', async () => {
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  const calls = transport([new Response(body)]);
  await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher, deadlineMs: 20 }), { code: 'STORAGE_TIMEOUT', writeAttempted: false });
  assert.equal(cancelled, true);
  assert.equal(calls.requests.length, 1);
  assert.equal(calls.requests[0].signal.aborted, true);
});

test('a timed-out create request remains unconfirmed and is never retried', async () => {
  const calls = transport([missing(), () => new Promise(() => {})]);
  await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher, deadlineMs: 20 }), { code: 'STORAGE_TIMEOUT', writeAttempted: true });
  assert.deepEqual(calls.requests.map((request) => request.method), ['GET', 'POST']);
});

test('late GET completion after a timeout cannot create a bucket', async () => {
  let resolve;
  const calls = transport([() => new Promise((done) => { resolve = done; })]);
  await assert.rejects(provisionCloudStorage({ env, apply: true, expectedProject: project, fetcher: calls.fetcher, deadlineMs: 20 }), { code: 'STORAGE_TIMEOUT', writeAttempted: false });
  resolve(missing());
  await new Promise((done) => setImmediate(done));
  assert.equal(calls.requests.length, 1);
});
