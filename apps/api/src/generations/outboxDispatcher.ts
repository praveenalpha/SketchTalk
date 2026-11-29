import { CloudTasksClient } from '@google-cloud/tasks';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const cloudTasksClient = new CloudTasksClient();
const generationIdPattern = /^gen_[A-Za-z0-9_-]{16}$/u;
const projectIdPattern = /^prj_[A-Za-z0-9_-]{16}$/u;
const dispatchRetryBaseMs = 10_000;
const dispatchRetryMaxMs = 5 * 60_000;
const dispatchWatchdogMs = 5 * 60_000;

type CloudTasksConfig = {
  project: string;
  location: string;
  queue: string;
  workerUrl: string;
  serviceAccountEmail: string;
};

function getCloudTasksConfig(): CloudTasksConfig | null {
  const { CLOUD_TASKS_PROJECT_ID: project, CLOUD_TASKS_LOCATION: location, CLOUD_TASKS_QUEUE: queue,
    GENERATION_WORKER_URL: workerUrl, GENERATION_WORKER_SERVICE_ACCOUNT: serviceAccountEmail } = process.env;
  if (!project || !location || !queue || !workerUrl || !serviceAccountEmail) return null;
  return { project, location, queue, workerUrl: workerUrl.replace(/\/+$/u, ''), serviceAccountEmail };
}

async function markTaskDispatched(queueRef: FirebaseFirestore.DocumentReference, nextAttemptAt: Timestamp): Promise<void> {
  await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(queueRef);
    if (!snapshot.exists || snapshot.get('dispatchState') === 'completed') return;
    transaction.set(queueRef, {
      dispatchState: 'dispatched',
      dispatchedAt: FieldValue.serverTimestamp(),
      nextAttemptAt,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

export function isCloudTasksGenerationDispatchConfigured(): boolean {
  return getCloudTasksConfig() !== null;
}

async function createGenerationTask(projectId: string, generationId: string): Promise<boolean> {
  const config = getCloudTasksConfig();
  if (!config) return false;
  const db = getFirebaseAdminFirestore();
  const queueRef = db.collection('generationQueue').doc(generationId);
  const parent = cloudTasksClient.queuePath(config.project, config.location, config.queue);
  const body = Buffer.from(JSON.stringify({ projectId, generationId })).toString('base64');
  const nextWatchAt = Timestamp.fromMillis(Date.now() + dispatchWatchdogMs);
  try {
    await cloudTasksClient.createTask({
      parent,
      task: {
        name: `${parent}/tasks/${generationId}`,
        httpRequest: {
          httpMethod: 'POST',
          url: `${config.workerUrl}/tasks/generate`,
          headers: { 'Content-Type': 'application/json' },
          body,
          oidcToken: { serviceAccountEmail: config.serviceAccountEmail, audience: config.workerUrl },
        },
      },
    });
    await markTaskDispatched(queueRef, nextWatchAt);
    return true;
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 6 || code === 'ALREADY_EXISTS') {
      await markTaskDispatched(queueRef, nextWatchAt);
      return true;
    }
    return false;
  }
}

export async function dispatchGenerationTaskNow(projectId: string, generationId: string): Promise<boolean> {
  return createGenerationTask(projectId, generationId);
}

function retryAt(attempt: number): Timestamp {
  const delay = Math.min(dispatchRetryMaxMs, dispatchRetryBaseMs * 2 ** Math.min(Math.max(attempt - 1, 0), 5));
  return Timestamp.fromMillis(Date.now() + delay);
}

async function recordDispatchFailure(queueRef: FirebaseFirestore.DocumentReference): Promise<void> {
  await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(queueRef);
    if (!snapshot.exists || snapshot.get('dispatchState') === 'completed') return;
    const attempt = Number.isSafeInteger(snapshot.get('dispatchFailureCount')) ? snapshot.get('dispatchFailureCount') as number : 0;
    transaction.set(queueRef, {
      dispatchState: 'pending',
      dispatchFailureCount: attempt + 1,
      lastDispatchErrorCode: 'cloud_tasks_unavailable',
      nextAttemptAt: retryAt(attempt + 1),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

async function inspectGeneration(projectId: string, generationId: string): Promise<'dispatch' | 'active' | 'terminal' | 'invalid'> {
  if (!projectIdPattern.test(projectId) || !generationIdPattern.test(generationId)) return 'invalid';
  const db = getFirebaseAdminFirestore();
  const lookup = await db.collection('generationLookup').doc(generationId).get();
  if (!lookup.exists || lookup.get('projectId') !== projectId || typeof lookup.get('ownerUid') !== 'string') return 'invalid';
  const generation = await db.collection('users').doc(lookup.get('ownerUid') as string)
    .collection('projects').doc(projectId).collection('generations').doc(generationId).get();
  if (!generation.exists) return 'terminal';
  const status = generation.get('status');
  if (status === 'ready' || status === 'artifact_deleted' || (status === 'failed' && generation.get('retryable') !== true)) return 'terminal';
  if (status === 'running') {
    const leaseUntil = generation.get('leaseUntil');
    if (leaseUntil instanceof Timestamp && leaseUntil.toMillis() > Date.now()) return 'active';
  }
  return status === 'queued' || status === 'running' ? 'dispatch' : 'invalid';
}

async function scheduleAfterActiveLease(generationId: string): Promise<void> {
  const db = getFirebaseAdminFirestore();
  const lookup = await db.collection('generationLookup').doc(generationId).get();
  if (!lookup.exists || typeof lookup.get('ownerUid') !== 'string' || typeof lookup.get('projectId') !== 'string') return;
  const generation = await db.collection('users').doc(lookup.get('ownerUid') as string)
    .collection('projects').doc(lookup.get('projectId') as string).collection('generations').doc(generationId).get();
  const leaseUntil = generation.get('leaseUntil');
  if (!(leaseUntil instanceof Timestamp)) return;
  await db.collection('generationQueue').doc(generationId).set({ nextAttemptAt: leaseUntil }, { merge: true });
}

/** One-shot scheduled drain. Task names are deterministic, making concurrent dispatchers safe. */
export async function dispatchPendingGenerationOutbox(limit = 100): Promise<{
  scanned: number; dispatched: number; deferred: number; failed: number; configured: boolean;
  oldestQueueAgeSeconds: number; queueAgeThresholdExceeded: boolean;
}> {
  const threshold = Number(process.env.GENERATION_QUEUE_AGE_ALERT_SECONDS ?? 300);
  const queueAgeAlertSeconds = Number.isSafeInteger(threshold) && threshold >= 30 ? threshold : 300;
  if (!isCloudTasksGenerationDispatchConfigured()) return {
    scanned: 0, dispatched: 0, deferred: 0, failed: 0, configured: false,
    oldestQueueAgeSeconds: 0, queueAgeThresholdExceeded: false,
  };
  const db = getFirebaseAdminFirestore();
  const now = Timestamp.now();
  const [pending, dispatched] = await Promise.all([
    db.collection('generationQueue').where('dispatchState', '==', 'pending').where('nextAttemptAt', '<=', now).orderBy('nextAttemptAt', 'asc').limit(limit).get(),
    db.collection('generationQueue').where('dispatchState', '==', 'dispatched').where('nextAttemptAt', '<=', now).orderBy('nextAttemptAt', 'asc').limit(limit).get(),
  ]);
  const documents = new Map([...pending.docs, ...dispatched.docs].map((document) => [document.id, document]));
  const nowMs = Date.now();
  const oldestQueueAgeSeconds = documents.size === 0 ? 0 : Math.max(0, ...[...documents.values()].map((document) => {
    const createdAt = document.get('createdAt');
    return createdAt instanceof Timestamp ? Math.floor((nowMs - createdAt.toMillis()) / 1000) : 0;
  }));
  let dispatchedCount = 0;
  let deferred = 0;
  let failed = 0;
  for (const document of documents.values()) {
    const projectId = document.get('projectId');
    const generationId = document.get('generationId');
    if (typeof projectId !== 'string' || typeof generationId !== 'string') {
      await document.ref.set({ dispatchState: 'completed', lastDispatchErrorCode: 'invalid_outbox_record', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      failed += 1;
      continue;
    }
    try {
      const state = await inspectGeneration(projectId, generationId);
      if (state === 'terminal' || state === 'invalid') {
        await document.ref.set({ dispatchState: 'completed', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        if (state === 'invalid') failed += 1;
        continue;
      }
      if (state === 'active') {
        await scheduleAfterActiveLease(generationId);
        deferred += 1;
        continue;
      }
      if (await createGenerationTask(projectId, generationId)) dispatchedCount += 1;
      else {
        await recordDispatchFailure(document.ref);
        failed += 1;
      }
    } catch {
      await recordDispatchFailure(document.ref);
      failed += 1;
    }
  }
  return {
    scanned: documents.size, dispatched: dispatchedCount, deferred, failed, configured: true,
    oldestQueueAgeSeconds,
    queueAgeThresholdExceeded: oldestQueueAgeSeconds >= queueAgeAlertSeconds,
  };
}

