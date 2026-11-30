import { doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getFirebaseFirestore } from '../../lib/firebase';

export const creatorTypes = ['educator', 'developer', 'storyteller', 'other'] as const;
export type CreatorType = (typeof creatorTypes)[number];

export class ProfileSetupTimeoutError extends Error {}

const profileSetupTimeoutMs = 10_000;

/** Creates the small Firestore profile described in DATABASE_DESIGN.md. */
export async function ensureUserProfile(uid: string): Promise<CreatorType | null> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firebase is not configured.');

  const profileRef = doc(firestore, 'users', uid);
  const deadline = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new ProfileSetupTimeoutError('Firestore profile setup timed out.');
      deadline.abort(error);
      reject(error);
    }, profileSetupTimeoutMs);
  });

  try {
    const setup = runTransaction(firestore, async (transaction) => {
      deadline.signal.throwIfAborted();
      const snapshot = await transaction.get(profileRef);
      deadline.signal.throwIfAborted();

      if (snapshot.exists()) {
        return creatorTypes.find((value) => value === snapshot.data().creatorType) ?? null;
      }

      transaction.set(profileRef, {
        schemaVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        preferredLanguage: 'en',
        accountState: 'active',
      });

      return null;
    });
    return await Promise.race([setup, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function updateCreatorType(uid: string, creatorType: CreatorType): Promise<void> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firebase is not configured.');

  await updateDoc(doc(firestore, 'users', uid), {
    creatorType,
    updatedAt: serverTimestamp(),
  });
}
