export {
  briefLimits,
  countTrimmedCodePoints,
  defaultProjectSettings,
  projectDurationOptions,
  projectDurationSeconds,
  projectLanguageOptions,
  projectLanguages,
  projectVisualStyleIds,
  projectVisualStyleOptions,
  projectVoiceIds,
  projectVoiceOptions,
} from '../briefPolicy.js';
export {
  parseReviewFinding,
  parseReviewOutput,
  parseReviewResource,
  ReviewSchemaError,
  reviewCategories,
  reviewDispositions,
  reviewLimits,
  reviewSeverities,
  reviewStatuses,
} from '../reviewPolicy.js';
export type {
  ReviewCategory,
  ReviewDisposition,
  ReviewFinding,
  ReviewFindingContent,
  ReviewOutput,
  ReviewResource,
  ReviewSeverity,
  ReviewStatus,
} from '../reviewPolicy.js';
export {
  parseSceneVisual,
  SceneSchemaError,
  sceneSchemaVersion,
  sceneVisualLimits,
  sceneVisualTypes,
  storyActionIds,
  storyCharacterIds,
  storyEmotionIds,
  storyEnvironmentIds,
  storyPropIds,
} from '../scenePolicy.js';
export {
  estimateNarrationDurationSeconds,
  isNarrationTimingMismatch,
  parsePlanDraft,
  parsePlanResource,
  PlanSchemaError,
} from '../planPolicy.js';
export type {
  ApprovePlanRequest,
  CreatePlanRequest,
  CreatePlanResponse,
  ParsedPlanDraft,
  PlanDraftInput,
  PlanResource,
  SavePlanRevisionResponse,
  SavePlanRevisionRequest,
  ApprovePlanResponse,
  PlanStatus,
} from '../planPolicy.js';
export type {
  ArraySearchVisual,
  ConceptMapVisual,
  ProcessFlowVisual,
  PlanScene,
  SceneVisual,
  SceneVisualType,
  StorySceneVisual,
  TitleCardVisual,
} from '../scenePolicy.js';
export type {
  ProjectDurationSeconds,
  ProjectLanguage,
  ProjectVisualStyleId,
  ProjectVoiceId,
} from '../briefPolicy.js';
export {
  GenerationSchemaError,
  generationErrorCodes,
  generationErrorMessages,
  generationLimits,
  generationStages,
  generationStatuses,
  parseGenerationResource,
} from '../generationPolicy.js';
export type {
  GenerationArtifactResource,
  GenerationCaptionArtifactResource,
  GenerationErrorCode,
  GenerationErrorResource,
  GenerationResource,
  GenerationStage,
  GenerationStatus,
} from '../generationPolicy.js';

import type {
  ProjectDurationSeconds,
  ProjectLanguage,
  ProjectVisualStyleId,
  ProjectVoiceId,
} from '../briefPolicy.js';

/** Dashboard/editor workflow projection. `deleted` is never returned in project lists. */
export const projectWorkflowStages = [
  'draft',
  'reviewing',
  'needs_review',
  'plan_ready',
  'approved',
  'generating',
  'ready',
  'failed',
  'deleted',
] as const;
export type ProjectWorkflowStage = (typeof projectWorkflowStages)[number];

/** RFC 3339 UTC timestamp returned by the API. */
export type ApiTimestamp = string;

/** Public API view of a project's current brief; this is not a Firestore document. */
export interface ProjectBrief {
  versionId: string;
  revision: number;
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
  language: ProjectLanguage;
  voiceId: ProjectVoiceId;
  visualStyleId: ProjectVisualStyleId;
}

/** Fields returned in dashboard project lists. */
export interface ProjectSummary {
  id: string;
  title: string;
  workflowStage: ProjectWorkflowStage;
  targetDurationSeconds: ProjectDurationSeconds;
  updatedAt: ApiTimestamp;
}

/** Public API project representation; internal owner and Firestore fields are omitted. */
export interface ProjectResource extends ProjectSummary {
  brief: ProjectBrief;
  latestReviewId: string | null;
  latestPlanId: string | null;
  approvedPlanId: string | null;
  currentGenerationId: string | null;
  createdAt: ApiTimestamp;
}

/** Request body for POST /v1/projects. */
export interface CreateProjectRequest {
  title?: string;
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
  language?: ProjectLanguage;
  voiceId?: ProjectVoiceId;
  visualStyleId?: ProjectVisualStyleId;
}

/** Complete replacement body for PUT /v1/projects/{projectId}/brief. */
export interface UpdateBriefRequest {
  expectedRevision: number;
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
  language: ProjectLanguage;
  voiceId: ProjectVoiceId;
  visualStyleId: ProjectVisualStyleId;
}

/** Response body for GET /v1/projects. */
export interface ListProjectsResponse {
  items: ProjectSummary[];
  nextCursor: string | null;
}

/** Request body for PATCH /v1/projects/{projectId}. */
export interface RenameProjectRequest {
  title: string;
}

/** Response body for PATCH /v1/projects/{projectId}. */
export interface RenameProjectResponse {
  id: string;
  title: string;
  updatedAt: ApiTimestamp;
}

/** Response body for DELETE /v1/projects/{projectId}. */
export interface DeleteProjectResponse {
  id: string;
  workflowStage: 'deleted';
  deletedAt: ApiTimestamp;
  cleanupStatus: 'scheduled';
  purgeAfter: ApiTimestamp;
}

/** Owner-only progress response for GET /v1/project-deletions/{projectId}. */
export interface ProjectDeletionStatusResponse {
  id: string;
  status: 'scheduled' | 'processing' | 'completed';
  requestedAt: ApiTimestamp;
  purgeAfter: ApiTimestamp;
  attemptCount: number;
  nextAttemptAt: ApiTimestamp | null;
  lastErrorCode: string | null;
  completedAt: ApiTimestamp | null;
}
