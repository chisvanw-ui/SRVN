import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ hooks: [] as any[], index: 0, dirty: false, stateWrites: 0, effects: [] as (() => void)[] }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const changed = (previous: unknown[] | undefined, next: unknown[] | undefined) => !previous || !next || previous.length !== next.length || previous.some((value, index) => !Object.is(value, next[index]));
  return {
    ...actual,
    useState(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [h.hooks[index].value, (next: any) => {
        const value = typeof next === 'function' ? next(h.hooks[index].value) : next;
        if (!Object.is(value, h.hooks[index].value)) { h.hooks[index].value = value; h.dirty = true; h.stateWrites += 1; }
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
    useEffect(effect: () => unknown, dependencies?: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) {
        const previous = h.hooks[index];
        const cell = { dependencies, cleanup: undefined as unknown };
        h.hooks[index] = cell;
        h.effects.push(() => { if (typeof previous?.cleanup === 'function') previous.cleanup(); cell.cleanup = effect(); });
      }
    },
  };
});
vi.mock('../../components/ui/GlassPrimitives', () => ({ PrimaryButton: 'button', SecondaryButton: 'button', StatusText: 'span' }));

import { BulkInvitePanel, type BulkInvitePanelProps } from '../../components/admin/BulkInvitePanel';
import type { CloudUserInvite } from '../../lib/cloudStore';
import type { BulkInviteRow, BulkInviteSettings } from '../bulkInvitations';

function render(props: BulkInvitePanelProps): ReactElement | null {
  let tree: unknown;
  let passes = 0;
  do {
    h.index = 0; h.dirty = false;
    tree = BulkInvitePanel(props);
    h.effects.splice(0).forEach((effect) => effect());
    if (++passes > 12) throw new Error('Panel hook harness did not settle');
  } while (h.dirty);
  return tree as ReactElement | null;
}
function elements(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !node.props) return [];
  return [node, ...elements(node.props.children)];
}
function textOf(node: any): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node?.props ? `${node.props.value || ''}${textOf(node.props.children)}` : '';
}
const byId = (tree: unknown, id: string) => elements(tree).find((node) => node.props['data-testid'] === id);
const flush = () => new Promise((resolve) => setImmediate(resolve));
function unmount() { h.hooks.forEach((hook) => { if (typeof hook.cleanup === 'function') hook.cleanup(); }); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

function invitation(row: BulkInviteRow, settings: BulkInviteSettings): CloudUserInvite {
  return { inviteId: `id-${row.lineNumber}`, inviteCode: `SR-PRIVATE${row.lineNumber}`, email: row.email, displayName: row.displayName,
    role: settings.role, departmentId: settings.departmentId, managerId: settings.managerId,
    status: 'PENDING', invitedBy: 'admin-a', expiresAt: '2099-12-31T12:00:00Z' };
}
function propsFor(createInvite: BulkInvitePanelProps['createInvite'] = vi.fn(async (row, settings) => invitation(row, settings))): BulkInvitePanelProps {
  return {
    lang: 'vi', actorId: 'admin-a', canManage: true, isSessionCurrent: () => true,
    settings: { role: 'sales_executive', departmentId: 'sales', managerId: 'manager', expiresInDays: 7 },
    departmentName: 'Sales', directory: [
      { uid: 'manager', displayName: 'Manager', role: 'sales_manager', status: 'ACTIVE' },
      { uid: 'director', displayName: 'Director', role: 'executive_director', status: 'ACTIVE' },
    ], existingInvites: [], createInvite, onCreated: vi.fn(), onBusyChange: vi.fn(),
  };
}
function fill(props: BulkInvitePanelProps, input: string) {
  byId(render(props), 'bulk-invite-input').props.onChange({ target: { value: input } });
  return render(props);
}

beforeEach(() => {
  h.hooks.length = 0; h.effects.length = 0; h.stateWrites = 0;
  vi.stubGlobal('window', { location: { origin: 'https://example.test' } });
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});
afterEach(() => { unmount(); vi.unstubAllGlobals(); });

describe('bulk invitation panel actions and session privacy', () => {
  it('requires an eligible Admin configuration and a valid list before enabling create', () => {
    const props = propsFor();
    props.settings = { ...props.settings, role: 'super_admin' as any };
    expect(byId(fill(props, 'one@example.com'), 'bulk-invite-create').props.disabled).toBe(true);
    props.settings = { ...props.settings, role: 'sales_executive', managerId: 'director' };
    expect(byId(render(props), 'bulk-invite-create').props.disabled).toBe(true);
    props.canManage = false;
    expect(render(props)).toBeNull();
    expect(props.createInvite).not.toHaveBeenCalled();
  });

  it('applies edited assignments only to failed rows during retry', async () => {
    const create = vi.fn(async (row: BulkInviteRow, settings: BulkInviteSettings) => {
      if (row.email === 'b@example.com' && settings.role === 'sales_executive') throw new Error('Fixture failure');
      return invitation(row, settings);
    });
    const props = propsFor(create);
    byId(fill(props, 'a@example.com\nb@example.com'), 'bulk-invite-create').props.onClick();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await flush();
    let tree = render(props);
    expect(textOf(byId(tree, 'bulk-invite-summary'))).toContain('Đã tạo 1 · Thất bại 1');
    props.settings = { ...props.settings, role: 'sales_manager', managerId: 'director' };
    tree = render(props);
    byId(tree, 'bulk-invite-retry').props.onClick();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(3));
    await flush();
    expect(create.mock.calls.map(([row]) => row.email)).toEqual(['a@example.com', 'b@example.com', 'b@example.com']);
    expect(create.mock.calls[2][1]).toMatchObject({ role: 'sales_manager', managerId: 'director' });
    expect(props.onCreated).toHaveBeenCalledTimes(2);
    expect(textOf(byId(render(props), 'bulk-invite-summary'))).toContain('Đã tạo 2 · Thất bại 0');
  });

  it('clears the prior actor’s names, invite codes and clipboard fallback in the same component instance', async () => {
    const props = propsFor();
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('Clipboard blocked'));
    byId(fill(props, 'Private Person <private@example.com>'), 'bulk-invite-create').props.onClick();
    await vi.waitFor(() => expect(props.onCreated).toHaveBeenCalledOnce());
    let tree = render(props);
    byId(tree, 'bulk-invite-copy-all').props.onClick();
    await flush();
    tree = render(props);
    expect(textOf(tree)).toContain('SR-PRIVATE1');
    props.actorId = 'admin-b';
    tree = render(props);
    expect(byId(tree, 'bulk-invite-input').props.value).toBe('');
    expect(textOf(tree)).not.toContain('private@example.com');
    expect(textOf(tree)).not.toContain('SR-PRIVATE1');
    expect(byId(tree, 'bulk-invite-row-1')).toBeUndefined();
  });

  it('ignores a late committed row after actor switch and does not start the next row', async () => {
    const pending = deferred<CloudUserInvite>();
    const create = vi.fn(() => pending.promise);
    const props = propsFor(create);
    let tree = fill(props, 'private@example.com\nnext@example.com');
    byId(tree, 'bulk-invite-create').props.onClick();
    expect(create).toHaveBeenCalledOnce();
    props.actorId = 'admin-b';
    tree = render(props);
    const writes = h.stateWrites;
    pending.resolve(invitation({ lineNumber: 1, email: 'private@example.com', displayName: '', raw: '', validation: 'VALID' }, props.settings));
    await flush();
    expect(create).toHaveBeenCalledOnce();
    expect(props.onCreated).not.toHaveBeenCalled();
    expect(h.stateWrites).toBe(writes);
    expect(textOf(render(props))).not.toContain('private@example.com');
  });

  it('does not publish state or continue writing after unmount', async () => {
    const pending = deferred<CloudUserInvite>();
    const create = vi.fn(() => pending.promise);
    const props = propsFor(create);
    byId(fill(props, 'a@example.com\nb@example.com'), 'bulk-invite-create').props.onClick();
    unmount();
    const writes = h.stateWrites;
    pending.resolve(invitation({ lineNumber: 1, email: 'a@example.com', displayName: '', raw: '', validation: 'VALID' }, props.settings));
    await flush();
    expect(create).toHaveBeenCalledOnce();
    expect(props.onCreated).not.toHaveBeenCalled();
    expect(h.stateWrites).toBe(writes);
  });
});
