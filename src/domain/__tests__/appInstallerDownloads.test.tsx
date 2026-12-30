import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  hooks: [] as any[], index: 0, dirty: false, effects: [] as (() => void)[],
  os: {} as any, cloud: {} as any, fetch: vi.fn(), download: vi.fn(), toast: vi.fn(),
}));
vi.mock('react', async (original) => {
  const actual = await original<typeof import('react')>();
  const changed = (before: unknown[] | undefined, after: unknown[]) => !before || before.length !== after.length || before.some((value, i) => !Object.is(value, after[i]));
  return {
    ...actual,
    useState(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [h.hooks[index].value, (next: any) => {
        const value = typeof next === 'function' ? next(h.hooks[index].value) : next;
        if (!Object.is(value, h.hooks[index].value)) { h.hooks[index].value = value; h.dirty = true; }
      }];
    },
    useRef(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { current: initial };
      return h.hooks[index];
    },
    useMemo(factory: () => unknown, dependencies: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) h.hooks[index] = { value: factory(), dependencies };
      return h.hooks[index].value;
    },
    useEffect(effect: () => unknown, dependencies: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) {
        const previous = h.hooks[index];
        const hook = { dependencies, cleanup: undefined as unknown };
        h.hooks[index] = hook;
        h.effects.push(() => { previous?.cleanup?.(); hook.cleanup = effect(); });
      }
    },
  };
});
vi.mock('../../store/OsContext', () => ({ useOs: () => h.os }));
vi.mock('../../store/FirebaseAuthContext', () => ({ useFirebaseAuth: () => h.cloud }));
vi.mock('../../hooks/usePWA', () => ({
  useOnlineStatus: () => true,
  usePWAInstall: () => ({ isInstallable: true, isInstalled: false, isIOS: false, install: vi.fn() }),
}));
vi.mock('../../components/ui/GlassPrimitives', () => ({ ModalDialog: 'section', PrimaryButton: 'button', SecondaryButton: 'button' }));
vi.mock('../../lib/sourceDownloads', () => ({
  fetchSourceDownload: h.fetch, triggerSourceDownload: h.download,
  SourceDownloadError: class extends Error { code: string; constructor(code: string) { super(code); this.code = code; } },
}));
import { AppInstallerModal } from '../../components/shell/AppInstallerModal';
import { SourceDownloadError } from '../../lib/sourceDownloads';

function render(open = true) {
  let tree: any;
  let passes = 0;
  do {
    h.index = 0; h.dirty = false;
    tree = AppInstallerModal({ open, onClose: () => {} });
    h.effects.splice(0).forEach((effect) => effect());
    if (++passes > 10) throw new Error('Unsettled hooks');
  } while (h.dirty);
  return tree;
}
function elements(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node?.props) return [];
  return [node, ...elements(node.props.children)];
}
function text(node: any): string {
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node?.props ? text(node.props.children) : '';
}
const sourceButton = (tree: any) => elements(tree).find((node) => node.type === 'button' && /Bản đầy đủ chạy local|Full runnable source/.test(text(node)));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

beforeEach(() => {
  h.hooks.length = 0; h.effects.length = 0;
  h.fetch.mockReset().mockResolvedValue(new Blob(['private source']));
  h.download.mockReset(); h.toast.mockReset();
  h.os = { lang: 'vi', pushToast: h.toast, cloudAuthActive: true, state: { sessionToken: null }, currentUser: { id: 'admin', status: 'ACTIVE', role: 'super_admin' } };
  h.cloud = { firebaseUser: { uid: 'admin' }, profile: { uid: 'admin', role: 'super_admin', status: 'ACTIVE' }, authStatus: 'ACTIVE', isCloudAdmin: true };
  vi.stubGlobal('window', { location: { origin: 'https://business.example.test' }, setTimeout });
});
afterEach(() => {
  h.hooks.forEach((hook) => { if (typeof hook.cleanup === 'function') hook.cleanup(); });
  vi.unstubAllGlobals();
});

describe('source download controls in AppInstallerModal', () => {
  it('shows authenticated buttons to the verified active Admin, with no public source anchors', () => {
    const tree = render();
    expect(sourceButton(tree)).toBeTruthy();
    expect(elements(tree).filter((node) => node.type === 'a' && node.props.href?.includes('/downloads/'))).toHaveLength(0);
    expect(elements(tree).find((node) => node.type === 'input' && node.props.type === 'url')?.props.value).toBe('https://business.example.test');
    expect(text(tree)).toContain('Windows');
    expect(text(tree)).toContain('macOS');
  });

  it.each(['staff', 'inactive', 'wrong-uid', 'signed-out', 'unverified-admin'])('hides source download for %s while keeping PWA installer controls', (kind) => {
    if (kind === 'staff') h.cloud.profile.role = 'sales_executive';
    if (kind === 'inactive') h.cloud.profile.status = 'SUSPENDED';
    if (kind === 'wrong-uid') h.cloud.profile.uid = 'another-user';
    if (kind === 'signed-out') h.cloud.firebaseUser = null;
    if (kind === 'unverified-admin') h.cloud.isCloudAdmin = false;
    const tree = render();
    expect(sourceButton(tree)).toBeUndefined();
    expect(text(tree)).toContain('Windows');
    expect(text(tree)).toContain('macOS');
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('starts the original filename download only after an authorized blob arrives', async () => {
    sourceButton(render()).props.onClick();
    await vi.waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
    expect(h.fetch).toHaveBeenCalledWith('sunrise-business-os-full-source.zip', expect.objectContaining({ expectedUser: h.cloud.firebaseUser, signal: expect.any(AbortSignal) }));
    expect(h.download).toHaveBeenCalledWith('sunrise-business-os-full-source.zip', expect.any(Blob));
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', title: 'Đã bắt đầu tải tệp mã nguồn' }));
  });

  it('reports an authorization error in English without claiming a successful download', async () => {
    h.os.lang = 'en';
    h.fetch.mockRejectedValueOnce(new SourceDownloadError('ADMIN_REQUIRED'));
    sourceButton(render()).props.onClick();
    await vi.waitFor(() => expect(h.toast).toHaveBeenCalled());
    expect(h.download).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'warning', title: 'Source download failed' }));
    expect(h.toast.mock.calls.some(([toast]) => toast.tone === 'success')).toBe(false);
  });

  it.each(['logout', 'account-switch', 'close'])('cancels %s and never saves or announces a late private blob', async (change) => {
    const pending = deferred<Blob>();
    h.fetch.mockReturnValueOnce(pending.promise);
    sourceButton(render()).props.onClick();
    const signal = h.fetch.mock.calls[0][1].signal;
    if (change === 'logout') { h.cloud.firebaseUser = null; h.cloud.authStatus = 'SIGNED_OUT'; }
    if (change === 'account-switch') {
      h.cloud.firebaseUser = { uid: 'second-admin' };
      h.cloud.profile = { ...h.cloud.profile, uid: 'second-admin' };
    }
    render(change !== 'close');
    expect(signal.aborted).toBe(true);
    pending.resolve(new Blob(['late private source']));
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.download).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });
});
