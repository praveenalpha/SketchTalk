import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { ApiError } from '../errors.js';

export type AuthenticatedUser = {
  uid: string;
  email?: string;
  emailVerified?: boolean;
};

const invalidTokenCodes = new Set([
  'auth/argument-error',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/invalid-id-token',
  'auth/tenant-id-mismatch',
  'auth/user-disabled',
  'auth/user-not-found',
]);

const unavailableCodes = new Set([
  'app/invalid-credential',
  'app/network-error',
  'auth/internal-error',
  'auth/network-request-failed',
]);

let adminAuth: ReturnType<typeof getAuth> | undefined;

function getFirebaseAdminAuth(): ReturnType<typeof getAuth> {
  if (adminAuth) return adminAuth;

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
    || process.env.GOOGLE_CLOUD_PROJECT?.trim();
  if (!projectId) {
    throw new ApiError(
      503,
      'firebase_auth_unavailable',
      'Authentication unavailable',
      'The authentication service is not configured.',
    );
  }

  try {
    const app = getApps().find((candidate) => candidate.name === '[DEFAULT]')
      ?? initializeApp({ credential: applicationDefault(), projectId });
    adminAuth = getAuth(app);
    return adminAuth;
  } catch {
    throw new ApiError(
      503,
      'firebase_auth_unavailable',
      'Authentication unavailable',
      'The authentication service is not configured.',
    );
  }
}

export async function verifyFirebaseIdToken(idToken: string): Promise<AuthenticatedUser> {
  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await getFirebaseAdminAuth().verifyIdToken(idToken);
  } catch (error) {
    if (error instanceof ApiError) throw error;

    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : '';

    if (invalidTokenCodes.has(code)) {
      throw new ApiError(401, 'invalid_token', 'Unauthorized', 'The bearer token is invalid or expired.');
    }
    if (unavailableCodes.has(code)) {
      throw new ApiError(
        503,
        'firebase_auth_unavailable',
        'Authentication unavailable',
        'The authentication service is temporarily unavailable.',
      );
    }

    throw error;
  }

  return {
    uid: decodedToken.uid,
    ...(decodedToken.email ? { email: decodedToken.email } : {}),
    ...(typeof decodedToken.email_verified === 'boolean' ? { emailVerified: decodedToken.email_verified } : {}),
  };
}
