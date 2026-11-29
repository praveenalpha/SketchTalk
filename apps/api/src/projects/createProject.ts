import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { FieldValue } from 'firebase-admin/firestore';
import {
  briefLimits,
  countTrimmedCodePoints,
  defaultProjectSettings,
  projectDurationSeconds,
  projectLanguages,
  projectVisualStyleIds,
  projectVoiceIds,
  type ProjectDurationSeconds,
  type ProjectLanguage,
  type ProjectVisualStyleId,
  type ProjectVoiceId,
} from '@sketchtalk/contracts/briefPolicy';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { recordProductEvent } from '../analytics/productEvents.js';
import { validationError, validateProjectTitle } from './projectValidation.js';

const supportedDurations = new Set<number>(projectDurationSeconds);
const supportedLanguages = new Set<string>(projectLanguages);
const supportedVoiceIds = new Set<string>(projectVoiceIds);
const supportedVisualStyleIds = new Set<string>(projectVisualStyleIds);
const allowedRequestFields = new Set([
  'title',
  'description',
  'targetDurationSeconds',
  'language',
  'voiceId',
  'visualStyleId',
]);

type NormalizedCreateProject = {
  title: string;
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
  language: ProjectLanguage;
  voiceId: ProjectVoiceId;
  visualStyleId: ProjectVisualStyleId;
};

function unsupportedOption(field: string): ApiError {
  return new ApiError(
    422,
    'unsupported_option',
    'Unsupported option',
    `The selected ${field} is not supported.`,
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function suggestTitle(description: string): string {
  const titleSource = description.replace(/[\u0000-\u001F\u007F-\u009F]/gu, ' ');
  const firstSentence = titleSource.split(/(?<=[.!?])\s+/u, 1)[0] ?? titleSource;
  const concise = firstSentence.split(/\s+/u).slice(0, briefLimits.suggestedTitleWords).join(' ');
  return Array.from(concise).slice(0, briefLimits.suggestedTitleCodePoints).join('');
}

function normalizeCreateProject(input: unknown): NormalizedCreateProject {
  if (!isPlainObject(input)) {
    throw validationError('The request body must be a JSON object.');
  }

  const unknownField = Object.keys(input).find((key) => !allowedRequestFields.has(key));
  if (unknownField) throw validationError('Unknown request fields are not allowed.');

  if (typeof input.description !== 'string') {
    throw validationError('Description is required and must be text.');
  }
  const description = input.description.trim();
  const descriptionCodePoints = countTrimmedCodePoints(description);
  if (descriptionCodePoints < briefLimits.descriptionMinCodePoints) {
    throw validationError('Description must not be empty.');
  }
  if (descriptionCodePoints > briefLimits.descriptionCodePoints) {
    throw validationError(`Description must be at most ${briefLimits.descriptionCodePoints} characters.`);
  }

  if (typeof input.targetDurationSeconds !== 'number' || !supportedDurations.has(input.targetDurationSeconds)) {
    throw validationError(`Target duration must be one of ${projectDurationSeconds.join(', ')} seconds.`);
  }

  let title: string;
  if (input.title === undefined) {
    title = validateProjectTitle(suggestTitle(description));
  } else {
    title = validateProjectTitle(input.title);
  }

  const language = input.language === undefined ? defaultProjectSettings.language : input.language;
  if (typeof language !== 'string' || !supportedLanguages.has(language)) {
    throw unsupportedOption('language');
  }

  const voiceId = input.voiceId === undefined ? defaultProjectSettings.voiceId : input.voiceId;
  if (typeof voiceId !== 'string' || !supportedVoiceIds.has(voiceId)) {
    throw unsupportedOption('voice');
  }

  const visualStyleId = input.visualStyleId === undefined ? defaultProjectSettings.visualStyleId : input.visualStyleId;
  if (typeof visualStyleId !== 'string' || !supportedVisualStyleIds.has(visualStyleId)) {
    throw unsupportedOption('visual style');
  }

  return {
    title,
    description,
    targetDurationSeconds: input.targetDurationSeconds as ProjectDurationSeconds,
    language: language as ProjectLanguage,
    voiceId: voiceId as ProjectVoiceId,
    visualStyleId: visualStyleId as ProjectVisualStyleId,
  };
}

function createOpaqueId(prefix: 'prj' | 'brf'): string {
  return `${prefix}_${randomBytes(12).toString('base64url')}`;
}

export function registerCreateProjectRoute(app: FastifyInstance): void {
  app.post('/v1/projects', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const project = normalizeCreateProject(request.body);
    const firestore = getFirebaseAdminFirestore();
    const projectId = createOpaqueId('prj');
    const briefVersionId = createOpaqueId('brf');
    const projectRef = firestore
      .collection('users')
      .doc(user.uid)
      .collection('projects')
      .doc(projectId);
    const briefVersionRef = projectRef.collection('briefVersions').doc(briefVersionId);
    const contentHash = createHash('sha256')
      .update(JSON.stringify([
        project.description,
        project.targetDurationSeconds,
        project.language,
        project.voiceId,
        project.visualStyleId,
      ]) ?? '')
      .digest('hex');

    try {
      await firestore.runTransaction(async (transaction) => {
        transaction.create(projectRef, {
          schemaVersion: 1,
          ownerUid: user.uid,
          title: project.title,
          currentBriefVersionId: briefVersionId,
          currentBriefRevision: 1,
          targetDurationSeconds: project.targetDurationSeconds,
          language: project.language,
          voiceId: project.voiceId,
          visualStyleId: project.visualStyleId,
          workflowStage: 'draft',
          latestReviewId: null,
          latestPlanId: null,
          approvedPlanId: null,
          currentGenerationId: null,
          isDeleted: false,
          deletedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        transaction.create(briefVersionRef, {
          revision: 1,
          title: project.title,
          description: project.description,
          targetDurationSeconds: project.targetDurationSeconds,
          language: project.language,
          voiceId: project.voiceId,
          visualStyleId: project.visualStyleId,
          contentHash: `sha256:${contentHash}`,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: user.uid,
        });
      });
    } catch {
      request.log.error({ code: 'project_create_failed' }, 'Project creation failed');
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'The project could not be saved right now.',
      );
    }

    await recordProductEvent(firestore, request.log, 'project_created', user.uid, projectId, {
      targetDurationSeconds: project.targetDurationSeconds,
      visualStyleId: project.visualStyleId,
    });

    const createdAt = new Date().toISOString();
    return reply.code(201).send({
      id: projectId,
      title: project.title,
      brief: {
        versionId: briefVersionId,
        revision: 1,
        description: project.description,
        targetDurationSeconds: project.targetDurationSeconds,
        language: project.language,
        voiceId: project.voiceId,
        visualStyleId: project.visualStyleId,
      },
      workflowStage: 'draft',
      targetDurationSeconds: project.targetDurationSeconds,
      latestReviewId: null,
      latestPlanId: null,
      approvedPlanId: null,
      currentGenerationId: null,
      createdAt,
      updatedAt: createdAt,
    });
  });
}
