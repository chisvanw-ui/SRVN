import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer as createViteServer, type ViteDevServer } from 'vite';
import type { DecodedIdToken } from 'firebase-admin/auth';
import type { UserAccount } from '../../src/domain/types.ts';
import type { IdentityDependencies } from '../firebaseAuth.ts';
import { createFrontendFiles } from '../frontendFiles.ts';

const ZIP_BYTES = Buffer.from('PK\u0003\u0004PRIVATE-SRVN-SOURCE-ARCHIVE-DO-NOT-PUBLISH');
const PRIVATE_FILES = new Map<string, Buffer>([
  ['source.zip', ZIP_BYTES],
  ['CHATGPT_HANDOFF.md', Buffer.from('# PRIVATE-SRVN-HANDOFF')],
  ['release.patch', Buffer.from('diff --git PRIVATE-SRVN-PATCH')],
  ['private.js', Buffer.from('export const secret = "PRIVATE-SRVN-JAVASCRIPT";')],
]);
const PUBLIC_ICON = Buffer.from('PUBLIC-PWA-ICON');
const PUBLIC_IMAGE = Buffer.from('PUBLIC-UNBUNDLED-SOURCE-ASSET');
const OUTSIDE_SECRET = 'PRIVATE-SRVN-OUTSIDE-ROOT';
const PUBLIC_IMPORTED_MEDIA = new Map([
  ['Add_a_Heading_-_1_a08f5e16.png', Buffer.from('PUBLIC-SUNRISE-LOGO')],
  ['07102026_KC_HA_TINH_HP-_ONAHAMA.pdf_48d5a785.png', Buffer.from('PUBLIC-SUNRISE-TEMPLATE')],
]);
const UNREVIEWED_IMPORTED_MEDIA = new Map([
  ['unused-business-document.pdf', Buffer.from('%PDF-1.7\nUNREVIEWED-IMPORTED-DOCUMENT')],
  ['unused-screenshot.png', Buffer.from('UNREVIEWED-IMPORTED-SCREENSHOT')],
  ['unused-recording.mp4', Buffer.from('UNREVIEWED-IMPORTED-RECORDING')],
]);
const ADMIN_TOKEN = 'token.firebase.admin';
let fixtureDirectory = '';
let root = '';
let productionServer: Server;
let developmentServer: Server;
let developmentVite: ViteDevServer;
let symlinksAvailable = false;
let profiles = new Map<string, Record<string, unknown>>();
let adminMarkers = new Set<string>();
let qaUsers = new Map<string, UserAccount>();

const knownTokens = new Map([
  [ADMIN_TOKEN, 'admin'], ['token.firebase.staff', 'staff'],
  ['token.firebase.inactive', 'inactive'], ['token.firebase.unmarked', 'unmarked'],
]);
const identityDependencies: IdentityDependencies = {
  verifyToken: vi.fn(async (token: string) => {
    const uid = knownTokens.get(token);
    if (!uid) throw { code: 'auth/invalid-id-token' };
    return {
      uid, email: `${uid}@example.test`, email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600,
      // Deliberately elevated claims: current membership must win over this role.
      role: 'super_admin',
    } as unknown as DecodedIdToken;
  }),
  loadProfile: vi.fn(async (uid: string) => profiles.get(uid) || null),
  hasAdminMarker: vi.fn(async (uid: string) => adminMarkers.has(uid)),
};
const authenticateQa = vi.fn((token: string) => qaUsers.get(token) || null);

function qaUser(overrides: Partial<UserAccount> = {}): UserAccount {
  return {
    id: 'qa-admin', name: 'QA Admin', email: 'qa@example.test', role: 'super_admin',
    departmentId: 'executive', title: 'Admin', phone: '', status: 'ACTIVE',
    commissionRate: 0, lastLoginAt: '', mfaEnabled: false, ...overrides,
  };
}

async function startServer(production: boolean): Promise<Server> {
  const files = await createFrontendFiles({ root, production, identityDependencies, authenticateQa });
  const app = express();
  app.use(files.downloads);
  if (!production) {
    // Real Vite exposes /public/ and /@fs/ aliases that express.static does not.
    // Use only synthetic files and isolated caches; do not load repository env/config.
    developmentVite = await createViteServer({
      configFile: false, root: fixtureDirectory, publicDir: root, envDir: fixtureDirectory,
      cacheDir: path.join(fixtureDirectory, '.vite-cache'), appType: 'spa',
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { allow: [fixtureDirectory] } },
    });
    app.use(developmentVite.middlewares);
  }
  app.use(files.assets);
  app.use((_req, res) => res.status(404).json({ error: 'not found' }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  return server;
}

interface HttpResult { status: number; headers: IncomingHttpHeaders; body: Buffer; }
function rawRequest(
  server: Server,
  method: string,
  requestPath: string,
  options: { token?: string; headers?: Record<string, string> } = {},
): Promise<HttpResult> {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server is unavailable');
  // Passing the raw path is intentional: URL/fetch normalize dot segments before sending.
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      hostname: '127.0.0.1', port: address.port, method, path: requestPath, agent: false,
      headers: { ...options.headers, ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode || 0, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    request.on('error', reject);
    request.setTimeout(4000, () => request.destroy(new Error('Test HTTP request timed out')));
    request.end();
  });
}

function expectPrivateHeaders(response: HttpResult): void {
  expect(response.headers['cache-control']).toContain('private');
  expect(response.headers['cache-control']).toContain('no-store');
  expect(String(response.headers.vary).toLowerCase().split(/\s*,\s*/)).toContain('authorization');
}

beforeAll(async () => {
  fixtureDirectory = await mkdtemp(path.join(tmpdir(), 'srvn-frontend-files-'));
  root = path.join(fixtureDirectory, 'public');
  await mkdir(path.join(root, 'downloads'), { recursive: true });
  await mkdir(path.join(root, 'src/assets/images'), { recursive: true });
  await mkdir(path.join(root, 'assets/aistudio'), { recursive: true });
  await writeFile(path.join(root, 'index.html'), '<html><body>PUBLIC-PWA-SHELL</body></html>');
  await writeFile(path.join(fixtureDirectory, 'index.html'), '<html><body>SYNTHETIC-DEVELOPMENT-SHELL</body></html>');
  await writeFile(path.join(root, 'pwa-192x192.png'), PUBLIC_ICON);
  await writeFile(path.join(root, 'src/assets/images/example.png'), PUBLIC_IMAGE);
  await writeFile(path.join(root, 'sw.js'), '/* PUBLIC-SERVICE-WORKER */');
  for (const [filename, bytes] of PRIVATE_FILES) await writeFile(path.join(root, 'downloads', filename), bytes);
  for (const [filename, bytes] of [...PUBLIC_IMPORTED_MEDIA, ...UNREVIEWED_IMPORTED_MEDIA]) {
    await writeFile(path.join(root, 'assets/aistudio', filename), bytes);
  }
  const outside = path.join(fixtureDirectory, 'outside');
  await mkdir(outside);
  await writeFile(path.join(outside, 'secret.txt'), OUTSIDE_SECRET);
  try {
    await symlink(path.join(outside, 'secret.txt'), path.join(root, 'public-link.txt'), 'file');
    await symlink(path.join(outside, 'secret.txt'), path.join(root, 'downloads/private-link.zip'), 'file');
    await symlink(outside, path.join(root, 'linked-directory'), 'dir');
    symlinksAvailable = true;
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(String((error as NodeJS.ErrnoException).code))) throw error;
  }
  productionServer = await startServer(true);
  developmentServer = await startServer(false);
});

beforeEach(() => {
  profiles = new Map([
    ['admin', { uid: 'admin', status: 'ACTIVE', role: 'super_admin' }],
    ['staff', { uid: 'staff', status: 'ACTIVE', role: 'sales_executive' }],
    ['inactive', { uid: 'inactive', status: 'LOCKED', role: 'super_admin' }],
    ['unmarked', { uid: 'unmarked', status: 'ACTIVE', role: 'super_admin' }],
  ]);
  adminMarkers = new Set(['admin', 'inactive']);
  qaUsers = new Map([
    ['qa.admin', qaUser()],
    ['qa.staff', qaUser({ role: 'sales_executive' })],
    ['qa.locked', qaUser({ status: 'LOCKED' })],
  ]);
  vi.clearAllMocks();
});

afterAll(async () => {
  for (const server of [productionServer, developmentServer]) {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
  await developmentVite?.close();
  if (fixtureDirectory) await rm(fixtureDirectory, { recursive: true, force: true });
});

describe('Protected source downloads over HTTP', () => {
  it.each([...PRIVATE_FILES.keys()])('denies anonymous GET and HEAD for %s before identity-provider work', async (filename) => {
    for (const method of ['GET', 'HEAD']) {
      const response = await rawRequest(productionServer, method, `/downloads/${filename}`);
      expect(response.status).toBe(401);
      expectPrivateHeaders(response);
      expect(response.headers['content-disposition']).toBeUndefined();
    }
    expect(identityDependencies.verifyToken).not.toHaveBeenCalled();
  });

  it('checks auth before range and conditional requests, including after an allowed download', async () => {
    expect((await rawRequest(productionServer, 'GET', '/downloads/source.zip', { token: ADMIN_TOKEN })).status).toBe(200);
    for (const method of ['GET', 'HEAD']) {
      const response = await rawRequest(productionServer, method, '/downloads/source.zip', {
        headers: { Range: 'bytes=0-5', 'If-None-Match': '*', 'If-Modified-Since': 'Tue, 19 Jan 2038 03:14:07 GMT' },
      });
      expect(response.status).toBe(401);
      expect(response.headers['content-range']).toBeUndefined();
      expectPrivateHeaders(response);
    }
  });

  it('never accepts a token supplied only in the URL', async () => {
    expect((await rawRequest(productionServer, 'GET', `/downloads/source.zip?token=${ADMIN_TOKEN}`)).status).toBe(401);
  });

  it.each([
    '/%64ownloads/source.zip', '/downloads%2fsource.zip', '//downloads/source.zip',
    '/assets/../downloads/source.zip', '/assets/%2e%2e/downloads/source.zip', '/%2e/downloads/source.zip',
    '/DOWNLOADS/source.zip', '/downloads\\source.zip', '/downloads%5csource.zip',
    '/downloads./source.zip', '/downloads%20/source.zip', '/DOWNLO~1/source.zip',
    '/downloads::$INDEX_ALLOCATION/source.zip', '/downloads/source.zip::$DATA',
    '/downloads/%2e%2e/downloads/source.zip', '/downloads/%73ource.zip',
    '/downloads%252fsource.zip', '/%E0%A4%A/source.zip',
  ])('does not expose source bytes through raw path alias %s', async (alias) => {
    for (const method of ['GET', 'HEAD']) {
      const response = await rawRequest(productionServer, method, alias);
      expect([400, 401, 404]).toContain(response.status);
      expect(response.body.includes(ZIP_BYTES)).toBe(false);
      expect(response.headers['content-disposition']).toBeUndefined();
    }
  });

  it.each(['staff', 'inactive', 'unmarked'])('denies a current %s membership despite elevated token claims', async (identity) => {
    const response = await rawRequest(productionServer, 'GET', '/downloads/source.zip', { token: `token.firebase.${identity}` });
    expect(response.status).toBe(403);
    expectPrivateHeaders(response);
    expect(response.body.includes(ZIP_BYTES)).toBe(false);
  });

  it.each([...PRIVATE_FILES.entries()])('serves %s only after verified Admin membership', async (filename, bytes) => {
    const response = await rawRequest(productionServer, 'GET', `/downloads/${filename}?download=1`, { token: ADMIN_TOKEN });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(bytes);
    expect(response.headers['content-disposition']).toContain(`filename="${filename}"`);
    expectPrivateHeaders(response);
    expect(response.headers.etag).toBeUndefined();
    expect(response.headers['last-modified']).toBeUndefined();
    expect(response.headers['accept-ranges']).toBeUndefined();
    expect(identityDependencies.hasAdminMarker).toHaveBeenCalledWith('admin');
  });

  it('returns authenticated HEAD metadata without bytes or range validators', async () => {
    const response = await rawRequest(productionServer, 'HEAD', '/downloads/source.zip', {
      token: ADMIN_TOKEN, headers: { Range: 'bytes=0-1', 'If-None-Match': '*' },
    });
    expect(response.status).toBe(200);
    expect(response.body.length).toBe(0);
    expect(Number(response.headers['content-length'])).toBe(ZIP_BYTES.length);
    expect(response.headers['content-range']).toBeUndefined();
    expect(response.headers.etag).toBeUndefined();
    expectPrivateHeaders(response);
  });

  it('ignores conditional and partial-delivery headers after authenticating an Admin', async () => {
    const response = await rawRequest(productionServer, 'GET', '/downloads/source.zip', {
      token: ADMIN_TOKEN,
      headers: {
        Range: 'bytes=0-1', 'If-Range': '"old-tag"', 'If-None-Match': '*', 'If-Match': '"non-matching-tag"',
        'If-Modified-Since': 'Tue, 19 Jan 2038 03:14:07 GMT', 'If-Unmodified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT',
      },
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(ZIP_BYTES);
    expect(response.headers['content-range']).toBeUndefined();
    expect(response.headers.etag).toBeUndefined();
    expect(response.headers['last-modified']).toBeUndefined();
    expect(response.headers['accept-ranges']).toBeUndefined();
  });

  it('rechecks membership when the same token is used after a role change', async () => {
    expect((await rawRequest(productionServer, 'GET', '/downloads/source.zip', { token: ADMIN_TOKEN })).status).toBe(200);
    profiles.set('admin', { ...profiles.get('admin'), role: 'sales_executive' });
    const denied = await rawRequest(productionServer, 'HEAD', '/downloads/source.zip', { token: ADMIN_TOKEN });
    expect(denied.status).toBe(403);
    expect(identityDependencies.loadProfile).toHaveBeenCalledTimes(2);
  });

  it('rechecks the Admin marker instead of caching a successful authorization', async () => {
    expect((await rawRequest(productionServer, 'GET', '/downloads/source.zip', { token: ADMIN_TOKEN })).status).toBe(200);
    adminMarkers.delete('admin');
    expect((await rawRequest(productionServer, 'GET', '/downloads/source.zip', { token: ADMIN_TOKEN })).status).toBe(403);
  });

  it('returns a terminal missing-file error after authorization', async () => {
    const response = await rawRequest(productionServer, 'GET', '/downloads/missing.zip', { token: ADMIN_TOKEN });
    expect(response.status).toBe(404);
    expect(response.body.toString()).not.toContain('PUBLIC-PWA-SHELL');
    expectPrivateHeaders(response);
  });

  it('does not accept a valid development QA Admin token in production', async () => {
    const response = await rawRequest(productionServer, 'GET', '/downloads/source.zip', { token: 'qa.admin' });
    expect(response.status).toBe(401);
    expect(authenticateQa).not.toHaveBeenCalled();
  });

  it('allows only a valid ACTIVE QA Admin when explicitly running in development', async () => {
    const allowed = await rawRequest(developmentServer, 'GET', '/downloads/source.zip', { token: 'qa.admin' });
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual(ZIP_BYTES);
    expectPrivateHeaders(allowed);
    expect((await rawRequest(developmentServer, 'GET', '/downloads/source.zip', { token: 'qa.staff' })).status).toBe(403);
    expect((await rawRequest(developmentServer, 'GET', '/downloads/source.zip', { token: 'qa.locked' })).status).toBe(401);
    expect((await rawRequest(developmentServer, 'GET', '/downloads/source.zip', { token: 'qa.invalid' })).status).toBe(401);
    expect((await rawRequest(developmentServer, 'GET', '/downloads/source.zip')).status).toBe(401);
    expect(identityDependencies.verifyToken).not.toHaveBeenCalled();
  });
});

describe('Public frontend manifest', () => {
  it('blocks real Vite public and filesystem aliases, including raw imports and encoded paths', async () => {
    const filename = 'unused-screenshot.png';
    const aliasPaths = [
      `/public/assets/aistudio/${filename}`,
      `/public/assets/aistudio/${filename}?raw`,
      `/public/assets/aistudio/${filename}?url`,
      `/public/%61ssets/aistudio/${filename}`,
      `/public/assets/aistudio./${filename}`,
      `/@fs${root}/assets/aistudio/${filename}`,
      `/@fs${root}/assets/aistudio/${filename}?raw`,
      `/@fs${root}/assets/aistudio/${filename}?import&url`,
      `/%40fs${root}/assets/%61istudio/${filename}`,
      `/@fs${root.replace(/\//g, '%2F')}%2Fassets%2Faistudio%2F${filename}`,
      `/public/assets/aistudio/${[...PUBLIC_IMPORTED_MEDIA.keys()][0]}`,
      `/@fs${root}/assets/aistudio/${[...PUBLIC_IMPORTED_MEDIA.keys()][0]}`,
    ];
    for (const url of aliasPaths) {
      for (const method of ['GET', 'HEAD']) {
        const response = await rawRequest(developmentServer, method, url, { headers: { Range: 'bytes=0-15' } });
        expect(response.status, `${method} ${url}`).toBe(404);
        expectPrivateHeaders(response);
        expect(response.body.toString()).not.toContain('UNREVIEWED-IMPORTED');
      }
    }
  });

  it.each([...PUBLIC_IMPORTED_MEDIA])('preserves reviewed UI media %s without requiring authentication', async (filename, bytes) => {
    for (const server of [productionServer, developmentServer]) {
      const response = await rawRequest(server, 'GET', `/assets/aistudio/${filename}`);
      expect(response.status).toBe(200);
      expect(response.body).toEqual(bytes);
      expect(response.headers['content-type']).toContain('image/png');
    }
    expect(identityDependencies.verifyToken).not.toHaveBeenCalled();
  });

  it.each([...UNREVIEWED_IMPORTED_MEDIA])('refuses stale-build media %s before public file serving', async (filename, bytes) => {
    for (const server of [productionServer, developmentServer]) {
      for (const method of ['GET', 'HEAD']) {
        const response = await rawRequest(server, method, `/assets/aistudio/${filename}`, { headers: { Range: 'bytes=0-15' } });
        expect(response.status).toBe(404);
        expectPrivateHeaders(response);
        expect(response.headers['content-range']).toBeUndefined();
        expect(response.body.includes(bytes)).toBe(false);
      }
      expect((await rawRequest(server, 'GET', `/assets/aistudio/${filename}`, { token: ADMIN_TOKEN })).status).toBe(404);
    }
    expect(identityDependencies.verifyToken).not.toHaveBeenCalled();
  });

  it.each([
    '/ASSETS/AISTUDIO/unused-business-document.pdf',
    '/assets/aistudio/UNUSED-BUSINESS-DOCUMENT.PDF',
    '/%61ssets/aistudio/unused-business-document.pdf',
    '/assets/%61istudio/unused-business-document.pdf',
    '/assets/aistudio%2Funused-business-document.pdf',
    '/assets/aistudio\\unused-business-document.pdf',
    '/assets\\aistudio\\unused-business-document.pdf',
    '/assets/aistudio./unused-business-document.pdf',
    '/assets/aistudio%20/unused-business-document.pdf',
    '/assets/aistudio::$INDEX_ALLOCATION/unused-business-document.pdf',
    '/assets/aistudio/unused-business-document.pdf::$DATA',
    '/assets/aistudio/%75nused-business-document.pdf',
    '/assets/other/../aistudio/unused-business-document.pdf',
    '//assets/aistudio/unused-business-document.pdf',
  ])('refuses imported-media aliases at %s', async (url) => {
    for (const server of [productionServer, developmentServer]) {
      const response = await rawRequest(server, 'GET', url);
      expect(response.status).toBe(404);
      expect(response.body.toString()).not.toContain('UNREVIEWED-IMPORTED');
    }
  });

  it.each([
    ['/pwa-192x192.png', PUBLIC_ICON], ['/src/assets/images/example.png', PUBLIC_IMAGE],
  ])('preserves public installer and unbundled assets at %s', async (url, bytes) => {
    const response = await rawRequest(productionServer, 'GET', url);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(bytes);
    expect(response.headers['content-type']).toContain('image/png');
    expect(identityDependencies.verifyToken).not.toHaveBeenCalled();
  });

  it('keeps the service worker public with its scope and revalidation headers', async () => {
    const response = await rawRequest(productionServer, 'GET', '/sw.js');
    expect(response.status).toBe(200);
    expect(response.headers['service-worker-allowed']).toBe('/');
    expect(response.headers['cache-control']).toContain('no-store');
  });

  it('serves the public shell at the root without exposing source download files', async () => {
    const response = await rawRequest(productionServer, 'GET', '/');
    expect(response.status).toBe(200);
    expect(response.body.toString()).toContain('PUBLIC-PWA-SHELL');
    expect((await rawRequest(productionServer, 'GET', '/missing.zip')).status).toBe(404);
  });

  it('does not publish symlink files or descend into symlink directories', async (context) => {
    if (!symlinksAvailable) { context.skip(); return; }
    for (const url of ['/public-link.txt', '/linked-directory/secret.txt', '/downloads/private-link.zip']) {
      const response = await rawRequest(productionServer, 'GET', url, { token: ADMIN_TOKEN });
      expect(response.status).toBe(404);
      expect(response.body.toString()).not.toContain(OUTSIDE_SECRET);
    }
  });
});
