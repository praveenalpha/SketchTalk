import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getPrivateArtifactStorage } from './generations/artifactStorage.js';

const projectId = process.env.FIREBASE_PROJECT_ID;
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required.');
initializeApp({ projectId, ...(emulatorHost ? {} : { credential: applicationDefault() }) });
const firestore = getFirestore();
const auth = getAuth();
const dueAt = Timestamp.now();
const leaseMs = 10 * 60_000;
const batchSize = 100;
const retryDelayMs = (attempt: number) => Math.min(24 * 60 * 60_000, 60_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 10));

type AccountDeletionJob = { uid: string; status: string; attemptCount: number; purgeAfter: Timestamp; nextAttemptAt: Timestamp; leaseUntil: Timestamp | null };

async function claimJob(ref: FirebaseFirestore.DocumentReference): Promise<AccountDeletionJob | null> {
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return null;
    const data = snapshot.data() as AccountDeletionJob;
    const due = data.status === 'scheduled' && data.nextAttemptAt instanceof Timestamp && data.nextAttemptAt.toMillis() <= Date.now()
      && data.purgeAfter instanceof Timestamp && data.purgeAfter.toMillis() <= Date.now();
    const expiredLease = data.status === 'processing' && data.leaseUntil instanceof Timestamp && data.leaseUntil.toMillis() <= Date.now();
    if (!due && !expiredLease) return null;
    if (typeof data.uid !== 'string' || data.uid !== ref.id) {
      transaction.update(ref, { status: 'failed', lastErrorCode: 'invalid_deletion_job', updatedAt: FieldValue.serverTimestamp() });
      return null;
    }
    const leaseUntil = Timestamp.fromMillis(Date.now() + leaseMs);
    const attemptCount = (Number.isSafeInteger(data.attemptCount) ? data.attemptCount : 0) + 1;
    transaction.update(ref, { status: 'processing', leaseUntil, attemptCount, updatedAt: FieldValue.serverTimestamp() });
    return { ...data, status: 'processing', leaseUntil, attemptCount };
  });
}

async function deleteAccount(ref: FirebaseFirestore.DocumentReference, job: AccountDeletionJob): Promise<void> {
  const profileRef = firestore.collection('users').doc(job.uid);
  const storage = getPrivateArtifactStorage();
  await storage.deletePrefix(`private/${job.uid}/`);
  for (const collectionName of ['productEvents', 'productFeedback']) {
    let query = firestore.collection(collectionName).where('ownerUid', '==', job.uid).limit(450);
    while (true) {
      const page = await query.get();
      if (page.empty) break;
      const batch = firestore.batch();
      for (const document of page.docs) batch.delete(document.ref);
      await batch.commit();
    }
  }
  const generationSnapshots = await firestore.collectionGroup('generations').where('ownerUid', '==', job.uid).get();
  const refs = generationSnapshots.docs.flatMap((generation) => [
    firestore.collection('generationQueue').doc(generation.id),
    firestore.collection('generationLookup').doc(generation.id),
    firestore.collection('generationMediaCleanupQueue').doc(generation.id),
  ]);
  for (let offset = 0; offset < refs.length; offset += 450) {
    const batch = firestore.batch();
    for (const generationRef of refs.slice(offset, offset + 450)) batch.delete(generationRef);
    await batch.commit();
  }
  await firestore.recursiveDelete(profileRef);
  try { await auth.deleteUser(job.uid); }
  catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code !== 'auth/user-not-found') throw error;
  }
  await ref.delete();
}

async function run(): Promise<void> {
  const [due, expired] = await Promise.all([
    firestore.collection('accountDeletionJobs').where('status', '==', 'scheduled').where('nextAttemptAt', '<=', dueAt).limit(batchSize).get(),
    firestore.collection('accountDeletionJobs').where('status', '==', 'processing').where('leaseUntil', '<=', dueAt).limit(batchSize).get(),
  ]);
  const refs = new Map([...due.docs, ...expired.docs].map((document) => [document.id, document.ref]));
  let completed = 0;
  let deferred = 0;
  for (const ref of refs.values()) {
    const job = await claimJob(ref);
    if (!job) continue;
    try { await deleteAccount(ref, job); completed += 1; }
    catch {
      await ref.update({
        status: 'scheduled', lastErrorCode: 'account_cleanup_failed',
        nextAttemptAt: Timestamp.fromMillis(Date.now() + retryDelayMs(job.attemptCount)),
        leaseUntil: null, updatedAt: FieldValue.serverTimestamp(),
      });
      deferred += 1;
    }
  }
  const severity = deferred > 0 ? 'WARNING' : 'INFO';
  console.info(JSON.stringify({ event: 'account_deletion_cleanup', severity, scanned: refs.size, completed, deferred }));
  if (deferred > 0) process.exitCode = 1;
}

await run();
