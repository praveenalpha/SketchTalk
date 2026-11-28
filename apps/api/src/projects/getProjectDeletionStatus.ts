import { Timestamp } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const validProjectId = /^prj_[A-Za-z0-9_-]{16}$/u;

function notFound(): ApiError {
  return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
}

function internalError(): ApiError {
  return new ApiError(500, 'internal_error', 'Internal Server Error', 'The deletion status could not be read.');
}

export function registerProjectDeletionStatusRoute(app: FastifyInstance): void {
  app.get<{ Params: { projectId: string } }>('/v1/project-deletions/:projectId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!validProjectId.test(projectId)) throw notFound();
    const jobRef = getFirebaseAdminFirestore()
      .collection('users')
      .doc(user.uid)
      .collection('projectDeletionJobs')
      .doc(projectId);

    try {
      const snapshot = await jobRef.get();
      if (!snapshot.exists) throw notFound();
      const job = snapshot.data();
      if (!job || job.ownerUid !== user.uid || job.projectId !== projectId) throw notFound();
      const requestedAt = job.requestedAt instanceof Timestamp ? job.requestedAt.toDate().toISOString() : null;
      const purgeAfter = job.purgeAfter instanceof Timestamp ? job.purgeAfter.toDate().toISOString() : null;
      const completedAt = job.completedAt instanceof Timestamp ? job.completedAt.toDate().toISOString() : null;
      const nextAttemptAt = job.nextAttemptAt instanceof Timestamp ? job.nextAttemptAt.toDate().toISOString() : null;
      if (!requestedAt || !purgeAfter || typeof job.status !== 'string' || typeof job.attemptCount !== 'number') throw internalError();
      return reply.code(200).send({
        id: projectId,
        status: job.status,
        requestedAt,
        purgeAfter,
        attemptCount: job.attemptCount,
        nextAttemptAt,
        lastErrorCode: typeof job.lastErrorCode === 'string' ? job.lastErrorCode : null,
        completedAt,
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'project_deletion_status_load_failed' }, 'Project deletion status load failed');
      throw new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'The deletion status is temporarily unavailable.');
    }
  });
}
