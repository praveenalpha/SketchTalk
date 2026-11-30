import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getPrivateArtifactStorage } from './generations/artifactStorage.js';

const projectId = process.env.FIREBASE_PROJECT_ID;
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required.');

initializeApp({ projectId, ...(emulatorHost ? {} : { credential: applicationDefault() }) });
const firestore = getFirestore();
const now = Timestamp.now();
const leaseMs = 5 * 60_000;
const batchSize = 100;

type DeletionJob = {
  ownerUid: string;
  projectId: string;
  status: string;
  attemptCount: number;
  purgeAfter: Timestamp;
  nextAttemptAt: Timestamp;
  leaseUntil: Timestamp | null;
};

function retryDelayMs(attempt: number): number {
  return Math.min(24 * 60 * 60_000, 60_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 10));
}

async function claimJob(ref: FirebaseFirestore.DocumentReference): Promise<DeletionJob | null> {
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return null;
    const data = snapshot.data() as DeletionJob;
    const due = data.status === 'scheduled' && data.nextAttemptAt instanceof Timestamp && data.nextAttemptAt.toMillis() <= Date.now();
    const expiredLease = data.status === 'processing' && data.leaseUntil instanceof Timestamp && data.leaseUntil.toMillis() <= Date.now();
    if (!due && !expiredLease) return null;
    const leaseUntil = Timestamp.fromMillis(Date.now() + leaseMs);
    transaction.update(ref, {
      status: 'processing',
      leaseUntil,
      attemptCount: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ...data, status: 'processing', leaseUntil, attemptCount: data.attemptCount + 1 };
  });
}

async function markRetry(ref: FirebaseFirestore.DocumentReference, code: string, attempt: number): Promise<void> {
  const delay = retryDelayMs(attempt);
  await ref.update({
    status: 'scheduled',
    lastErrorCode: code,
    nextAttemptAt: Timestamp.fromMillis(Date.now() + delay),
    leaseUntil: null,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

async function purgeProject(jobRef: FirebaseFirestore.DocumentReference, job: DeletionJob): Promise<void> {
  const projectRef = firestore.collection('users').doc(job.ownerUid).collection('projects').doc(job.projectId);
  const generationSnapshots = await projectRef.collection('generations').get();
  const storage = getPrivateArtifactStorage();
  try {
    await storage.deletePrefix(`private/${job.ownerUid}/${job.projectId}/artwork/`);
    for (const generation of generationSnapshots.docs) {
      const artifact: unknown = generation.get('artifact');
      const generationPrefix = `private/${job.ownerUid}/${job.projectId}/${generation.id}/`;
      if (typeof artifact === 'object' && artifact !== null) {
        const record = artifact as Record<string, unknown>;
        if (typeof record.objectKey === 'string' && !record.objectKey.startsWith(generationPrefix)) throw new Error('artifact_key_scope_invalid');
        if (typeof record.captions === 'object' && record.captions !== null) {
          const captions = record.captions as Record<string, unknown>;
          if (typeof captions.objectKey === 'string' && !captions.objectKey.startsWith(generationPrefix)) throw new Error('caption_key_scope_invalid');
        }
      }
      // Always remove the scoped prefix, including when a prior artifact deletion
      // cleared its metadata but its queued storage cleanup has not succeeded.
      await storage.deletePrefix(generationPrefix);
    }
  } catch {
    await markRetry(jobRef, 'media_cleanup_failed', job.attemptCount);
    return;
  }

  for (const collectionName of ['productEvents', 'productFeedback']) {
    let query = firestore.collection(collectionName).where('ownerUid', '==', job.ownerUid)
      .where('projectId', '==', job.projectId).limit(450);
    while (true) {
      const page = await query.get();
      if (page.empty) break;
      const batch = firestore.batch();
      for (const document of page.docs) batch.delete(document.ref);
      await batch.commit();
    }
  }

  const queueRefs = generationSnapshots.docs.flatMap((generation) => [
    firestore.collection('generationQueue').doc(generation.id),
    firestore.collection('generationLookup').doc(generation.id),
    firestore.collection('generationMediaCleanupQueue').doc(generation.id),
  ]);
  for (let offset = 0; offset < queueRefs.length; offset += 450) {
    const queueBatch = firestore.batch();
    for (const ref of queueRefs.slice(offset, offset + 450)) queueBatch.delete(ref);
    await queueBatch.commit();
  }

  await firestore.recursiveDelete(projectRef);
  await jobRef.update({
    status: 'completed',
    completedAt: FieldValue.serverTimestamp(),
    leaseUntil: null,
    lastErrorCode: null,
    updatedAt: FieldValue.serverTimestamp(),
  });
}

async function run(): Promise<void> {
  if (emulatorHost) console.info(JSON.stringify({ event: 'project_cleanup_environment', severity: 'INFO', firestoreEmulator: true }));
  const due = await firestore.collectionGroup('projectDeletionJobs')
    .where('status', '==', 'scheduled')
    .where('nextAttemptAt', '<=', now)
    .limit(batchSize)
    .get();
  const expired = await firestore.collectionGroup('projectDeletionJobs')
    .where('status', '==', 'processing')
    .where('leaseUntil', '<=', now)
    .limit(batchSize)
    .get();
  const refs = new Map([...due.docs, ...expired.docs].map((doc) => [doc.ref.path, doc.ref]));
  let completed = 0;
  let deferred = 0;
  for (const ref of refs.values()) {
    const job = await claimJob(ref);
    if (!job) continue;
    try {
      await purgeProject(ref, job);
      const after = await ref.get();
      if (after.get('status') === 'completed') completed += 1;
      else deferred += 1;
    } catch {
      await markRetry(ref, 'cleanup_failed', job.attemptCount);
      deferred += 1;
    }
  }
  const severity = deferred > 0 ? 'WARNING' : 'INFO';
  console.info(JSON.stringify({ event: 'project_deletion_cleanup', severity, scanned: refs.size, completed, deferred }));
  if (deferred > 0) process.exitCode = 1;
}

await run();
