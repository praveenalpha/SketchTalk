import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  briefLimits,
  countTrimmedCodePoints,
  projectDurationSeconds,
  projectLanguages,
  projectVisualStyleIds,
  projectVoiceIds,
} from '@sketchtalk/contracts/briefPolicy';
import type { ProjectDurationSeconds, ProjectLanguage, ProjectVisualStyleId, ProjectVoiceId, UpdateBriefRequest } from '@sketchtalk/contracts';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { validationError } from './projectValidation.js';

const validProjectId = /^prj_[A-Za-z0-9_-]{16}$/u;
const durations = new Set<number>(projectDurationSeconds);
const languages = new Set<string>(projectLanguages);
const voices = new Set<string>(projectVoiceIds);
const styles = new Set<string>(projectVisualStyleIds);
const fields = new Set(['expectedRevision', 'description', 'targetDurationSeconds', 'language', 'voiceId', 'visualStyleId']);

function normalize(input: unknown): UpdateBriefRequest {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw validationError('The request body must be a JSON object.');
  }
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((field) => !fields.has(field)) || Object.keys(value).length !== fields.size) {
    throw validationError('Provide description, duration, language, voice, and visual style only.');
  }
  if (typeof value.expectedRevision !== 'number' || !Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 1) {
    throw validationError('expectedRevision must be a positive integer.');
  }
  if (typeof value.description !== 'string') throw validationError('Description is required and must be text.');
  const description = value.description.trim();
  const length = countTrimmedCodePoints(description);
  if (length < briefLimits.descriptionMinCodePoints) throw validationError('Description must not be empty.');
  if (length > briefLimits.descriptionCodePoints) {
    throw validationError(`Description must be at most ${briefLimits.descriptionCodePoints} characters.`);
  }
  if (typeof value.targetDurationSeconds !== 'number' || !durations.has(value.targetDurationSeconds)) {
    throw validationError(`Target duration must be one of ${projectDurationSeconds.join(', ')} seconds.`);
  }
  if (typeof value.language !== 'string' || !languages.has(value.language)) throw validationError('The selected language is not supported.');
  if (typeof value.voiceId !== 'string' || !voices.has(value.voiceId)) throw validationError('The selected voice is not supported.');
  if (typeof value.visualStyleId !== 'string' || !styles.has(value.visualStyleId)) throw validationError('The selected visual style is not supported.');
  return {
    expectedRevision: value.expectedRevision,
    description,
    targetDurationSeconds: value.targetDurationSeconds as ProjectDurationSeconds,
    language: value.language as ProjectLanguage,
    voiceId: value.voiceId as ProjectVoiceId,
    visualStyleId: value.visualStyleId as ProjectVisualStyleId,
  };
}

function unavailable(): ApiError {
  return new ApiError(503, 'firestore_unavailable', 'Database unavailable', 'The brief could not be saved right now.');
}

export function registerUpdateBriefRoute(app: FastifyInstance): void {
  app.put<{ Params: { projectId: string } }>('/v1/projects/:projectId/brief', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!validProjectId.test(projectId)) throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
    const brief = normalize(request.body);
    const firestore = getFirebaseAdminFirestore();
    const projectRef = firestore.collection('users').doc(user.uid).collection('projects').doc(projectId);
    const newVersionId = `brf_${randomBytes(12).toString('base64url')}`;
    const newBriefRef = projectRef.collection('briefVersions').doc(newVersionId);
    const savedAt = new Date();
    let savedRevision = 0;
    let projectTitle = '';
    let projectCreatedAt: unknown;

    try {
      await firestore.runTransaction(async (transaction) => {
        const projectSnapshot = await transaction.get(projectRef);
        if (!projectSnapshot.exists) throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
        const project = projectSnapshot.data();
        if (!project || project.ownerUid !== user.uid || project.isDeleted !== false) {
          throw new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
        }
        const currentVersionId = project.currentBriefVersionId;
        const currentRevision = project.currentBriefRevision;
        if (typeof currentVersionId !== 'string' || !Number.isSafeInteger(currentRevision) || currentRevision < 1) {
          throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The project record could not be read.');
        }
        if (brief.expectedRevision !== currentRevision) {
          throw new ApiError(409, 'stale_brief', 'Brief changed', 'This project was updated elsewhere. Reload it and apply your changes to the current version.');
        }
        const currentRef = projectRef.collection('briefVersions').doc(currentVersionId);
        const currentSnapshot = await transaction.get(currentRef);
        if (!currentSnapshot.exists || !currentSnapshot.data()) {
          throw new ApiError(500, 'internal_error', 'Internal Server Error', 'The project record could not be read.');
        }
        const revision = currentRevision + 1;
        projectTitle = project.title;
        projectCreatedAt = project.createdAt;
        savedRevision = revision;
        const contentHash = createHash('sha256').update(JSON.stringify([
          brief.description,
          brief.targetDurationSeconds,
          brief.language,
          brief.voiceId,
          brief.visualStyleId,
        ])).digest('hex');
        transaction.create(newBriefRef, {
          revision,
          title: project.title,
          ...brief,
          contentHash: `sha256:${contentHash}`,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: user.uid,
        });
        transaction.update(projectRef, {
          currentBriefVersionId: newVersionId,
          currentBriefRevision: revision,
          targetDurationSeconds: brief.targetDurationSeconds,
          language: brief.language,
          voiceId: brief.voiceId,
          visualStyleId: brief.visualStyleId,
          workflowStage: 'draft',
          latestReviewId: null,
          latestPlanId: null,
          approvedPlanId: null,
          currentGenerationId: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      request.log.error({ code: 'brief_update_failed' }, 'Brief update failed');
      throw unavailable();
    }

    const resultTimestamp = Timestamp.fromDate(savedAt).toDate().toISOString();
    return reply.code(200).send({
      id: projectId,
      title: projectTitle,
      brief: {
        versionId: newVersionId,
        revision: savedRevision,
        ...brief,
      },
      workflowStage: 'draft',
      targetDurationSeconds: brief.targetDurationSeconds,
      latestReviewId: null,
      latestPlanId: null,
      approvedPlanId: null,
      currentGenerationId: null,
      createdAt: projectCreatedAt instanceof Timestamp ? projectCreatedAt.toDate().toISOString() : resultTimestamp,
      updatedAt: resultTimestamp,
    });
  });
}
