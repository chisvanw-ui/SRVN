import type { User } from 'firebase/auth';

// Resolved ONLY by scripts/private-files-browser-smoke.mjs. No production import
// path points here, and these credentials are not accepted by a real backend.
export function fixtureUser(uid = 'files-fixture-admin'): User {
  return { uid, getIdToken: async () => 'isolated-private-files-fixture-token' } as unknown as User;
}
export const auth = { currentUser: fixtureUser() as User | null, authStateReady: async () => undefined };
