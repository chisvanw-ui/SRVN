import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  acceptInviteAndCreateProfile,
  ensureBootstrappedAdminActive,
  fetchInviteForEmail,
  fetchUserPrivateInfo,
  fetchUserProfile,
  isBootstrappedAdminUser,
  isInviteExpired,
  provisionBootstrappedAdmin,
  registerPendingUser,
  subscribeUserProfile,
  writeCloudAuditLog,
  type CloudUserInvite,
  type CloudUserPrivateInfo,
  type CloudUserProfile,
} from '../lib/cloudStore';
import type { RoleId } from '../domain/types';

export type CloudAuthStatus =
  | 'LOADING'
  | 'SIGNED_OUT'
  | 'NEEDS_EMAIL_VERIFICATION'
  | 'NEEDS_REGISTRATION'
  | 'PENDING'
  | 'SUSPENDED'
  | 'ACTIVE';

interface FirebaseAuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: CloudUserProfile | null;
  privateInfo: CloudUserPrivateInfo | null;
  pendingInvite: CloudUserInvite | null;
  inviteNotice: 'EXPIRED' | 'REVOKED' | 'ACCEPTED' | null;
  urlInviteCode: string;
  authStatus: CloudAuthStatus;
  authError: string;
  isBusy: boolean;
  isCloudAdmin: boolean;
  signInWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  signInWithEmail: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  sendVerificationEmail: () => Promise<{ ok: boolean; error?: string }>;
  checkEmailVerified: () => Promise<{ verified: boolean; error?: string }>;
  sendPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  acceptInviteRegistration: (input: {
    inviteCode: string;
    displayName: string;
    phone: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  completeRegistration: (input: {
    displayName: string;
    phone: string;
    departmentId: string;
    requestedRole: RoleId;
    note: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  refreshProfile: () => Promise<void>;
  signOutCloud: () => Promise<void>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

function readInitialInviteCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').trim().toUpperCase();
  } catch {
    return '';
  }
}

function formatAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email hoặc mật khẩu không đúng.';
    case 'auth/email-already-in-use':
      return 'Email công ty này đã được đăng ký. Vui lòng chuyển sang tab Đăng nhập.';
    case 'auth/weak-password':
      return 'Mật khẩu quá yếu. Vui lòng dùng ít nhất 6 ký tự.';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Định dạng email không hợp lệ.';
    case 'auth/too-many-requests':
      return 'Bạn đã thao tác quá nhiều lần. Vui lòng chờ vài phút rồi thử lại.';
    case 'auth/unauthorized-domain':
      return 'Tên miền hiện tại chưa được thêm vào Authorized domains trong Firebase Console.';
    case 'auth/unauthorized-continue-uri':
    case 'auth/invalid-continue-uri':
      return 'Đường dẫn quay lại chưa được cấp phép trong Firebase Console.';
    case 'auth/popup-closed-by-user':
      return 'Đã đóng cửa sổ đăng nhập Google.';
    case 'auth/popup-blocked':
      return 'Trình duyệt đã chặn cửa sổ bật lên Google. Vui lòng cho phép pop-up hoặc dùng Email/Mật khẩu.';
    case 'auth/operation-not-allowed':
      return 'Phương thức đăng nhập Email/Mật khẩu chưa được bật trong Firebase Console (Authentication → Sign-in method).';
    case 'auth/network-request-failed':
      return 'Không thể kết nối tới máy chủ xác thực Firebase. Vui lòng kiểm tra mạng.';
    default:
      return err instanceof Error ? err.message : 'Xác thực thất bại. Vui lòng thử lại.';
  }
}

function applyAuthLanguage() {
  try {
    const docLang = typeof document !== 'undefined' ? document.documentElement.lang : '';
    auth.languageCode = docLang === 'en' ? 'en' : 'vi';
  } catch {
    auth.languageCode = 'vi';
  }
}

function getSafeContinueUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const origin = window.location.origin;
    if (origin.startsWith('https://') || origin.startsWith('http://localhost')) {
      return origin;
    }
    return null;
  } catch {
    return null;
  }
}

async function sendVerificationSafely(user: User) {
  applyAuthLanguage();
  const continueUrl = getSafeContinueUrl();
  if (continueUrl) {
    try {
      await sendEmailVerification(user, { url: continueUrl, handleCodeInApp: false });
      return;
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code || '')
          : '';
      if (code !== 'auth/unauthorized-continue-uri' && code !== 'auth/invalid-continue-uri') {
        throw err;
      }
    }
  }
  await sendEmailVerification(user);
}

async function sendPasswordResetSafely(email: string) {
  applyAuthLanguage();
  const continueUrl = getSafeContinueUrl();
  if (continueUrl) {
    try {
      await sendPasswordResetEmail(auth, email, { url: continueUrl, handleCodeInApp: false });
      return;
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code || '')
          : '';
      if (code !== 'auth/unauthorized-continue-uri' && code !== 'auth/invalid-continue-uri') {
        throw err;
      }
    }
  }
  await sendPasswordResetEmail(auth, email);
}

export const FirebaseAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfileState] = useState<CloudUserProfile | null>(null);
  const latestProfileRef = useRef<CloudUserProfile | null>(null);
  const profileRevisionRef = useRef(0);
  const setProfile = useCallback((next: CloudUserProfile | null) => {
    latestProfileRef.current = next;
    setProfileState(next);
  }, []);
  const [privateInfo, setPrivateInfo] = useState<CloudUserPrivateInfo | null>(null);
  const [pendingInvite, setPendingInvite] = useState<CloudUserInvite | null>(null);
  const [inviteNotice, setInviteNotice] = useState<'EXPIRED' | 'REVOKED' | 'ACCEPTED' | null>(null);
  const [urlInviteCode] = useState<string>(() => readInitialInviteCodeFromUrl());
  const [authStatus, setAuthStatus] = useState<CloudAuthStatus>('LOADING');
  const [authError, setAuthError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const sessionUidRef = useRef<string | null>(null);
  const sessionGenerationRef = useRef(0);
  const inFlightHydrationRef = useRef<{
    uid: string;
    generation: number;
    promise: Promise<{ ok: boolean; error?: string }>;
  } | null>(null);

  const hydrateUserProfile = useCallback(
    async (user: User | null): Promise<{ ok: boolean; error?: string }> => {
      const requestedUid = user?.uid ?? null;
      const changedSession = { ok: false, error: 'Phiên đăng nhập đã thay đổi.' };
      if ((auth.currentUser?.uid ?? null) !== requestedUid) return changedSession;
      if (sessionUidRef.current !== requestedUid) {
        sessionUidRef.current = requestedUid;
        sessionGenerationRef.current += 1;
        inFlightHydrationRef.current = null;
        setProfile(null);
        setPrivateInfo(null);
        setPendingInvite(null);
        setInviteNotice(null);
        setAuthReady(false);
        setAuthStatus(user ? 'LOADING' : 'SIGNED_OUT');
      }
      const generation = sessionGenerationRef.current;
      const isCurrentSession = () => sessionGenerationRef.current === generation &&
        (auth.currentUser?.uid ?? null) === requestedUid;
      if (!user) {
        inFlightHydrationRef.current = null;
        setProfile(null);
        setPrivateInfo(null);
        setPendingInvite(null);
        setInviteNotice(null);
        setAuthStatus('SIGNED_OUT');
        setAuthReady(true);
        return { ok: true };
      }

      // Firestore rules require email_verified == true for every authenticated read/write
      if (!user.emailVerified) {
        inFlightHydrationRef.current = null;
        setProfile(null);
        setPrivateInfo(null);
        setPendingInvite(null);
        setInviteNotice(null);
        setAuthStatus('NEEDS_EMAIL_VERIFICATION');
        setAuthReady(true);
        return { ok: true };
      }

      if (inFlightHydrationRef.current?.uid === user.uid && inFlightHydrationRef.current.generation === generation) {
        return inFlightHydrationRef.current.promise;
      }

      const profileRevision = profileRevisionRef.current;
      const isCurrentHydration = () => isCurrentSession() && profileRevisionRef.current === profileRevision;
      const work = (async (): Promise<{ ok: boolean; error?: string }> => {
        try {
          let existingProfile = await fetchUserProfile(user.uid);
          if (!isCurrentHydration()) return changedSession;
          if (!existingProfile && isBootstrappedAdminUser(user)) {
            existingProfile = await provisionBootstrappedAdmin(user);
          } else if (existingProfile && isBootstrappedAdminUser(user)) {
            existingProfile = await ensureBootstrappedAdminActive(user, existingProfile);
          }

          if (!isCurrentHydration()) return changedSession;
          if (!existingProfile || existingProfile.status === 'PENDING') {
            setProfile(existingProfile);
            const privateProfile = existingProfile ? await fetchUserPrivateInfo(user.uid).catch(() => null) : null;
            if (!isCurrentHydration()) return changedSession;
            setPrivateInfo(privateProfile);
            const invite = user.email ? await fetchInviteForEmail(user.email) : null;
            if (!isCurrentHydration()) return changedSession;
            if (invite && invite.status === 'PENDING' && !isInviteExpired(invite)) {
              setPendingInvite(invite);
              setInviteNotice(null);
              setAuthStatus('NEEDS_REGISTRATION');
            } else {
              setPendingInvite(null);
              setInviteNotice(invite ? invite.status === 'PENDING' ? 'EXPIRED' : invite.status : null);
              setAuthStatus(existingProfile ? 'PENDING' : 'NEEDS_REGISTRATION');
            }
            setAuthReady(true);
            return { ok: true };
          }

          setPendingInvite(null);
          setInviteNotice(null);
          setProfile(existingProfile);
          try {
            const priv = await fetchUserPrivateInfo(user.uid);
            if (!isCurrentHydration()) return changedSession;
            setPrivateInfo(priv);
          } catch {
            if (!isCurrentHydration()) return changedSession;
            setPrivateInfo(null);
          }
          if (!isCurrentHydration()) return changedSession;

          if (existingProfile.status === 'ACTIVE') {
            setAuthStatus('ACTIVE');
          } else if (existingProfile.status === 'SUSPENDED') {
            setAuthStatus('SUSPENDED');
          } else {
            setAuthStatus('PENDING');
          }
          return { ok: true };
        } catch (err) {
          if (!isCurrentHydration()) return changedSession;
          const raw = err instanceof Error ? err.message : 'Unable to load cloud user profile.';
          const friendly =
            raw.includes('permission') || raw.includes('PERMISSION_DENIED')
              ? 'Không thể tải hồ sơ quyền truy cập trên Firestore (permission denied). Vui lòng kiểm tra email đã xác minh và thử đăng nhập lại.'
              : raw;
          setAuthError(friendly);
          setAuthStatus('SIGNED_OUT');
          return { ok: false, error: friendly };
        } finally {
          if (inFlightHydrationRef.current?.uid === user.uid && inFlightHydrationRef.current.generation === generation) {
            inFlightHydrationRef.current = null;
          }
          if (isCurrentSession()) setAuthReady(true);
        }
      })();

      inFlightHydrationRef.current = { uid: user.uid, generation, promise: work };
      return work;
    },
    []
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthError('');
      void hydrateUserProfile(user);
    });
    return () => unsub();
  }, [hydrateUserProfile]);

  // Keep access changes visible without waiting for another sign-in or a manual refresh.
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || !firebaseUser?.emailVerified || profile?.uid !== uid) return;
    const generation = sessionGenerationRef.current;
    const isCurrentSession = () => sessionGenerationRef.current === generation && auth.currentUser?.uid === uid;
    return subscribeUserProfile(uid, (next) => {
      if (!isCurrentSession()) return;
      const previous = latestProfileRef.current;
      if (next?.status !== previous?.status || next?.role !== previous?.role ||
          next?.departmentId !== previous?.departmentId || next?.managerId !== previous?.managerId) profileRevisionRef.current += 1;
      setProfile(next);
      setAuthReady(true);
      if (!next) {
        setPrivateInfo(null);
        setPendingInvite(null);
        setAuthStatus('NEEDS_REGISTRATION');
      } else if (next.status === 'ACTIVE' || next.status === 'SUSPENDED') {
        setPendingInvite(null);
        setInviteNotice(null);
        setAuthStatus(next.status);
      } else {
        setAuthStatus((previous) => previous === 'NEEDS_REGISTRATION' ? previous : 'PENDING');
      }
    }, () => {
      if (!isCurrentSession()) return;
      profileRevisionRef.current += 1;
      setProfile(null);
      setAuthReady(true);
      setPrivateInfo(null);
      setPendingInvite(null);
      setAuthError('Không thể xác minh quyền truy cập mới nhất. Vui lòng đăng nhập lại.');
      setAuthStatus('SIGNED_OUT');
    });
  }, [firebaseUser?.uid, firebaseUser?.emailVerified, profile?.uid]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError('');
    setIsBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await cred.user.getIdToken(true);
      return await hydrateUserProfile(cred.user);
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsBusy(false);
    }
  }, [hydrateUserProfile]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError('');
    setIsBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      await cred.user.reload();
      await cred.user.getIdToken(true);
      return await hydrateUserProfile(cred.user);
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsBusy(false);
    }
  }, [hydrateUserProfile]);

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      setAuthError('');
      setIsBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName?.trim()) {
          try {
            await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) });
          } catch {
            // Non-fatal
          }
        }
        await sendVerificationSafely(cred.user);
        setFirebaseUser(cred.user);
        setAuthStatus('NEEDS_EMAIL_VERIFICATION');
        return { ok: true };
      } catch (err) {
        const msg = formatAuthError(err);
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        setIsBusy(false);
      }
    },
    []
  );

  const sendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return { ok: false, error: 'Chưa có tài khoản đăng nhập.' };
    setAuthError('');
    setIsBusy(true);
    try {
      await sendVerificationSafely(auth.currentUser);
      return { ok: true };
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsBusy(false);
    }
  }, []);

  const checkEmailVerified = useCallback(async () => {
    if (!auth.currentUser) return { verified: false, error: 'Chưa có tài khoản đăng nhập.' };
    setAuthError('');
    setIsBusy(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      setFirebaseUser(auth.currentUser);
      if (auth.currentUser.emailVerified) {
        await hydrateUserProfile(auth.currentUser);
        return { verified: true };
      }
      return {
        verified: false,
        error: 'Email vẫn chưa được xác minh. Vui lòng mở hộp thư (kể cả Spam) và nhấn vào liên kết xác minh.',
      };
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { verified: false, error: msg };
    } finally {
      setIsBusy(false);
    }
  }, [hydrateUserProfile]);

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError('');
    setIsBusy(true);
    try {
      await sendPasswordResetSafely(email.trim());
      return { ok: true };
    } catch (err) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsBusy(false);
    }
  }, []);

  const acceptInviteRegistration = useCallback(
    async (input: { inviteCode: string; displayName: string; phone: string }) => {
      if (!firebaseUser) return { ok: false, error: 'Chưa đăng nhập tài khoản công ty.' };
      if (!pendingInvite) {
        return {
          ok: false,
          error: 'Không tìm thấy lời mời còn hiệu lực gắn với email này.',
        };
      }
      const generation = sessionGenerationRef.current;
      const isCurrentSession = () => sessionGenerationRef.current === generation && auth.currentUser?.uid === firebaseUser.uid;
      const changedSession = { ok: false, error: 'Phiên đăng nhập đã thay đổi.' };
      if (!isCurrentSession()) return changedSession;
      setAuthError('');
      setIsBusy(true);
      try {
        await firebaseUser.reload();
        await firebaseUser.getIdToken(true);
        if (!isCurrentSession()) return changedSession;
        const created = await acceptInviteAndCreateProfile({
          user: firebaseUser,
          invite: pendingInvite,
          inviteCodeInput: input.inviteCode,
          displayName: input.displayName,
          phone: input.phone,
        });
        if (!isCurrentSession()) return changedSession;
        setProfile(created);
        setPendingInvite(null);
        setInviteNotice(null);
        setAuthStatus('ACTIVE');
        try {
          if (window.location.search.includes('invite=')) {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('invite');
            window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
          }
          await writeCloudAuditLog({
            actorUid: firebaseUser.uid,
            actorName: created.displayName,
            actorRole: created.role,
            module: 'auth',
            action: 'INVITE_ACCEPTED',
            summary: `${created.displayName} activated account via Admin invitation (${created.role}).`,
            severity: 'INFO',
          });
        } catch {
          // Non-fatal
        }
        return { ok: true };
      } catch (err) {
        if (!isCurrentSession()) return changedSession;
        const msg = err instanceof Error ? err.message : 'Không thể kích hoạt lời mời.';
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        if (isCurrentSession()) setIsBusy(false);
      }
    },
    [firebaseUser, pendingInvite]
  );

  const completeRegistration = useCallback(
    async (input: {
      displayName: string;
      phone: string;
      departmentId: string;
      requestedRole: RoleId;
      note: string;
    }) => {
      if (!firebaseUser) return { ok: false, error: 'No signed-in account.' };
      const generation = sessionGenerationRef.current;
      const isCurrentSession = () => sessionGenerationRef.current === generation && auth.currentUser?.uid === firebaseUser.uid;
      const changedSession = { ok: false, error: 'Phiên đăng nhập đã thay đổi.' };
      if (!isCurrentSession()) return changedSession;
      setAuthError('');
      setIsBusy(true);
      try {
        const created = await registerPendingUser({
          user: firebaseUser,
          displayName: input.displayName,
          phone: input.phone,
          departmentId: input.departmentId,
          requestedRole: input.requestedRole,
          note: input.note,
        });
        if (!isCurrentSession()) return changedSession;
        setProfile(created);
        setAuthStatus('PENDING');
        return { ok: true };
      } catch (err) {
        if (!isCurrentSession()) return changedSession;
        const msg = err instanceof Error ? err.message : 'Registration failed.';
        setAuthError(msg);
        return { ok: false, error: msg };
      } finally {
        if (isCurrentSession()) setIsBusy(false);
      }
    },
    [firebaseUser]
  );

  const refreshProfile = useCallback(async () => {
    if (!firebaseUser) return;
    setAuthError('');
    setIsBusy(true);
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      await hydrateUserProfile(firebaseUser);
    } finally {
      setIsBusy(false);
    }
  }, [firebaseUser, hydrateUserProfile]);

  const signOutCloud = useCallback(async () => {
    const signingOutUid = firebaseUser?.uid ?? null;
    if ((auth.currentUser?.uid ?? null) !== signingOutUid) return;
    setIsBusy(true);
    sessionGenerationRef.current += 1;
    const generation = sessionGenerationRef.current;
    inFlightHydrationRef.current = null;
    setProfile(null);
    setPrivateInfo(null);
    setPendingInvite(null);
    setInviteNotice(null);
    setAuthStatus('SIGNED_OUT');
    setAuthReady(true);
    try {
      if (firebaseUser && profile?.uid === firebaseUser.uid && profile.status === 'ACTIVE') {
        // Offline Firestore writes may stay pending; auditing must never delay sign-out.
        void writeCloudAuditLog({
          actorUid: firebaseUser.uid,
          actorName: profile.displayName,
          actorRole: profile.role,
          module: 'auth',
          action: 'CLOUD_SIGN_OUT',
          summary: `${profile.displayName} signed out of Firebase cloud session.`,
          severity: 'INFO',
        }).catch(() => { /* Best-effort audit only. */ });
      }
      await firebaseSignOut(auth);
      if (!auth.currentUser) setFirebaseUser(null);
    } catch (err) {
      if (sessionGenerationRef.current === generation) setAuthError(formatAuthError(err));
    } finally {
      if (sessionGenerationRef.current === generation || !auth.currentUser) setIsBusy(false);
    }
  }, [firebaseUser, profile]);

  const isCloudAdmin = Boolean(
    profile?.status === 'ACTIVE' &&
      (profile.role === 'super_admin' || isBootstrappedAdminUser(firebaseUser))
  );

  return (
    <FirebaseAuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        privateInfo,
        pendingInvite,
        inviteNotice,
        urlInviteCode,
        authStatus,
        authError,
        isBusy,
        isCloudAdmin,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendVerificationEmail,
        checkEmailVerified,
        sendPasswordReset,
        acceptInviteRegistration,
        completeRegistration,
        refreshProfile,
        signOutCloud,
      }}
    >
      {children}
    </FirebaseAuthContext.Provider>
  );
};

export function useFirebaseAuth() {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseAuthProvider');
  }
  return ctx;
}
