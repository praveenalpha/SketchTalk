import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';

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

export function getFirebaseAuth(): Auth | null {
  const setup = getFirebaseWebSetup();
  if (!setup.ready) return null;

  const app = getApps().length > 0 ? getApp() : initializeApp(setup.config);
  return getAuth(app);
}
