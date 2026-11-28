import { doc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getFirebaseFirestore } from '../../lib/firebase';

export const creatorTypes = ['educator', 'developer', 'storyteller', 'other'] as const;
export type CreatorType = (typeof creatorTypes)[number];

/** Creates the small Firestore profile described in DATABASE_DESIGN.md. */
export async function ensureUserProfile(uid: string): Promise<CreatorType | null> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firebase is not configured.');

  const profileRef = doc(firestore, 'users', uid);
  return runTransaction(firestore, async (transaction) => {
    const snapshot = await transaction.get(profileRef);
    const existing = snapshot.data();
    const creatorType = creatorTypes.find((value) => value === existing?.creatorType) ?? null;

    transaction.set(profileRef, {
      schemaVersion: 1,
      createdAt: existing?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
      preferredLanguage: existing?.preferredLanguage ?? 'en',
      accountState: existing?.accountState ?? 'active',
      ...(creatorType ? { creatorType } : {}),
    });

    return creatorType;
  });
}

export async function updateCreatorType(uid: string, creatorType: CreatorType): Promise<void> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firebase is not configured.');

  await updateDoc(doc(firestore, 'users', uid), {
    creatorType,
    updatedAt: serverTimestamp(),
  });
}
