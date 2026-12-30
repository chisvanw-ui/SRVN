import { randomUUID } from 'node:crypto';
import { link, mkdtemp, mkdir, open, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiskFileStore, MAX_PRIVATE_FILE_BYTES, sha256 } from '../privateFileStore.ts';
import { validatePrivateFile } from '../privateFilesService.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, link: vi.fn(actual.link), open: vi.fn(actual.open) };
});

let temporary: string;
let root: string;
const body = Buffer.from('Original Sunrise logistics document\nKhông đổi bản gốc.\n');
const identity = () => ({ fileId: 'fil_' + sha256(randomUUID()), sizeBytes: body.length, checksumSha256: sha256(body) });
beforeEach(async () => {
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  vi.mocked(link).mockReset().mockImplementation(actual.link);
  vi.mocked(open).mockReset().mockImplementation(actual.open);
  temporary = await mkdtemp(path.join(os.tmpdir(), 'srvn-private-file-'));
  root = path.join(temporary, 'files');
  await mkdir(root);
});
afterEach(async () => { await rm(temporary, { recursive: true, force: true }); });

describe('Private original bytes on disk', () => {
  it('keeps exact original bytes and SHA-256 after a new store instance (restart)', async () => {
    const file = identity();
    await new DiskFileStore(root).put(file, body);
    expect(await new DiskFileStore(root).read(file)).toEqual(body);
    expect(await readdir(root)).toEqual([file.fileId + '.blob']);
  });
  it('publishes one immutable object for concurrent identical retries', async () => {
    const file = identity();
    const store = new DiskFileStore(root);
    await Promise.all(Array.from({ length: 6 }, () => store.put(file, body)));
    expect(await store.read(file)).toEqual(body);
    expect(await readdir(root)).toEqual([file.fileId + '.blob']);
    const changed = Buffer.from(body); changed[0] = 88;
    await expect(store.put({ ...file, checksumSha256: sha256(changed) }, changed)).rejects.toMatchObject({ code: 'FILE_INTEGRITY_ERROR' });
    expect(await readFile(path.join(root, file.fileId + '.blob'))).toEqual(body);
  });
  it('flushes an existing blob before acknowledging a retry while its first publisher is paused', async () => {
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const file = identity();
    const store = new DiskFileStore(root);
    const flushed: string[] = [];
    let published!: () => void;
    let resume!: () => void;
    const publication = new Promise<void>((resolve) => { published = resolve; });
    const barrier = new Promise<void>((resolve) => { resume = resolve; });
    vi.mocked(open).mockImplementation(async (filename, flags, mode) => {
      const handle = await actual.open(filename, flags, mode);
      const sync = handle.sync.bind(handle);
      vi.spyOn(handle, 'sync').mockImplementation(async () => {
        await sync();
        flushed.push(String(filename));
      });
      return handle;
    });
    vi.mocked(link).mockImplementationOnce(async (source, destination) => {
      await actual.link(source, destination);
      published();
      await barrier;
    });
    const first = store.put(file, body);
    try {
      await publication;
      await new DiskFileStore(root).put(file, body);
      // The first writer has not returned from link(). This successful retry
      // must own its flush barrier instead of depending on that writer surviving.
      expect(flushed).toContain(path.join(root, file.fileId + '.blob'));
      if (process.platform !== 'win32') expect(flushed).toContain(root);
    } finally {
      resume();
      await first;
    }
    expect(await store.read(file)).toEqual(body);
    expect(await readdir(root)).toEqual([file.fileId + '.blob']);
  });
  it('does not acknowledge an existing object when its retry flush fails', async () => {
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const file = identity();
    await new DiskFileStore(root).put(file, body);
    vi.mocked(open).mockImplementation(async (filename, flags, mode) => {
      const handle = await actual.open(filename, flags, mode);
      if (String(filename) === path.join(root, file.fileId + '.blob')) {
        vi.spyOn(handle, 'sync').mockRejectedValue(Object.assign(new Error('Injected flush failure'), { code: 'EIO' }));
      }
      return handle;
    });
    await expect(new DiskFileStore(root).put(file, body)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    expect(await readFile(path.join(root, file.fileId + '.blob'))).toEqual(body);
    expect(await readdir(root)).toEqual([file.fileId + '.blob']);
  });
  it('refuses missing or corrupted originals instead of producing a summary file', async () => {
    const file = identity(); const store = new DiskFileStore(root);
    await expect(store.read(file)).rejects.toMatchObject({ code: 'ORIGINAL_FILE_MISSING' });
    await store.put(file, body);
    const changed = Buffer.from(body); changed[1] = 89;
    await writeFile(path.join(root, file.fileId + '.blob'), changed);
    await expect(store.read(file)).rejects.toMatchObject({ code: 'FILE_INTEGRITY_ERROR' });
  });
  it('rejects private directories under the app, symlink components and symlink objects', async () => {
    const file = identity();
    await expect(new DiskFileStore(root, { appDirectory: temporary }).put(file, body)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    const alias = path.join(temporary, 'alias'); await symlink(root, alias, 'dir');
    await expect(new DiskFileStore(alias).put(file, body)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    await mkdir(path.join(root, 'nested'));
    await expect(new DiskFileStore(path.join(alias, 'nested')).put(file, body)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    await writeFile(path.join(root, 'target'), body);
    await symlink(path.join(root, 'target'), path.join(root, file.fileId + '.blob'));
    await expect(new DiskFileStore(root).read(file)).rejects.toMatchObject({ code: 'FILE_INTEGRITY_ERROR' });
    await expect(new DiskFileStore(root).read({ ...file, fileId: '../target' })).rejects.toMatchObject({ code: 'INVALID_FILE' });
  });
  it('keeps the free-space reserve and never acknowledges a failed disk write', async () => {
    await expect(new DiskFileStore(root, { reserveBytes: Math.floor(Number.MAX_SAFE_INTEGER / 2) }).put(identity(), body)).rejects.toMatchObject({ code: 'FILE_STORAGE_FULL' });
    expect(await readdir(root)).toEqual([]);
    await expect(new DiskFileStore('').put(identity(), body)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    await rm(root, { recursive: true });
    await expect(new DiskFileStore(root).put(identity(), body)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
  });
});

describe('Upload filename, MIME and bytes validation', () => {
  it('checks MIME, extension, binary signatures and exact byte limits', () => {
    expect(validatePrivateFile('Chứng từ.csv', 'text/csv', body)).toEqual({ fileName: 'Chứng từ.csv', mimeType: 'text/csv' });
    expect(() => validatePrivateFile('invoice.pdf', 'application/pdf', body)).toThrow(/khớp/);
    expect(() => validatePrivateFile('invoice.pdf', 'text/plain', body)).toThrow(/hỗ trợ/);
    expect(() => validatePrivateFile('script.html', 'text/plain', body)).toThrow(/hỗ trợ/);
    expect(() => validatePrivateFile('empty.txt', 'text/plain', Buffer.alloc(0))).toThrow();
    expect(() => validatePrivateFile('huge.txt', 'text/plain', Buffer.alloc(MAX_PRIVATE_FILE_BYTES + 1))).toThrow();
    expect(() => validatePrivateFile('binary.txt', 'text/plain', Buffer.from([1, 0, 3]))).toThrow();
    expect(validatePrivateFile('excel.csv', 'text/csv', Buffer.concat([Buffer.from([255, 254]), Buffer.from('Mã hàng\tSố lượng', 'utf16le')]))).toMatchObject({ mimeType: 'text/csv' });
    expect(() => validatePrivateFile('broken.txt', 'text/plain', Buffer.from([255, 254, 1]))).toThrow();
    expect(validatePrivateFile('invoice.pdf', 'application/pdf', Buffer.from('%PDF-1.7\noriginal'))).toMatchObject({ fileName: 'invoice.pdf' });
  });
  it.each(['../a.txt', 'a\\b.txt', 'a.txt:stream', 'NUL.txt', '.hidden.txt', 'invoice.txt.', 'invoice\r\n.txt', 'invoice.txt '])('rejects unsafe filename %s', (name) => {
    expect(() => validatePrivateFile(name, 'text/plain', body)).toThrow();
  });
});
