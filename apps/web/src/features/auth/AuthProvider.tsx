import {
  GoogleAuthProvider,
  onAuthStateChanged,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getFirebaseAuth, getFirebaseWebSetup } from '../../lib/firebase';

type AuthContextValue = {
  user: User | null;
  isLoading: boolean;
  isConfigured: boolean;
  signInError: string | null;
  signInWithGoogle: () => Promise<void>;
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

function shouldUseRedirect(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [signInError, setSignInError] = useState<string | null>(null);
  const { ready: isConfigured } = getFirebaseWebSetup();

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setIsLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setIsLoading(false);
      },
      () => {
        setUser(null);
        setIsLoading(false);
      },
    );

    void getRedirectResult(auth).catch((error: unknown) => {
      setSignInError(friendlyAuthError(error));
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSignInError(null);
    const auth = getFirebaseAuth();
    if (!auth) {
      setSignInError('Google sign-in is not connected yet. Please try again later.');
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
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isConfigured,
      signInError,
      signInWithGoogle,
      clearSignInError: () => setSignInError(null),
    }),
    [user, isLoading, isConfigured, signInError, signInWithGoogle],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider.');
  return context;
}
