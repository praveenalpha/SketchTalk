import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { recordProductEvent } from './productEvents.js';

const projectIdPattern = /^prj_[A-Za-z0-9_-]{16}$/u;
const generationIdPattern = /^gen_[A-Za-z0-9_-]{16}$/u;
const categories = new Set(['overall', 'narration', 'visuals', 'captions', 'technical']);

export function registerFeedbackRoutes(app: FastifyInstance): void {
  app.get<{ Params: { projectId: string; generationId: string } }>(
    '/v1/projects/:projectId/generations/:generationId/feedback', async (request, reply) => {
      const user = requireAuthenticatedUser(request);
      const { projectId, generationId } = request.params;
      if (!projectIdPattern.test(projectId) || !generationIdPattern.test(generationId)) {
        throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
      }
      const db = getFirebaseAdminFirestore();
      const projectRef = db.collection('users').doc(user.uid).collection('projects').doc(projectId);
      const generationRef = projectRef.collection('generations').doc(generationId);
      const [project, generation, feedback] = await Promise.all([
        projectRef.get(), generationRef.get(), db.collection('productFeedback').doc(generationId).get(),
      ]);
      if (!project.exists || project.get('ownerUid') !== user.uid || project.get('isDeleted') !== false
        || !generation.exists || generation.get('ownerUid') !== user.uid) {
        throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
      }
      if (!feedback.exists || feedback.get('ownerUid') !== user.uid) return reply.code(200).send({ feedback: null });
      return reply.code(200).send({ feedback: { rating: feedback.get('rating'), category: feedback.get('category') } });
    },
  );

  app.post<{ Params: { projectId: string; generationId: string } }>(
    '/v1/projects/:projectId/generations/:generationId/feedback', async (request, reply) => {
      const user = requireAuthenticatedUser(request);
      const { projectId, generationId } = request.params;
      if (!projectIdPattern.test(projectId) || !generationIdPattern.test(generationId)) {
        throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
      }
      const body = request.body;
      if (typeof body !== 'object' || body === null || Array.isArray(body)
        || Object.keys(body).some((key) => !['rating', 'category'].includes(key))) {
        throw new ApiError(422, 'validation_failed', 'Validation failed', 'Submit a rating and feedback category.');
      }
      const input = body as Record<string, unknown>;
      if (!Number.isInteger(input.rating) || (input.rating as number) < 1 || (input.rating as number) > 5
        || typeof input.category !== 'string' || !categories.has(input.category)) {
        throw new ApiError(422, 'validation_failed', 'Validation failed', 'Rating must be 1–5 and category must be supported.');
      }
      const db = getFirebaseAdminFirestore();
      const projectRef = db.collection('users').doc(user.uid).collection('projects').doc(projectId);
      const generationRef = projectRef.collection('generations').doc(generationId);
      const feedbackRef = db.collection('productFeedback').doc(generationId);
      try {
        await db.runTransaction(async (transaction) => {
          const [project, generation, previous] = await Promise.all([
            transaction.get(projectRef), transaction.get(generationRef), transaction.get(feedbackRef),
          ]);
          if (!project.exists || project.get('ownerUid') !== user.uid || project.get('isDeleted') !== false
            || !generation.exists || generation.get('ownerUid') !== user.uid || generation.get('status') !== 'ready') {
            throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
          }
          transaction.set(feedbackRef, {
            ownerUid: user.uid, projectId, generationId, rating: input.rating, category: input.category,
            createdAt: previous.get('createdAt') ?? FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            expiresAt: Timestamp.fromMillis(Date.now() + 90 * 24 * 60 * 60_000),
          });
        });
        await recordProductEvent(db, request.log, 'video_feedback_submitted', user.uid, projectId, {
          rating: input.rating as number,
          category: input.category as string,
        }, generationId);
        return reply.code(200).send({ status: 'recorded' });
      } catch (error) {
        if (error instanceof ApiError) throw error;
        request.log.error({ code: 'product_feedback_write_failed' }, 'Product feedback could not be saved.');
        throw new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'Feedback could not be saved right now.');
      }
    },
  );
}
