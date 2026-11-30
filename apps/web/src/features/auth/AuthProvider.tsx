import {
  GoogleAuthProvider,
  onAuthStateChanged,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getFirebaseAuth, getFirebaseWebSetup } from '../../lib/firebase';
import { ensureUserProfile, ProfileSetupTimeoutError, updateCreatorType, type CreatorType } from './userProfile';

type AuthContextValue = {
  user: User | null;
  creatorType: CreatorType | null;
  isLoading: boolean;
  isSigningIn: boolean;
  isConfigured: boolean;
  signInError: string | null;
  profileError: string | null;
  signInWithGoogle: () => Promise<void>;
  retryProfile: () => Promise<void>;
  saveCreatorType: (creatorType: CreatorType) => Promise<void>;
  signOut: () => Promise<void>;
  clearSignInError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String(error.code);
  }
  return undefined;
}

function friendlyAuthError(error: unknown): string {
  switch (errorCode(error)) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/redirect-cancelled-by-user':
      return 'Sign-in was cancelled. You can try again whenever you’re ready.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled for this Firebase project yet.';
    case 'auth/unauthorized-domain':
      return 'This website is not on the Firebase authorized-domains list yet.';
    case 'auth/network-request-failed':
      return 'We could not reach Google sign-in. Check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already uses this email with another sign-in method. Contact support to connect it.';
    default:
      return 'We could not sign you in right now. Please try again.';
  }
}

function friendlyProfileError(error: unknown): string {
  const code = errorCode(error);
  if (error instanceof ProfileSetupTimeoutError || code === 'unavailable' || code === 'deadline-exceeded') {
    return import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true'
      ? 'SketchTalk could not load your profile. Make sure the Firestore emulator is running, then retry.'
      : 'SketchTalk could not load your profile. Check your connection, then retry.';
  }
  if (code === 'permission-denied' || code === 'unauthenticated') {
    return 'SketchTalk could not access your profile. Sign out and back in, then retry if needed.';
  }
  return 'SketchTalk could not prepare your profile. Please retry.';
}

function shouldUseRedirect(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [creatorType, setCreatorType] = useState<CreatorType | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const profileRequest = useRef(0);
  const { ready: isConfigured } = getFirebaseWebSetup();

  const prepareProfile = useCallback(async (uid: string) => {
    const request = ++profileRequest.current;
    setIsLoading(true);
    setProfileError(null);

    try {
      const savedCreatorType = await ensureUserProfile(uid);
      if (request === profileRequest.current) setCreatorType(savedCreatorType);
    } catch (error) {
      if (request === profileRequest.current) setProfileError(friendlyProfileError(error));
    } finally {
      if (request === profileRequest.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setCreatorType(null);
      if (nextUser) {
        void prepareProfile(nextUser.uid);
        return;
      }

      profileRequest.current += 1;
      setProfileError(null);
      setIsLoading(false);
    }, () => {
      profileRequest.current += 1;
      setUser(null);
      setCreatorType(null);
      setProfileError(null);
      setSignInError('We could not restore your sign-in session. Please sign in again.');
      setIsLoading(false);
    });

    void getRedirectResult(auth).catch((error: unknown) => {
      setSignInError(friendlyAuthError(error));
    });

    return () => {
      profileRequest.current += 1;
      unsubscribe();
    };
  }, [prepareProfile]);

  const signInWithGoogle = useCallback(async () => {
    setSignInError(null);
    setIsSigningIn(true);
    const auth = getFirebaseAuth();
    if (!auth) {
      setSignInError('Google sign-in is not connected yet. Please try again later.');
      setIsSigningIn(false);
      return;
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      if (shouldUseRedirect()) {
        await signInWithRedirect(auth, provider);
      } else {
        await signInWithPopup(auth, provider);
      }
    } catch (error: unknown) {
      setSignInError(friendlyAuthError(error));
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const retryProfile = useCallback(async () => {
    if (user && getFirebaseAuth()?.currentUser?.uid === user.uid) await prepareProfile(user.uid);
  }, [prepareProfile, user]);

  const saveCreatorType = useCallback(async (nextCreatorType: CreatorType) => {
    if (!user) throw new Error('You must be signed in to save this preference.');
    await updateCreatorType(user.uid, nextCreatorType);
    setCreatorType(nextCreatorType);
  }, [user]);

  const signOut = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await firebaseSignOut(auth);
    setProfileError(null);
    setSignInError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      creatorType,
      isLoading,
      isSigningIn,
      isConfigured,
      signInError,
      profileError,
      signInWithGoogle,
      retryProfile,
      saveCreatorType,
      signOut,
      clearSignInError: () => setSignInError(null),
    }),
    [user, creatorType, isLoading, isSigningIn, isConfigured, signInError, profileError, signInWithGoogle, retryProfile, saveCreatorType, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
