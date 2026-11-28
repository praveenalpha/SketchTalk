import { FieldValue } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import { requireAuthenticatedUser, requireResourceOwner } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { validateProjectTitle, validationError } from './projectValidation.js';

const validProjectId = /^prj_[A-Za-z0-9_-]{16}$/u;

function notFound(): ApiError {
  return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
}

export function registerRenameProjectRoute(app: FastifyInstance): void {
  app.patch<{ Params: { projectId: string } }>('/v1/projects/:projectId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!validProjectId.test(projectId)) throw notFound();

    const body: unknown = request.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw validationError('The request body must be a JSON object.');
    }
    const fields = body as Record<string, unknown>;
    if (Object.keys(fields).some((field) => field !== 'title')) {
      throw validationError('Only the title field can be changed by this endpoint.');
    }
    const title = validateProjectTitle(fields.title);

    const firestore = getFirebaseAdminFirestore();
    const projectRef = firestore
      .collection('users')
      .doc(user.uid)
      .collection('projects')
      .doc(projectId);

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

        transaction.update(projectRef, {
          title,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'project_rename_failed' }, 'Project rename failed');
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'The project could not be updated right now.',
      );
    }

    return reply.code(200).send({
      id: projectId,
      title,
      updatedAt: new Date().toISOString(),
    });
  });
}
