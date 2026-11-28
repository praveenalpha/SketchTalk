import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { ApiError } from '../errors.js';
import { getFirebaseAdminApp } from './adminApp.js';

let firestore: Firestore | undefined;

/** Returns the Admin Firestore client. FIRESTORE_EMULATOR_HOST redirects it locally. */
export function getFirebaseAdminFirestore(): Firestore {
  if (firestore) return firestore;

  try {
    firestore = getFirestore(getFirebaseAdminApp());
    return firestore;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'firebase_auth_unavailable') {
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'The database service is not configured.',
      );
    }
    throw new ApiError(
      503,
      'firestore_unavailable',
      'Database unavailable',
      'The database service is not configured.',
    );
  }
}
