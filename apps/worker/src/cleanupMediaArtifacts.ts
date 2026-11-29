import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getPrivateArtifactStorage } from './generations/artifactStorage.js';

const projectId = process.env.FIREBASE_PROJECT_ID;
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required.');
initializeApp({ projectId, ...(emulatorHost ? {} : { credential: applicationDefault() }) });
const firestore = getFirestore();
const dueAt = Timestamp.now();
const leaseMs = 5 * 60_000;
const retryDelayMs = (attempt: number) => Math.min(24 * 60 * 60_000, 60_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 10));
const staleTempAgeMs = 24 * 60 * 60_000;

async function removeStaleTempDirectories(): Promise<number> {
  let removed = 0;
  const root = tmpdir();
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('sketchtalk-generation-')) continue;
    const path = join(root, entry.name);
    const metadata = await stat(path).catch(() => null);
    if (!metadata || Date.now() - metadata.mtimeMs < staleTempAgeMs) continue;
    await rm(path, { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}

async function scheduleExpiredArtifacts(): Promise<number> {
  const expired = await firestore.collectionGroup('generations')
    .where('status', '==', 'ready').where('artifactExpiresAt', '<=', dueAt).limit(100).get();
  let scheduled = 0;
  for (const snapshot of expired.docs) {
    const projectRef = snapshot.ref.parent.parent;
    const ownerUid = projectRef?.parent.parent?.id;
    if (!projectRef || !ownerUid || snapshot.get('ownerUid') !== ownerUid) continue;
    const projectIdValue = projectRef.id;
    const generationId = snapshot.id;
    const cleanupRef = firestore.collection('generationMediaCleanupQueue').doc(generationId);
    const queued = await firestore.runTransaction(async (transaction) => {
      const [generation, cleanup] = await Promise.all([transaction.get(snapshot.ref), transaction.get(cleanupRef)]);
      const expiry = generation.get('artifactExpiresAt');
      if (!generation.exists || generation.get('status') !== 'ready' || !(expiry instanceof Timestamp) || expiry.toMillis() > Date.now() || cleanup.exists) return false;
      transaction.update(snapshot.ref, {
        status: 'artifact_deleted', artifact: null, artifactExpiresAt: null,
        artifactDeletedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.create(cleanupRef, {
        ownerUid, projectId: projectIdValue, generationId,
        prefix: `private/${ownerUid}/${projectIdValue}/${generationId}/`,
        status: 'pending', attemptCount: 0, nextAttemptAt: Timestamp.now(), leaseUntil: null,
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (queued) scheduled += 1;
  }
  return scheduled;
}

async function claim(ref: FirebaseFirestore.DocumentReference): Promise<{ ownerUid: string; projectId: string; generationId: string; prefix: string; attemptCount: number } | null> {
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return null;
    const data = snapshot.data()!;
    const due = data.status === 'pending' && data.nextAttemptAt instanceof Timestamp && data.nextAttemptAt.toMillis() <= Date.now();
    const expired = data.status === 'processing' && data.leaseUntil instanceof Timestamp && data.leaseUntil.toMillis() <= Date.now();
    if (!due && !expired) return null;
    if (typeof data.ownerUid !== 'string' || typeof data.projectId !== 'string' || typeof data.generationId !== 'string' || typeof data.prefix !== 'string') {
      transaction.update(ref, { status: 'failed', lastErrorCode: 'invalid_cleanup_job', updatedAt: FieldValue.serverTimestamp() });
      return null;
    }
    const attemptCount = (Number.isSafeInteger(data.attemptCount) ? data.attemptCount as number : 0) + 1;
    transaction.update(ref, { status: 'processing', attemptCount, leaseUntil: Timestamp.fromMillis(Date.now() + leaseMs), updatedAt: FieldValue.serverTimestamp() });
    return { ownerUid: data.ownerUid, projectId: data.projectId, generationId: data.generationId, prefix: data.prefix, attemptCount };
  });
}

async function run(): Promise<void> {
  const staleTempDirectoriesRemoved = await removeStaleTempDirectories();
  const scheduled = await scheduleExpiredArtifacts();
  const [pending, expiredLeases] = await Promise.all([
    firestore.collection('generationMediaCleanupQueue').where('status', '==', 'pending').where('nextAttemptAt', '<=', dueAt).limit(100).get(),
    firestore.collection('generationMediaCleanupQueue').where('status', '==', 'processing').where('leaseUntil', '<=', dueAt).limit(100).get(),
  ]);
  const jobs = new Map([...pending.docs, ...expiredLeases.docs].map((snapshot) => [snapshot.id, snapshot.ref]));
  const storage = getPrivateArtifactStorage();
  let completed = 0;
  let deferred = 0;
  for (const ref of jobs.values()) {
    const job = await claim(ref);
    if (!job) continue;
    const expectedPrefix = `private/${job.ownerUid}/${job.projectId}/${job.generationId}/`;
    try {
      if (job.prefix !== expectedPrefix) throw new Error('cleanup_scope_invalid');
      await storage.deletePrefix(expectedPrefix);
      await ref.delete();
      completed += 1;
    } catch {
      await ref.update({ status: 'pending', nextAttemptAt: Timestamp.fromMillis(Date.now() + retryDelayMs(job.attemptCount)), leaseUntil: null, lastErrorCode: 'media_cleanup_failed', updatedAt: FieldValue.serverTimestamp() });
      deferred += 1;
    }
  }
  const severity = deferred > 0 ? 'WARNING' : 'INFO';
  console.info(JSON.stringify({ event: 'media_artifact_cleanup', severity, staleTempDirectoriesRemoved, scheduled, scanned: jobs.size, completed, deferred }));
  if (deferred > 0) process.exitCode = 1;
}

await run();
