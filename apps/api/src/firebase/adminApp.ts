import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import type { App } from 'firebase-admin/app';
import { ApiError } from '../errors.js';

export function getFirebaseAdminApp(): App {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
    || process.env.GOOGLE_CLOUD_PROJECT?.trim()
    || process.env.GCLOUD_PROJECT?.trim();

  if (!projectId) {
    throw new ApiError(
      503,
      'firebase_auth_unavailable',
      'Authentication unavailable',
      'The authentication service is not configured.',
    );
  }

  const existingApp = getApps().find((candidate) => candidate.name === '[DEFAULT]');
  if (existingApp) return existingApp;

  try {
    const usesEmulators = Boolean(
      process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST,
    );
    return initializeApp({
      projectId,
      ...(usesEmulators ? {} : { credential: applicationDefault() }),
    });
  } catch {
    throw new ApiError(
      503,
      'firebase_auth_unavailable',
      'Authentication unavailable',
      'The authentication service is not configured.',
    );
  }
}
