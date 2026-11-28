import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { projectDurationSeconds } from '@sketchtalk/contracts/briefPolicy';
import type { ProjectDurationSeconds } from '@sketchtalk/contracts';
import {
  parseReviewFinding,
  parseReviewResource,
  reviewDispositions,
  ReviewSchemaError,
} from '@sketchtalk/contracts/reviewPolicy';
import type { ReviewDisposition, ReviewFinding, ReviewResource } from '@sketchtalk/contracts/reviewPolicy';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { getBriefReviewer } from './briefReviewerProvider.js';

const projectIdPattern = /^prj_[A-Za-z0-9_-]{16}$/u;
const briefVersionIdPattern = /^brf_[A-Za-z0-9_-]{16}$/u;
const reviewIdPattern = /^rev_[A-Za-z0-9_-]{16}$/u;
const findingIdPattern = /^fnd_[A-Za-z0-9_-]{12}$/u;

function notFound(): ApiError {
  return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
}

function invalidStoredReview(): ApiError {
  return new ApiError(500, 'internal_error', 'Internal Server Error', 'The review record could not be read.');
}

function validationError(detail: string): ApiError {
  return new ApiError(422, 'validation_failed', 'Validation failed', detail);
}

function firestoreUnavailable(): ApiError {
  return new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'The review could not be saved or loaded right now.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toIso(value: unknown): string | null {
  return value instanceof Timestamp ? value.toDate().toISOString() : null;
}

function toReviewResource(id: string, data: Record<string, unknown>): ReviewResource {
  const createdAt = toIso(data.createdAt);
  const completedAt = data.completedAt === null ? null : toIso(data.completedAt);
  if (!createdAt || (data.completedAt !== null && !completedAt)) throw invalidStoredReview();
  try {
    return parseReviewResource({
      id,
      briefVersionId: data.briefVersionId,
      status: data.status,
      summary: data.summary,
      findings: data.findings,
      createdAt,
      completedAt,
    });
  } catch (error) {
    if (error instanceof ReviewSchemaError) throw invalidStoredReview();
    throw error;
  }
}

function reviewPath(projectRef: FirebaseFirestore.DocumentReference, reviewId: string) {
  return projectRef.collection('reviews').doc(reviewId);
}

function parseCreateBody(input: unknown): { briefVersionId?: string; force: boolean } {
  if (input === undefined) return { force: false };
  if (!isRecord(input) || Object.keys(input).some((key) => !['briefVersionId', 'force'].includes(key))) {
    throw validationError('Only briefVersionId and force are allowed.');
  }
  if (input.briefVersionId !== undefined && (typeof input.briefVersionId !== 'string' || !briefVersionIdPattern.test(input.briefVersionId))) {
    throw validationError('briefVersionId must identify a saved brief version.');
  }
  if (input.force !== undefined && typeof input.force !== 'boolean') throw validationError('force must be true or false.');
  return {
    ...(typeof input.briefVersionId === 'string' ? { briefVersionId: input.briefVersionId } : {}),
    force: input.force === true,
  };
}

function createId(prefix: 'rev' | 'fnd'): string {
  return `${prefix}_${randomBytes(prefix === 'rev' ? 12 : 9).toString('base64url')}`;
}

async function reserveGeminiReview(userUid: string, app: FastifyInstance): Promise<void> {
  const firestore = getFirebaseAdminFirestore();
  const day = new Date().toISOString().slice(0, 10);
  const counterRef = firestore.collection('users').doc(userUid).collection('reviewDailyUsage').doc(day);
  try {
    await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(counterRef);
      const current = snapshot.data()?.count;
      const count = typeof current === 'number' && Number.isSafeInteger(current) && current >= 0 ? current : 0;
      if (count >= 20) {
        throw new ApiError(429, 'review_daily_limit', 'Daily review limit reached', 'You have reached today’s live review limit. Try again tomorrow.');
      }
      transaction.set(counterRef, {
        count: count + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    app.log.error({ code: 'review_quota_reservation_failed' }, 'Review usage could not be reserved');
    throw firestoreUnavailable();
  }
}

async function createReview(app: FastifyInstance, projectId: string, userUid: string, input: unknown) {
  const body = parseCreateBody(input);
  const firestore = getFirebaseAdminFirestore();
  const projectRef = firestore.collection('users').doc(userUid).collection('projects').doc(projectId);

  let source: { versionId: string; revision: number; description: string; duration: ProjectDurationSeconds; latestReviewId: string | null };
  let cachedReview: ReviewResource | null = null;
  try {
    const sourceResult = await firestore.runTransaction(async (transaction) => {
      const projectSnapshot = await transaction.get(projectRef);
      if (!projectSnapshot.exists) throw notFound();
      const project = projectSnapshot.data();
      if (!project || project.ownerUid !== userUid || project.isDeleted !== false) throw notFound();
      const versionId = project.currentBriefVersionId;
      const revision = project.currentBriefRevision;
      if (typeof versionId !== 'string' || !briefVersionIdPattern.test(versionId) || !Number.isSafeInteger(revision) || revision < 1) {
        throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The project record could not be read.');
      }
      if (body.briefVersionId && body.briefVersionId !== versionId) {
        throw new ApiError(409, 'stale_brief', 'Brief changed', 'Save or reopen the current brief before reviewing it.');
      }
      const briefSnapshot = await transaction.get(projectRef.collection('briefVersions').doc(versionId));
      if (!briefSnapshot.exists) throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The current brief could not be read.');
      const brief = briefSnapshot.data();
      if (!brief || brief.revision !== revision || typeof brief.description !== 'string'
        || !projectDurationSeconds.some((duration) => duration === project.targetDurationSeconds)) {
        throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The current brief could not be read.');
      }
      const latestId = typeof project.latestReviewId === 'string' ? project.latestReviewId : null;
      let latest: FirebaseFirestore.DocumentSnapshot | null = null;
      if (latestId && !body.force) latest = await transaction.get(reviewPath(projectRef, latestId));
      return {
        versionId,
        revision,
        description: brief.description,
        duration: project.targetDurationSeconds as ProjectDurationSeconds,
        latestReviewId: latestId,
        latestData: latest?.data() ?? null,
      };
    });
    source = sourceResult;
    if (!body.force && source.latestReviewId && sourceResult.latestData) {
      if (sourceResult.latestData.createdBy !== userUid) throw invalidStoredReview();
      const resource = toReviewResource(source.latestReviewId, sourceResult.latestData);
      if (resource.status === 'completed' && resource.briefVersionId === source.versionId) cachedReview = resource;
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    app.log.error({ code: 'review_context_load_failed' }, 'Review context could not be loaded');
    throw firestoreUnavailable();
  }

  if (cachedReview) return { review: cachedReview, cached: true, isCurrent: true, statusCode: 200 };

  let reviewer;
  try {
    reviewer = getBriefReviewer();
  } catch {
    throw new ApiError(503, 'review_provider_unavailable', 'Review unavailable', 'The review service is not configured.');
  }

  if (reviewer.provider === 'google-gemini') await reserveGeminiReview(userUid, app);

  let providerResult;
  try {
    providerResult = await reviewer.review({ description: source.description, targetDurationSeconds: source.duration });
  } catch {
    app.log.error({ code: 'review_provider_failed', provider: reviewer.provider, modelId: reviewer.modelId }, 'Brief review failed');
    throw new ApiError(503, 'review_provider_unavailable', 'Review unavailable', 'We could not review this brief right now. Please try again.');
  }

  const reviewId = createId('rev');
  const createdAt = new Date().toISOString();
  const findings: ReviewFinding[] = providerResult.output.findings.map((finding) => parseReviewFinding({
    ...finding,
    id: createId('fnd'),
    disposition: 'pending',
  }));
  const resource = parseReviewResource({
    id: reviewId,
    briefVersionId: source.versionId,
    status: 'completed',
    summary: providerResult.output.summary,
    findings,
    createdAt,
    completedAt: createdAt,
  });
  let isCurrent = false;
  const reviewRef = reviewPath(projectRef, reviewId);
  const usageEventId = reviewer.provider === 'google-gemini'
    ? `use_${randomBytes(12).toString('base64url')}`
    : null;
  const usageEventRef = usageEventId ? projectRef.collection('usageEvents').doc(usageEventId) : null;
  const inputTokens = providerResult.usage.inputTokens;
  const outputTokens = providerResult.usage.outputTokens;
  const estimatedCostUsd = reviewer.modelId === 'gemini-2.5-flash-lite'
    && inputTokens !== null && outputTokens !== null
    ? (inputTokens * 0.1 + outputTokens * 0.4) / 1_000_000
    : 0;
  try {
    isCurrent = await firestore.runTransaction(async (transaction) => {
      const latestProjectSnapshot = await transaction.get(projectRef);
      if (!latestProjectSnapshot.exists) throw notFound();
      const latestProject = latestProjectSnapshot.data();
      if (!latestProject || latestProject.ownerUid !== userUid || latestProject.isDeleted !== false) throw notFound();
      const current = latestProject.currentBriefVersionId === source.versionId;
      transaction.create(reviewRef, {
        briefVersionId: source.versionId,
        briefRevision: source.revision,
        status: 'completed',
        summary: resource.summary,
        findings: resource.findings,
        modelProvider: reviewer.provider,
        modelId: reviewer.modelId,
        promptVersion: reviewer.promptVersion,
        usageEventId,
        safeErrorCode: null,
        createdAt: FieldValue.serverTimestamp(),
        completedAt: FieldValue.serverTimestamp(),
        createdBy: userUid,
      });
      if (usageEventRef && usageEventId) {
        transaction.create(usageEventRef, {
          generationId: null,
          operation: 'brief_review',
          provider: reviewer.provider,
          modelOrVoiceId: reviewer.modelId,
          inputTokens,
          outputTokens,
          characters: null,
          computeMillis: null,
          estimatedCostUsd,
          actualCostUsd: null,
          currency: 'USD',
          status: 'succeeded',
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      if (current) {
        transaction.update(projectRef, {
          latestReviewId: reviewId,
          workflowStage: 'needs_review',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return current;
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    app.log.error({ code: 'review_save_failed' }, 'Brief review could not be saved');
    throw firestoreUnavailable();
  }
  return { review: resource, cached: false, isCurrent, statusCode: 201 };
}

export function registerReviewRoutes(app: FastifyInstance): void {
  app.post<{ Params: { projectId: string } }>('/v1/projects/:projectId/reviews', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!projectIdPattern.test(projectId)) throw notFound();
    const result = await createReview(app, projectId, user.uid, request.body);
    return reply.code(result.statusCode).send({ review: result.review, cached: result.cached, isCurrent: result.isCurrent });
  });

  app.get<{ Params: { projectId: string; reviewId: string } }>('/v1/projects/:projectId/reviews/:reviewId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId, reviewId } = request.params;
    if (!projectIdPattern.test(projectId) || !reviewIdPattern.test(reviewId)) throw notFound();
    const firestore = getFirebaseAdminFirestore();
    const projectRef = firestore.collection('users').doc(user.uid).collection('projects').doc(projectId);
    try {
      const saved = await firestore.runTransaction(async (transaction) => {
        const [projectSnapshot, reviewSnapshot] = await Promise.all([
          transaction.get(projectRef),
          transaction.get(reviewPath(projectRef, reviewId)),
        ]);
        if (!projectSnapshot.exists || !reviewSnapshot.exists) throw notFound();
        const project = projectSnapshot.data();
        const data = reviewSnapshot.data();
        if (!project || project.ownerUid !== user.uid || project.isDeleted !== false || !data || data.createdBy !== user.uid) throw notFound();
        return { data, currentBriefVersionId: project.currentBriefVersionId };
      });
      const review = toReviewResource(reviewId, saved.data);
      return reply.code(200).send({ review, isCurrent: saved.currentBriefVersionId === review.briefVersionId });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      app.log.error({ code: 'review_load_failed' }, 'Review could not be loaded');
      throw firestoreUnavailable();
    }
  });

  app.patch<{ Params: { projectId: string; reviewId: string; findingId: string } }>(
    '/v1/projects/:projectId/reviews/:reviewId/findings/:findingId',
    async (request, reply) => {
      const user = requireAuthenticatedUser(request);
      const { projectId, reviewId, findingId } = request.params;
      if (!projectIdPattern.test(projectId) || !reviewIdPattern.test(reviewId) || !findingIdPattern.test(findingId)) throw notFound();
      if (!isRecord(request.body) || Object.keys(request.body).length !== 1 || !('disposition' in request.body)) {
        throw validationError('Provide only a finding disposition.');
      }
      const disposition = request.body.disposition;
      if (typeof disposition !== 'string' || !reviewDispositions.includes(disposition as ReviewDisposition)) {
        throw validationError('Disposition must be pending, accepted, or dismissed.');
      }
      const firestore = getFirebaseAdminFirestore();
      const projectRef = firestore.collection('users').doc(user.uid).collection('projects').doc(projectId);
      const reviewRef = reviewPath(projectRef, reviewId);
      const updatedAt = new Date().toISOString();
      try {
        let result: ReviewFinding | null = null;
        await firestore.runTransaction(async (transaction) => {
          const [projectSnapshot, reviewSnapshot] = await Promise.all([
            transaction.get(projectRef),
            transaction.get(reviewRef),
          ]);
          if (!projectSnapshot.exists || !reviewSnapshot.exists) throw notFound();
          const project = projectSnapshot.data();
          const review = reviewSnapshot.data();
          if (!project || project.ownerUid !== user.uid || project.isDeleted !== false || !review || review.createdBy !== user.uid) throw notFound();
          const resource = toReviewResource(reviewId, {
            ...review,
            createdAt: review.createdAt,
            completedAt: review.completedAt,
          });
          const index = resource.findings.findIndex((finding) => finding.id === findingId);
          if (index < 0) throw notFound();
          const findings = [...resource.findings];
          result = { ...findings[index]!, disposition: disposition as ReviewDisposition };
          findings[index] = result;
          transaction.update(reviewRef, { findings, updatedAt: FieldValue.serverTimestamp() });
        });
        if (!result) throw invalidStoredReview();
        return reply.code(200).send({ reviewId, findingId, disposition, updatedAt });
      } catch (error) {
        if (error instanceof ApiError) throw error;
        app.log.error({ code: 'review_disposition_update_failed' }, 'Review disposition update failed');
        throw firestoreUnavailable();
      }
    },
  );
}
