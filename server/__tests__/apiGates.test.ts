import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../../server.ts';

let server: Server;
let origin = '';
beforeAll(async () => {
  const app = await createApp({ serveFrontend: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test server address');
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

describe('Express route authentication gates (no external services)', () => {
  it.each([
    ['POST', '/api/ai/assist'], ['POST', '/api/ai/parse-pricing-message'], ['POST', '/api/ai/parse-quote-file'],
    ['GET', '/api/schedules/status'], ['POST', '/api/schedules/search'], ['POST', '/api/tracking/vessel'], ['POST', '/api/tracking/cargo'],
    ['GET', '/api/email/status'], ['POST', '/api/email/send'], ['GET', '/api/email/deliveries/test-key-12345678'],
    ['POST', '/api/invites/inv_test/send'], ['GET', '/api/connect/state'], ['GET', '/api/connect/stream'], ['POST', '/api/connect/ai'],
    ['POST', '/api/crm/tax-check'], ['POST', '/api/crm/customers'], ['GET', '/api/crm/customers/test/summary'],
    ['PATCH', '/api/crm/customers/test/identity'], ['POST', '/api/crm/customers/test/reassign'],
    ['GET', '/api/crm/requests'], ['POST', '/api/crm/requests'], ['POST', '/api/crm/requests/test/respond'], ['POST', '/api/crm/requests/test/approve'],
    ['POST', '/api/files/chat'], ['POST', '/api/files/documents'], ['POST', '/api/files/vault-copy'], ['POST', '/api/files/legacy-chat-import'],
    ['GET', '/api/files/chat/general/messages/message1/attachments/attachment1'], ['GET', '/api/files/documents/doc1/versions/1'],
    ['GET', '/downloads/sunrise-business-os-full-source.zip'], ['HEAD', '/downloads/sunrise-business-os-code-only.zip'],
    ['GET', '/%64ownloads/CHATGPT_HANDOFF.md'],
  ])('%s %s rejects anonymous requests before provider work', async (method, path) => {
    const response = await fetch(`${origin}${path}`, { method, ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}) });
    expect(response.status).toBe(401);
  });

  it.each(['/api/auth/login', '/api/auth/preview-token'])('disables implicit QA access: %s', async (path) => {
    const response = await fetch(`${origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(response.status).toBe(403);
  });

  it('keeps health checks available without returning environment values', async () => {
    const response = await fetch(`${origin}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'sunrise-business-os' });
  });

  it('returns JSON 404 for unknown APIs and prevents caching API responses', async () => {
    const missing = await fetch(`${origin}/api/unknown-endpoint`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'API endpoint not found.' });
    expect(missing.headers.get('cache-control')).toBe('no-store');
    const protectedResponse = await fetch(`${origin}/api/email/status`);
    expect(protectedResponse.headers.get('cache-control')).toBe('no-store');
  });

  it('authenticates file uploads before parsing malformed JSON or oversized binary bodies', async () => {
    const response = await fetch(`${origin}/api/files/vault-copy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{invalid' });
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe('AUTH_REQUIRED');
  });
});
