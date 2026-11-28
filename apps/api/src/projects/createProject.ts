import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const MAX_DESCRIPTION_CHARACTERS = 10_000;
const MAX_TITLE_CHARACTERS = 120;
const supportedDurations = new Set([30, 60, 90]);
const supportedLanguages = new Set(['en']);
const supportedVoiceIds = new Set(['en-IN-Neural2-A', 'en-US-Neural2-A']);
const supportedVisualStyleIds = new Set(['diagram-v1']);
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
  targetDurationSeconds: 30 | 60 | 90;
  language: 'en';
  voiceId: string;
  visualStyleId: string;
};

function validationError(detail: string): ApiError {
  return new ApiError(422, 'validation_failed', 'Validation failed', detail);
}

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
  const concise = firstSentence.split(/\s+/u).slice(0, 10).join(' ');
  return Array.from(concise).slice(0, 80).join('');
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
  if (!description) throw validationError('Description must not be empty.');
  if (Array.from(description).length > MAX_DESCRIPTION_CHARACTERS) {
    throw validationError(`Description must be at most ${MAX_DESCRIPTION_CHARACTERS} characters.`);
  }

  if (typeof input.targetDurationSeconds !== 'number' || !supportedDurations.has(input.targetDurationSeconds)) {
    throw validationError('Target duration must be 30, 60, or 90 seconds.');
  }

  let title: string;
  if (input.title === undefined) {
    title = suggestTitle(description);
  } else {
    if (typeof input.title !== 'string') throw validationError('Title must be text.');
    title = input.title.trim();
    if (!title) throw validationError('Title must not be empty when provided.');
    if (Array.from(title).length > MAX_TITLE_CHARACTERS) {
      throw validationError(`Title must be at most ${MAX_TITLE_CHARACTERS} characters.`);
    }
    if (/[\u0000-\u001F\u007F-\u009F]/u.test(title)) {
      throw validationError('Title must not contain control characters.');
    }
  }

  const language = input.language === undefined ? 'en' : input.language;
  if (typeof language !== 'string' || !supportedLanguages.has(language)) {
    throw unsupportedOption('language');
  }

  const voiceId = input.voiceId === undefined ? 'en-IN-Neural2-A' : input.voiceId;
  if (typeof voiceId !== 'string' || !supportedVoiceIds.has(voiceId)) {
    throw unsupportedOption('voice');
  }

  const visualStyleId = input.visualStyleId === undefined ? 'diagram-v1' : input.visualStyleId;
  if (typeof visualStyleId !== 'string' || !supportedVisualStyleIds.has(visualStyleId)) {
    throw unsupportedOption('visual style');
  }

  return {
    title,
    description,
    targetDurationSeconds: input.targetDurationSeconds as NormalizedCreateProject['targetDurationSeconds'],
    language: 'en',
    voiceId,
    visualStyleId,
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
        project.title,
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
