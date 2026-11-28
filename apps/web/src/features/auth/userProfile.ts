import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { getFirebaseFirestore } from '../../lib/firebase';

/** Creates the small Firestore profile described in DATABASE_DESIGN.md. */
export async function ensureUserProfile(uid: string): Promise<void> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firebase is not configured.');

  const profileRef = doc(firestore, 'users', uid);
  await runTransaction(firestore, async (transaction) => {
    const snapshot = await transaction.get(profileRef);
    const existing = snapshot.data();

    transaction.set(profileRef, {
      schemaVersion: 1,
      createdAt: existing?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
      preferredLanguage: existing?.preferredLanguage ?? 'en',
      accountState: existing?.accountState ?? 'active',
    });
  });
}
