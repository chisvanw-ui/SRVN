import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, realpath, statfs, unlink } from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from './requestControl.ts';

export const MAX_PRIVATE_FILE_BYTES = 10 * 1024 * 1024;
export const PRIVATE_FILE_ID = /^fil_[a-f0-9]{64}$/;
const RESERVED_FREE_BYTES = 1024 * 1024 * 1024;
export const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex');

export interface FileBytesIdentity { fileId: string; sizeBytes: number; checksumSha256: string; }

/** Bytes are acknowledged only after the store has verified the full original.
 * A stable fileId is create-only; later document versions receive a new fileId. */
export interface PrivateFileStore {
  put(identity: FileBytesIdentity, bytes: Buffer): Promise<void>;
  read(identity: FileBytesIdentity): Promise<Buffer>;
}

function unavailable(): ApiError {
  return new ApiError(503, 'FILE_STORAGE_UNAVAILABLE', 'Kho tệp gốc chưa sẵn sàng. Vui lòng liên hệ quản trị viên.');
}
function inside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return !relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

/** The configured directory is provisioned by the installer, never under a release/web root.
 * Object names contain no caller-provided filename. Existing objects are immutable. */
export class DiskFileStore implements PrivateFileStore {
  private readonly directory: string;
  private readonly appDirectory: string;
  private readonly reserveBytes: number;

  constructor(directory = process.env.SRVN_FILES_DIR || '', options: { appDirectory?: string; reserveBytes?: number } = {}) {
    this.directory = directory;
    this.appDirectory = path.resolve(options.appDirectory || process.cwd());
    this.reserveBytes = options.reserveBytes ?? RESERVED_FREE_BYTES;
  }

  private async root(): Promise<string> {
    if (!this.directory || !path.isAbsolute(this.directory) || this.directory.includes('\0')) throw unavailable();
    const root = path.resolve(this.directory);
    if (inside(this.appDirectory, root) || root === path.parse(root).root) throw unavailable();
    if (process.platform === 'win32' && (/^\\\\/.test(root) || root.slice(2).includes(':') || /[. ](?:[\\/]|$)/.test(root))) throw unavailable();
    try {
      // Reject symlink/junction components, not only the final directory.
      let current = root;
      for (;;) {
        const info = await lstat(current);
        if (!info.isDirectory() || info.isSymbolicLink()) throw unavailable();
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
      }
      const resolved = await realpath(root);
      const appResolved = await realpath(this.appDirectory);
      if (inside(appResolved, resolved)) throw unavailable();
      return resolved;
    } catch (error) { throw error instanceof ApiError ? error : unavailable(); }
  }

  private validate(identity: FileBytesIdentity): void {
    if (!PRIVATE_FILE_ID.test(identity.fileId) || !/^[a-f0-9]{64}$/.test(identity.checksumSha256)
      || !Number.isSafeInteger(identity.sizeBytes) || identity.sizeBytes < 1 || identity.sizeBytes > MAX_PRIVATE_FILE_BYTES) {
      throw new ApiError(400, 'INVALID_FILE', 'Thông tin tệp không hợp lệ.');
    }
  }

  private async readAt(root: string, identity: FileBytesIdentity): Promise<Buffer> {
    const file = path.join(root, identity.fileId + '.blob');
    const before = await lstat(file);
    if (!before.isFile() || before.isSymbolicLink() || before.size !== identity.sizeBytes) {
      throw new ApiError(503, 'FILE_INTEGRITY_ERROR', 'Bản gốc không khớp dữ liệu đã lưu; cần kiểm tra hoặc khôi phục bản sao lưu.');
    }
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const actual = await handle.stat();
      if (!actual.isFile() || actual.ino !== before.ino || actual.dev !== before.dev || actual.size !== identity.sizeBytes) {
        throw new ApiError(503, 'FILE_INTEGRITY_ERROR', 'Tệp gốc đã thay đổi trong khi đọc.');
      }
      const bytes = await handle.readFile();
      if (bytes.length !== identity.sizeBytes || sha256(bytes) !== identity.checksumSha256) {
        throw new ApiError(503, 'FILE_INTEGRITY_ERROR', 'Nội dung tệp không khớp SHA-256 đã lưu.');
      }
      return bytes;
    } finally { await handle.close(); }
  }

  private async flushPublished(root: string, destination: string): Promise<void> {
    const published = await open(destination, constants.O_RDWR | (constants.O_NOFOLLOW || 0));
    try { await published.sync(); } finally { await published.close(); }
    // A retry may observe the link before its first writer finishes this barrier.
    // Every successful put must flush independently, including existing objects.
    // Windows has no portable Node directory fsync; NTFS recovery still requires
    // backup and testing on the actual PC.
    if (process.platform !== 'win32') {
      const directory = await open(root, 'r');
      try { await directory.sync(); } finally { await directory.close(); }
    }
  }

  async read(identity: FileBytesIdentity): Promise<Buffer> {
    this.validate(identity);
    try { return await this.readAt(await this.root(), identity); }
    catch (error) {
      if (error instanceof ApiError) throw error;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ApiError(503, 'ORIGINAL_FILE_MISSING', 'Không tìm thấy bản gốc trên máy chủ. Cần khôi phục bản sao lưu hoặc tải lại tệp.');
      }
      throw unavailable();
    }
  }

  async put(identity: FileBytesIdentity, bytes: Buffer): Promise<void> {
    this.validate(identity);
    if (bytes.length !== identity.sizeBytes || sha256(bytes) !== identity.checksumSha256) {
      throw new ApiError(400, 'INVALID_FILE', 'Nội dung và thông tin tệp không khớp.');
    }
    const root = await this.root();
    const destination = path.join(root, identity.fileId + '.blob');
    try {
      await this.readAt(root, identity);
      await this.flushPublished(root, destination);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        if (error instanceof ApiError) throw error;
        throw unavailable();
      }
    }
    let temporary = '';
    try {
      const space = await statfs(root, { bigint: true });
      if (space.bavail * space.bsize < BigInt(this.reserveBytes + bytes.length * 2)) {
        throw new ApiError(507, 'FILE_STORAGE_FULL', 'Ổ đĩa lưu chứng từ sắp đầy. Quản trị viên cần bổ sung dung lượng.');
      }
      temporary = path.join(root, identity.fileId + '.' + randomUUID() + '.part');
      const handle = await open(temporary, 'wx', 0o600);
      try { await handle.writeFile(bytes); await handle.sync(); }
      finally { await handle.close(); }
      // Same-volume hard link publishes a complete, flushed file without overwriting
      // another request's object. NTFS is required by the native Windows installer.
      try { await link(temporary, destination); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
      await this.readAt(root, identity);
      await this.flushPublished(root, destination);
    } catch (error) { throw error instanceof ApiError ? error : unavailable(); }
    finally { if (temporary) await unlink(temporary).catch(() => undefined); }
  }
}
