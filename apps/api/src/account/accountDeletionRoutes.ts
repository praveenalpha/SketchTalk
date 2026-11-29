import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const gracePeriodMs = 30 * 24 * 60 * 60_000;
function notFound(): ApiError { return new ApiError(404, 'not_found', 'Not Found', 'The account deletion request was not found.'); }

export function registerAccountDeletionRoutes(app: FastifyInstance): void {
  app.get('/v1/account/deletion', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const db = getFirebaseAdminFirestore();
    const [profile, job] = await Promise.all([
      db.collection('users').doc(user.uid).get(), db.collection('accountDeletionJobs').doc(user.uid).get(),
    ]);
    if (!profile.exists) throw notFound();
    if (!job.exists || job.get('status') === 'cancelled') return reply.code(200).send({ status: 'active', requestedAt: null, purgeAfter: null });
    const requestedAt = job.get('requestedAt');
    const purgeAfter = job.get('purgeAfter');
    if (!(requestedAt instanceof Timestamp) || !(purgeAfter instanceof Timestamp)) throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The account deletion status could not be read.');
    return reply.code(200).send({
      status: job.get('status'), requestedAt: requestedAt.toDate().toISOString(),
      purgeAfter: purgeAfter.toDate().toISOString(), attemptCount: job.get('attemptCount') ?? 0,
    });
  });

  app.post('/v1/account/deletion', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const db = getFirebaseAdminFirestore();
    const profileRef = db.collection('users').doc(user.uid);
    const jobRef = db.collection('accountDeletionJobs').doc(user.uid);
    try {
      const result = await db.runTransaction(async (transaction) => {
        const [profile, job] = await Promise.all([transaction.get(profileRef), transaction.get(jobRef)]);
        if (!profile.exists) throw notFound();
        if (profile.get('accountState') === 'deletion_requested' && job.exists && job.get('status') === 'scheduled') return job.data()!;
        if (job.exists && job.get('status') === 'processing') throw new ApiError(409, 'account_deletion_processing', 'Deletion is processing', 'This account deletion can no longer be cancelled.');
        const now = Timestamp.now();
        const purgeAfter = Timestamp.fromMillis(now.toMillis() + gracePeriodMs);
        transaction.set(profileRef, { accountState: 'deletion_requested', deletionRequestedAt: now, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        transaction.set(jobRef, {
          uid: user.uid, status: 'scheduled', requestedAt: now, purgeAfter, nextAttemptAt: purgeAfter,
          attemptCount: 0, leaseUntil: null, completedAt: null, lastErrorCode: null, updatedAt: FieldValue.serverTimestamp(),
        });
        return { requestedAt: now, purgeAfter };
      });
      return reply.code(202).send({
        status: 'scheduled', requestedAt: result.requestedAt instanceof Timestamp ? result.requestedAt.toDate().toISOString() : new Date().toISOString(),
        purgeAfter: result.purgeAfter instanceof Timestamp ? result.purgeAfter.toDate().toISOString() : null,
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'account_deletion_request_failed' }, 'Account deletion request failed');
      throw new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'Account deletion could not be scheduled. Please try again.');
    }
  });

  app.delete('/v1/account/deletion', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const db = getFirebaseAdminFirestore();
    const profileRef = db.collection('users').doc(user.uid);
    const jobRef = db.collection('accountDeletionJobs').doc(user.uid);
    try {
      await db.runTransaction(async (transaction) => {
        const [profile, job] = await Promise.all([transaction.get(profileRef), transaction.get(jobRef)]);
        if (!profile.exists || !job.exists) throw notFound();
        if (job.get('status') !== 'scheduled' || profile.get('accountState') !== 'deletion_requested') {
          throw new ApiError(409, 'account_deletion_processing', 'Deletion is processing', 'This account deletion can no longer be cancelled.');
        }
        transaction.update(profileRef, { accountState: 'active', deletionRequestedAt: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
        transaction.update(jobRef, { status: 'cancelled', cancelledAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      });
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'account_deletion_cancel_failed' }, 'Account deletion cancellation failed');
      throw new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'Account deletion could not be cancelled. Please try again.');
    }
  });
}
