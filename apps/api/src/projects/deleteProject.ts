import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import { requireAuthenticatedUser, requireResourceOwner } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const validProjectId = /^prj_[A-Za-z0-9_-]{16}$/u;
const projectRetentionDays = 30;

function notFound(): ApiError {
  return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
}

export function registerDeleteProjectRoute(app: FastifyInstance): void {
  app.delete<{ Params: { projectId: string } }>('/v1/projects/:projectId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!validProjectId.test(projectId)) throw notFound();

    const firestore = getFirebaseAdminFirestore();
    const projectRef = firestore
      .collection('users')
      .doc(user.uid)
      .collection('projects')
      .doc(projectId);
    const deletionJobRef = firestore.collection('users').doc(user.uid).collection('projectDeletionJobs').doc(projectId);
    const requestedAt = new Date();
    const purgeAfter = new Date(requestedAt.getTime() + projectRetentionDays * 24 * 60 * 60 * 1000);

    try {
      await firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(projectRef);
        if (!snapshot.exists) throw notFound();

        const project = snapshot.data();
        if (!project || project.isDeleted === true) throw notFound();
        requireResourceOwner(request, project.ownerUid);
        if (project.isDeleted !== false) {
          throw new ApiError(
            500,
            'internal_error',
            'Internal Server Error',
            'The project record could not be updated.',
          );
        }

        const existingJob = await transaction.get(deletionJobRef);
        if (existingJob.exists) {
          throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The project deletion record could not be created.');
        }

        transaction.update(projectRef, {
          isDeleted: true,
          deletedAt: FieldValue.serverTimestamp(),
          workflowStage: 'deleted',
          cleanupStatus: 'scheduled',
          purgeAfter: Timestamp.fromDate(purgeAfter),
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.create(deletionJobRef, {
          ownerUid: user.uid,
          projectId,
          status: 'scheduled',
          attemptCount: 0,
          requestedAt: FieldValue.serverTimestamp(),
          purgeAfter: Timestamp.fromDate(purgeAfter),
          nextAttemptAt: Timestamp.fromDate(purgeAfter),
          leaseUntil: null,
          completedAt: null,
          lastErrorCode: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'project_delete_failed' }, 'Project deletion failed');
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'The project could not be deleted right now.',
      );
    }

    return reply.code(200).send({
      id: projectId,
      workflowStage: 'deleted',
      deletedAt: requestedAt.toISOString(),
      cleanupStatus: 'scheduled',
      purgeAfter: purgeAfter.toISOString(),
    });
  });
}
