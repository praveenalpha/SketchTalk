import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

const requiredEnvironment = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  appId: 'VITE_FIREBASE_APP_ID',
} as const;

export type FirebaseWebSetup = {
  config: FirebaseOptions;
  missingVariables: string[];
  ready: boolean;
};

export function getFirebaseWebSetup(): FirebaseWebSetup {
  const values = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
  };

  const missingVariables = Object.entries(requiredEnvironment)
    .filter(([key]) => !values[key as keyof typeof values])
    .map(([, variable]) => variable);

  return {
    config: values,
    missingVariables,
    ready: missingVariables.length === 0,
  };
}

export function getFirebaseApp(): FirebaseApp | null {
  const setup = getFirebaseWebSetup();
  if (!setup.ready) return null;

  return getApps().length > 0 ? getApp() : initializeApp(setup.config);
}

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;

  const auth = getAuth(app);
  if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true' && !authEmulatorConnected) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    authEmulatorConnected = true;
  }
  return auth;
}

export function getFirebaseFirestore(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;

  const firestore = getFirestore(app);
  if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true' && !firestoreEmulatorConnected) {
    connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
    firestoreEmulatorConnected = true;
  }
  return firestore;
}

let authEmulatorConnected = false;
let firestoreEmulatorConnected = false;
