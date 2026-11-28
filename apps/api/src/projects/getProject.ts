import { Timestamp } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import {
  projectDurationSeconds,
  projectLanguages,
  projectVisualStyleIds,
  projectVoiceIds,
} from '@sketchtalk/contracts/briefPolicy';
import { requireAuthenticatedUser, requireResourceOwner } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const validProjectId = /^prj_[A-Za-z0-9_-]{16}$/u;
const validBriefVersionId = /^brf_[A-Za-z0-9_-]{16}$/u;
const validStages = new Set([
  'draft',
  'reviewing',
  'needs_review',
  'plan_ready',
  'approved',
  'generating',
  'ready',
  'failed',
]);
const validDurations = new Set<number>(projectDurationSeconds);
const validLanguages = new Set<string>(projectLanguages);
const validVoiceIds = new Set<string>(projectVoiceIds);
const validVisualStyleIds = new Set<string>(projectVisualStyleIds);

function notFound(): ApiError {
  return new ApiError(404, 'not_found', 'Not Found', 'The requested resource was not found.');
}

function invalidStoredProject(): ApiError {
  return new ApiError(
    500,
    'internal_error',
    'Internal Server Error',
    'The project record could not be read.',
  );
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function registerGetProjectRoute(app: FastifyInstance): void {
  app.get<{ Params: { projectId: string } }>('/v1/projects/:projectId', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const { projectId } = request.params;
    if (!validProjectId.test(projectId)) throw notFound();

    const firestore = getFirebaseAdminFirestore();
    const projectRef = firestore
      .collection('users')
      .doc(user.uid)
      .collection('projects')
      .doc(projectId);

    let projectSnapshot: FirebaseFirestore.DocumentSnapshot;
    try {
      projectSnapshot = await projectRef.get();
    } catch {
      request.log.error({ code: 'project_load_failed' }, 'Project request failed');
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'The project could not be loaded right now.',
      );
    }

    if (!projectSnapshot.exists) throw notFound();
    const projectData = projectSnapshot.data();
    if (!projectData) throw invalidStoredProject();

    requireResourceOwner(request, projectData.ownerUid);
    if (projectData.isDeleted === true) throw notFound();

    const briefVersionId = projectData.currentBriefVersionId;
    if (typeof briefVersionId !== 'string' || !validBriefVersionId.test(briefVersionId)) {
      throw invalidStoredProject();
    }

    let briefSnapshot: FirebaseFirestore.DocumentSnapshot;
    try {
      briefSnapshot = await projectRef.collection('briefVersions').doc(briefVersionId).get();
    } catch {
      request.log.error({ code: 'project_brief_load_failed' }, 'Project brief request failed');
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'The project could not be loaded right now.',
      );
    }

    if (!briefSnapshot.exists) throw invalidStoredProject();
    const briefData = briefSnapshot.data();
    if (!briefData) throw invalidStoredProject();
    requireResourceOwner(request, briefData.createdBy);

    const revision = projectData.currentBriefRevision;
    const targetDurationSeconds = projectData.targetDurationSeconds;
    const language = projectData.language;
    const voiceId = projectData.voiceId;
    const visualStyleId = projectData.visualStyleId;
    const createdAt = projectData.createdAt;
    const updatedAt = projectData.updatedAt;

    if (
      projectData.isDeleted !== false
      || typeof projectData.title !== 'string'
      || typeof projectData.workflowStage !== 'string'
      || !validStages.has(projectData.workflowStage)
      || typeof revision !== 'number'
      || !Number.isSafeInteger(revision)
      || revision < 1
      || typeof targetDurationSeconds !== 'number'
      || !validDurations.has(targetDurationSeconds)
      || typeof language !== 'string'
      || !validLanguages.has(language)
      || typeof voiceId !== 'string'
      || !validVoiceIds.has(voiceId)
      || typeof visualStyleId !== 'string'
      || !validVisualStyleIds.has(visualStyleId)
      || !(createdAt instanceof Timestamp)
      || !(updatedAt instanceof Timestamp)
      || briefData.revision !== revision
      || typeof briefData.description !== 'string'
      || briefData.description.length === 0
      || !validDurations.has(briefData.targetDurationSeconds)
      || briefData.targetDurationSeconds !== targetDurationSeconds
      || briefData.language !== language
      || briefData.voiceId !== voiceId
      || briefData.visualStyleId !== visualStyleId
      || !isNullableString(projectData.latestReviewId)
      || !isNullableString(projectData.latestPlanId)
      || !isNullableString(projectData.approvedPlanId)
      || !isNullableString(projectData.currentGenerationId)
    ) {
      throw invalidStoredProject();
    }

    return reply.code(200).send({
      id: projectSnapshot.id,
      title: projectData.title,
      brief: {
        versionId: briefVersionId,
        revision,
        description: briefData.description,
        targetDurationSeconds,
        language,
        voiceId,
        visualStyleId,
      },
      workflowStage: projectData.workflowStage,
      latestReviewId: projectData.latestReviewId,
      latestPlanId: projectData.latestPlanId,
      approvedPlanId: projectData.approvedPlanId,
      currentGenerationId: projectData.currentGenerationId,
      createdAt: createdAt.toDate().toISOString(),
      updatedAt: updatedAt.toDate().toISOString(),
    });
  });
}
