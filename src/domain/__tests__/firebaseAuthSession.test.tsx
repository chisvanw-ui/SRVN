import type { ReactElement } from 'react';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the provider's asynchronous observer with controlled Firebase promises.
// The hook harness exposes committed state without loading a DOM or real Firebase.
const harness = vi.hoisted(() => ({
  states: [] as unknown[], refs: [] as { current: unknown }[],
  stateIndex: 0, refIndex: 0, captureEffects: false,
  effects: [] as (() => unknown)[],
  observer: null as ((user: User | null) => void) | null,
  profileObserver: null as ((profile: any) => void) | null,
  auth: { currentUser: null as User | null },
  fetchProfile: vi.fn(), fetchPrivate: vi.fn(), signOut: vi.fn(), audit: vi.fn(),
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useState(initial: unknown) {
      const index = harness.stateIndex++;
      if (index >= harness.states.length) harness.states[index] = typeof initial === 'function' ? initial() : initial;
      return [harness.states[index], (next: unknown) => {
        harness.states[index] = typeof next === 'function' ? next(harness.states[index]) : next;
      }];
    },
    useRef(initial: unknown) {
      const index = harness.refIndex++;
      if (!harness.refs[index]) harness.refs[index] = { current: initial };
      return harness.refs[index];
    },
    useCallback(callback: unknown) { return callback; },
    useEffect(effect: () => unknown) { if (harness.captureEffects) harness.effects.push(effect); },
  };
});

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: vi.fn((_auth, observer) => { harness.observer = observer; return vi.fn(); }),
  createUserWithEmailAndPassword: vi.fn(), sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(), signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(), signOut: harness.signOut, updateProfile: vi.fn(),
}));

vi.mock('../../lib/firebase', () => ({ auth: harness.auth, googleProvider: {} }));
vi.mock('../../lib/cloudStore', () => ({
  fetchUserProfile: harness.fetchProfile, fetchUserPrivateInfo: harness.fetchPrivate,
  isBootstrappedAdminUser: () => false,
  acceptInviteAndCreateProfile: vi.fn(), ensureBootstrappedAdminActive: vi.fn(),
  fetchInviteForEmail: vi.fn(), isInviteExpired: vi.fn(), provisionBootstrappedAdmin: vi.fn(),
  registerPendingUser: vi.fn(),
  subscribeUserProfile: vi.fn((_uid, observer) => { harness.profileObserver = observer; return vi.fn(); }),
  writeCloudAuditLog: harness.audit,
}));

import { FirebaseAuthProvider, type useFirebaseAuth } from '../../store/FirebaseAuthContext';

function renderContext() {
  harness.stateIndex = 0;
  harness.refIndex = 0;
  const element = FirebaseAuthProvider({ children: null }) as ReactElement<{ value: ReturnType<typeof useFirebaseAuth> }>;
  return element.props.value;
}

const user = (uid: string) => ({ uid, email: `${uid}@example.com`, emailVerified: true }) as User;
const profile = (uid: string) => ({ uid, status: 'ACTIVE', displayName: uid, role: 'sales_executive', departmentId: 'sales' });
function emitUser(next: User | null) { harness.auth.currentUser = next; harness.observer!(next); }
async function flush() { await new Promise((resolve) => setImmediate(resolve)); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  harness.states.length = 0;
  harness.refs.length = 0;
  harness.effects.length = 0;
  harness.auth.currentUser = null;
  harness.profileObserver = null;
  harness.fetchProfile.mockReset();
  harness.fetchPrivate.mockReset().mockResolvedValue(null);
  harness.signOut.mockReset().mockImplementation(async () => emitUser(null));
  harness.audit.mockReset().mockResolvedValue(undefined);
  harness.captureEffects = true;
  renderContext();
  harness.captureEffects = false;
  harness.effects.forEach((effect) => effect());
});

describe('Firebase auth profile session boundaries', () => {
  it('clears the old active profile immediately while the next account is loading', async () => {
    harness.fetchProfile.mockResolvedValueOnce(profile('alice'));
    emitUser(user('alice'));
    await flush();
    expect(renderContext().authStatus).toBe('ACTIVE');

    const bob = deferred<unknown>();
    harness.fetchProfile.mockReturnValueOnce(bob.promise);
    emitUser(user('bob'));
    const loading = renderContext();
    expect(loading.firebaseUser?.uid).toBe('bob');
    expect(loading.profile).toBeNull();
    expect(loading.privateInfo).toBeNull();
    expect(loading.authStatus).toBe('LOADING');
    expect(loading.authReady).toBe(false);

    bob.resolve(profile('bob'));
    await flush();
    expect(renderContext().profile?.uid).toBe('bob');
    expect(renderContext().authStatus).toBe('ACTIVE');
  });

  it('ignores an old account failure instead of signing out the new active account', async () => {
    const alice = deferred<unknown>();
    harness.fetchProfile.mockReturnValueOnce(alice.promise).mockResolvedValueOnce(profile('bob'));
    emitUser(user('alice'));
    emitUser(user('bob'));
    await flush();
    alice.reject(new Error('PERMISSION_DENIED from old session'));
    await flush();
    const current = renderContext();
    expect(current.profile?.uid).toBe('bob');
    expect(current.authStatus).toBe('ACTIVE');
    expect(current.authError).toBe('');
  });

  it('does not mark a new session ready when an old hydration finishes first', async () => {
    const alice = deferred<unknown>();
    const bob = deferred<unknown>();
    harness.fetchProfile.mockReturnValueOnce(alice.promise).mockReturnValueOnce(bob.promise);
    emitUser(user('alice'));
    emitUser(user('bob'));
    alice.resolve(profile('alice'));
    await flush();
    expect(renderContext().authReady).toBe(false);
    expect(renderContext().profile).toBeNull();
    bob.resolve(profile('bob'));
    await flush();
    expect(renderContext().authReady).toBe(true);
  });

  it('rejects stale hydration even after the same UID signs out and back in', async () => {
    const oldAlice = deferred<unknown>();
    harness.fetchProfile.mockReturnValueOnce(oldAlice.promise).mockResolvedValueOnce({ ...profile('alice'), displayName: 'New session' });
    emitUser(user('alice'));
    emitUser(null);
    emitUser(user('alice'));
    await flush();
    oldAlice.resolve({ ...profile('alice'), displayName: 'Old session' });
    await flush();
    expect(renderContext().profile?.displayName).toBe('New session');
    expect(renderContext().authStatus).toBe('ACTIVE');
  });

  it('signs out without waiting for an offline audit write', async () => {
    harness.fetchProfile.mockResolvedValueOnce(profile('alice'));
    emitUser(user('alice'));
    await flush();
    const audit = deferred<void>();
    harness.audit.mockReturnValueOnce(audit.promise);
    await renderContext().signOutCloud();
    expect(harness.signOut).toHaveBeenCalledOnce();
    expect(renderContext().authStatus).toBe('SIGNED_OUT');
    expect(renderContext().profile).toBeNull();
    expect(renderContext().firebaseUser).toBeNull();
    audit.resolve();
  });

  it('does not reactivate a profile suspended by the live listener during hydration', async () => {
    const privateInfo = deferred<unknown>();
    harness.fetchProfile.mockResolvedValueOnce(profile('alice'));
    harness.fetchPrivate.mockReturnValueOnce(privateInfo.promise);
    emitUser(user('alice'));
    await flush();
    harness.effects.length = 0;
    harness.captureEffects = true;
    renderContext();
    harness.captureEffects = false;
    harness.effects.forEach((effect) => effect());
    harness.profileObserver!({ ...profile('alice'), status: 'SUSPENDED' });
    privateInfo.resolve(null);
    await flush();
    expect(renderContext().profile?.status).toBe('SUSPENDED');
    expect(renderContext().authStatus).toBe('SUSPENDED');
  });
});
