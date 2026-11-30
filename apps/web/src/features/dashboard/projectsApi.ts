import type {
  CreateProjectRequest,
  DeleteProjectResponse,
  ListProjectsResponse,
  ProjectResource,
  PlanResource,
  RenameProjectResponse,
  UpdateBriefRequest,
} from '@sketchtalk/contracts';
import { projectDurationSeconds } from '@sketchtalk/contracts/briefPolicy';
import { parseReviewResource } from '@sketchtalk/contracts/reviewPolicy';
import type { ReviewDisposition, ReviewResource } from '@sketchtalk/contracts/reviewPolicy';
import { parsePlanResource } from '@sketchtalk/contracts/planPolicy';
import { parseGenerationResource } from '@sketchtalk/contracts/generationPolicy';
import type { GenerationResource } from '@sketchtalk/contracts/generationPolicy';
import type { ArtworkRole } from '@sketchtalk/contracts/artworkPolicy';

export class ProjectsApiError extends Error {}

const workflowStages = new Set([
  'draft',
  'reviewing',
  'needs_review',
  'plan_ready',
  'approved',
  'generating',
  'ready',
  'failed',
]);

function isProjectSummary(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const project = value as Record<string, unknown>;
  return typeof project.id === 'string'
    && typeof project.title === 'string'
    && typeof project.workflowStage === 'string'
    && workflowStages.has(project.workflowStage)
    && projectDurationSeconds.some((duration) => duration === project.targetDurationSeconds)
    && typeof project.updatedAt === 'string';
}

function getApiBaseUrl(): string {
  const baseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
  if (!baseUrl) throw new ProjectsApiError('Project service is not configured.');
  return baseUrl.replace(/\/+$/u, '');
}

export async function loadProjects(
  idToken: string,
  cursor: string | null,
  signal?: AbortSignal,
): Promise<ListProjectsResponse> {
  const url = new URL(`${getApiBaseUrl()}/projects`);
  url.searchParams.set('limit', '50');
  if (cursor) url.searchParams.set('cursor', cursor);

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal,
    });
  } catch {
    throw new ProjectsApiError('We could not reach your projects. Check your connection and try again.');
  }

  if (!response.ok) {
    throw new ProjectsApiError(response.status === 401
      ? 'Your sign-in session needs to be refreshed. Please sign out and sign in again.'
      : 'We could not load your projects right now. Please try again.');
  }

  try {
    const body: unknown = await response.json();
    if (
      typeof body !== 'object'
      || body === null
      || !('items' in body)
      || !Array.isArray(body.items)
      || !body.items.every(isProjectSummary)
      || !('nextCursor' in body)
      || (body.nextCursor !== null && typeof body.nextCursor !== 'string')
    ) {
      throw new Error('Invalid project response');
    }
    return body as ListProjectsResponse;
  } catch {
    throw new ProjectsApiError('The project list could not be read. Please try again.');
  }
}

async function requestProjectApi<T>(
  idToken: string,
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${idToken}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal,
    });
  } catch {
    throw new ProjectsApiError('We could not reach the project service. Check your connection and try again.');
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new ProjectsApiError('Your sign-in session needs to be refreshed. Please sign out and sign in again.');
    }
    if (response.status === 404) throw new ProjectsApiError('This project could not be found. Refresh the dashboard and try again.');
    if (response.status === 409 || response.status === 422 || response.status === 429
      || response.status === 502 || response.status === 503) {
      try {
        const problem: unknown = await response.json();
        if (typeof problem === 'object' && problem !== null && 'detail' in problem && typeof problem.detail === 'string') {
          throw new ProjectsApiError(problem.detail);
        }
      } catch (error) {
        if (error instanceof ProjectsApiError) throw error;
      }
      throw new ProjectsApiError(response.status === 429
        ? 'You have reached the current service limit. Try again later.'
        : response.status === 502 || response.status === 503
          ? 'The service is temporarily unavailable. Please try again shortly.'
        : response.status === 409
          ? 'The saved version changed. Reload the project and try again.'
          : 'Please check the project details and try again.');
    }
    throw new ProjectsApiError('The project could not be saved. Please try again.');
  }

  try {
    return await response.json() as T;
  } catch {
    throw new ProjectsApiError('The project service returned an unreadable response. Please try again.');
  }
}

export function createProject(idToken: string, input: CreateProjectRequest): Promise<ProjectResource> {
  return requestProjectApi<ProjectResource>(idToken, '/projects', 'POST', input);
}

export function getProject(idToken: string, projectId: string, signal?: AbortSignal): Promise<ProjectResource> {
  return requestProjectApi<ProjectResource>(idToken, `/projects/${encodeURIComponent(projectId)}`, 'GET', undefined, signal);
}

export function updateBrief(idToken: string, projectId: string, input: UpdateBriefRequest): Promise<ProjectResource> {
  return requestProjectApi<ProjectResource>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/brief`,
    'PUT',
    input,
  );
}

export function renameProject(idToken: string, projectId: string, title: string): Promise<RenameProjectResponse> {
  return requestProjectApi<RenameProjectResponse>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}`,
    'PATCH',
    { title },
  );
}

export function deleteProject(idToken: string, projectId: string): Promise<DeleteProjectResponse> {
  return requestProjectApi<DeleteProjectResponse>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}`,
    'DELETE',
  );
}

export type IdeaChatMessage = { role: 'user' | 'assistant'; content: string };
export type IdeaChatIdea = { title: string; description: string };
export type IdeaChatResponse = { reply: string; ideas: IdeaChatIdea[] };

export async function sendIdeaChat(
  idToken: string,
  projectId: string,
  messages: IdeaChatMessage[],
): Promise<IdeaChatResponse> {
  const response = await requestProjectApi<unknown>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/idea-chat`,
    'POST',
    { messages },
  );
  if (typeof response !== 'object' || response === null || !('reply' in response)
    || typeof response.reply !== 'string' || !('ideas' in response) || !Array.isArray(response.ideas)
    || response.ideas.length > 3) throw new ProjectsApiError('The idea assistant returned an unreadable response.');
  const ideas = response.ideas.map((idea): IdeaChatIdea => {
    if (typeof idea !== 'object' || idea === null || !('title' in idea) || typeof idea.title !== 'string'
      || !('description' in idea) || typeof idea.description !== 'string') {
      throw new ProjectsApiError('The idea assistant returned an unreadable response.');
    }
    return { title: idea.title, description: idea.description };
  });
  return { reply: response.reply, ideas };
}

export interface ReviewResponse {
  review: ReviewResource;
  cached: boolean;
  isCurrent: boolean;
}

function parseReviewEnvelope(value: unknown, hasCacheFlag: boolean): ReviewResponse {
  if (typeof value !== 'object' || value === null || !('review' in value) || !('isCurrent' in value)
    || typeof value.isCurrent !== 'boolean'
    || (hasCacheFlag && (!('cached' in value) || typeof value.cached !== 'boolean'))) {
    throw new ProjectsApiError('The review service returned an unreadable response.');
  }
  try {
    return {
      review: parseReviewResource(value.review),
      cached: hasCacheFlag && 'cached' in value && value.cached === true,
      isCurrent: value.isCurrent,
    };
  } catch {
    throw new ProjectsApiError('The review service returned an unreadable response.');
  }
}

export async function createReview(
  idToken: string,
  projectId: string,
  input: { briefVersionId: string; force: boolean },
): Promise<ReviewResponse> {
  const result = await requestProjectApi<unknown>(idToken, `/projects/${encodeURIComponent(projectId)}/reviews`, 'POST', input);
  return parseReviewEnvelope(result, true);
}

export async function getReview(idToken: string, projectId: string, reviewId: string): Promise<ReviewResponse> {
  const result = await requestProjectApi<unknown>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/reviews/${encodeURIComponent(reviewId)}`,
  );
  return parseReviewEnvelope(result, false);
}

export interface ReviewDispositionResponse {
  reviewId: string;
  findingId: string;
  disposition: ReviewDisposition;
  updatedAt: string;
}

export function updateReviewDisposition(
  idToken: string,
  projectId: string,
  reviewId: string,
  findingId: string,
  disposition: ReviewDisposition,
): Promise<ReviewDispositionResponse> {
  return requestProjectApi<ReviewDispositionResponse>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/reviews/${encodeURIComponent(reviewId)}/findings/${encodeURIComponent(findingId)}`,
    'PATCH',
    { disposition },
  );
}

export interface PlanResponse { plan: PlanResource; cached: boolean; isCurrent: boolean }

function parsePlanEnvelope(value: unknown, hasCached: boolean): PlanResponse {
  if (typeof value !== 'object' || value === null || !('plan' in value) || !('isCurrent' in value)
    || typeof value.isCurrent !== 'boolean'
    || (hasCached && (!('cached' in value) || typeof value.cached !== 'boolean'))) {
    throw new ProjectsApiError('The plan service returned an unreadable response.');
  }
  try {
    return {
      plan: parsePlanResource(value.plan),
      isCurrent: value.isCurrent,
      cached: hasCached && 'cached' in value && value.cached === true,
    };
  } catch {
    throw new ProjectsApiError('The plan service returned an unreadable response.');
  }
}

export async function createPlan(
  idToken: string,
  projectId: string,
  input: { briefVersionId: string; reviewId?: string; force?: boolean; artwork?: boolean },
): Promise<PlanResponse> {
  const result = await requestProjectApi<unknown>(idToken, `/projects/${encodeURIComponent(projectId)}/plans`, 'POST', input);
  return parsePlanEnvelope(result, true);
}

export async function getArtworkMode(idToken: string, signal: AbortSignal): Promise<'fixture' | 'gemini' | null> {
  const result = await requestProjectApi<{ mode?: unknown }>(idToken, '/artwork/capability', 'GET', undefined, signal);
  return result.mode === 'fixture' || result.mode === 'gemini' ? result.mode : null;
}

export async function getArtworkPreview(idToken: string, projectId: string, setId: string, role: ArtworkRole, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(`${getApiBaseUrl()}/projects/${encodeURIComponent(projectId)}/artwork/${encodeURIComponent(setId)}/${role}`, {
    headers: { Authorization: `Bearer ${idToken}` }, signal,
  });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png') {
    throw new ProjectsApiError('Could not load the artwork preview.');
  }
  return response.blob();
}

export async function getPlan(idToken: string, projectId: string, planId: string): Promise<PlanResponse> {
  const result = await requestProjectApi<unknown>(idToken, `/projects/${encodeURIComponent(projectId)}/plans/${encodeURIComponent(planId)}`);
  return parsePlanEnvelope(result, false);
}

export async function savePlanRevision(
  idToken: string,
  projectId: string,
  planId: string,
  input: { expectedVersion: number; scriptText: string; scenes: PlanResource['scenes'] },
): Promise<PlanResponse> {
  const result = await requestProjectApi<unknown>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/plans/${encodeURIComponent(planId)}/revisions`,
    'POST',
    input,
  );
  return parsePlanEnvelope(result, false);
}

export async function approvePlan(
  idToken: string,
  projectId: string,
  planId: string,
  contentHash: string,
  acknowledgeNarrationTimingMismatch = false,
): Promise<PlanResource> {
  const result = await requestProjectApi<unknown>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/plans/${encodeURIComponent(planId)}/approve`,
    'POST',
    { contentHash, acknowledgeNarrationTimingMismatch },
  );
  if (typeof result !== 'object' || result === null || !('plan' in result)) throw new ProjectsApiError('The plan service returned an unreadable response.');
  try { return parsePlanResource(result.plan); }
  catch { throw new ProjectsApiError('The plan service returned an unreadable response.'); }
}

export interface CreateGenerationResponse {
  generation: GenerationResource;
  statusUrl: string;
}

function parseGenerationEnvelope(value: unknown, requireStatusUrl: boolean): CreateGenerationResponse {
  if (typeof value !== 'object' || value === null || !('generation' in value)
    || (requireStatusUrl && (!('statusUrl' in value) || typeof value.statusUrl !== 'string'))) {
    throw new ProjectsApiError('The generation service returned an unreadable response.');
  }
  try {
    const generation = parseGenerationResource(value.generation);
    const statusUrl = requireStatusUrl && 'statusUrl' in value && typeof value.statusUrl === 'string'
      ? value.statusUrl : '';
    return { generation, statusUrl };
  } catch {
    throw new ProjectsApiError('The generation service returned an unreadable response.');
  }
}

export async function createGeneration(
  idToken: string,
  projectId: string,
  input: { planId: string; planHash: string },
  idempotencyKey: string,
): Promise<CreateGenerationResponse> {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/projects/${encodeURIComponent(projectId)}/generations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ ...input, output: { format: 'mp4', width: 1280, height: 720, frameRate: 24 } }),
    });
  } catch {
    throw new ProjectsApiError('We could not reach the generation service. Check your connection and try again.');
  }
  if (!response.ok) {
    if (response.status === 401) throw new ProjectsApiError('Your sign-in session needs to be refreshed. Please sign in again.');
    try {
      const problem: unknown = await response.json();
      if (typeof problem === 'object' && problem !== null && 'detail' in problem && typeof problem.detail === 'string') throw new ProjectsApiError(problem.detail);
    } catch (error) {
      if (error instanceof ProjectsApiError) throw error;
    }
    throw new ProjectsApiError('The video could not be queued. Please try again.');
  }
  try { return parseGenerationEnvelope(await response.json(), true); }
  catch (error) { if (error instanceof ProjectsApiError) throw error; throw new ProjectsApiError('The generation service returned an unreadable response.'); }
}

export async function getGeneration(idToken: string, projectId: string, generationId: string, signal?: AbortSignal): Promise<GenerationResource> {
  const deadline = AbortSignal.timeout(15_000);
  const response = await requestProjectApi<unknown>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/generations/${encodeURIComponent(generationId)}`,
    'GET',
    undefined,
    signal ? AbortSignal.any([signal, deadline]) : deadline,
  );
  return parseGenerationEnvelope(response, false).generation;
}

export interface GenerationMediaUrls {
  url: string;
  captionsUrl: string;
  expiresAt: string;
  filename: string;
  mimeType: 'video/mp4';
  byteSize: number;
}

export async function getGenerationMediaUrls(
  idToken: string,
  projectId: string,
  generationId: string,
  purpose: 'preview' | 'download',
): Promise<GenerationMediaUrls> {
  const result = await requestProjectApi<unknown>(
    idToken,
    `/projects/${encodeURIComponent(projectId)}/generations/${encodeURIComponent(generationId)}/download-url`,
    'POST',
    { purpose },
  );
  if (typeof result !== 'object' || result === null || !('url' in result) || typeof result.url !== 'string'
    || !('captionsUrl' in result) || typeof result.captionsUrl !== 'string'
    || !('expiresAt' in result) || typeof result.expiresAt !== 'string'
    || !('filename' in result) || typeof result.filename !== 'string'
    || !('mimeType' in result) || result.mimeType !== 'video/mp4'
    || !('byteSize' in result) || !Number.isSafeInteger(result.byteSize)) {
    throw new ProjectsApiError('The media service returned an unreadable link.');
  }
  return result as GenerationMediaUrls;
}

export async function deleteGenerationArtifact(idToken: string, projectId: string, generationId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/projects/${encodeURIComponent(projectId)}/generations/${encodeURIComponent(generationId)}/artifact`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` },
    });
  } catch {
    throw new ProjectsApiError('We could not reach the project service. Check your connection and try again.');
  }
  if (response.status === 204) return;
  if (response.status === 401) throw new ProjectsApiError('Your sign-in session needs to be refreshed. Please sign in again.');
  if (response.status === 404) throw new ProjectsApiError('This video could not be found. Refresh the project and try again.');
  if (response.status === 409) throw new ProjectsApiError('This video is already being removed or is no longer available.');
  throw new ProjectsApiError('The video could not be scheduled for removal. Please try again.');
}

export type GenerationFeedback = { rating: number; category: 'overall' | 'narration' | 'visuals' | 'captions' | 'technical' };

export async function getGenerationFeedback(idToken: string, projectId: string, generationId: string): Promise<GenerationFeedback | null> {
  const result = await requestProjectApi<unknown>(idToken, `/projects/${encodeURIComponent(projectId)}/generations/${encodeURIComponent(generationId)}/feedback`);
  if (typeof result !== 'object' || result === null || !('feedback' in result)) throw new ProjectsApiError('Feedback status could not be read.');
  if (result.feedback === null) return null;
  if (typeof result.feedback !== 'object' || result.feedback === null) {
    throw new ProjectsApiError('Feedback status could not be read.');
  }
  const feedback = result.feedback as Record<string, unknown>;
  if (typeof feedback.rating !== 'number' || !Number.isInteger(feedback.rating) || feedback.rating < 1 || feedback.rating > 5
    || typeof feedback.category !== 'string' || !['overall', 'narration', 'visuals', 'captions', 'technical'].includes(feedback.category)) {
    throw new ProjectsApiError('Feedback status could not be read.');
  }
  return feedback as GenerationFeedback;
}

export async function submitGenerationFeedback(
  idToken: string,
  projectId: string,
  generationId: string,
  feedback: GenerationFeedback,
): Promise<void> {
  await requestProjectApi<void>(idToken, `/projects/${encodeURIComponent(projectId)}/generations/${encodeURIComponent(generationId)}/feedback`, 'POST', feedback);
}

export type AccountDeletionStatus = {
  status: 'active' | 'scheduled' | 'processing' | 'completed';
  requestedAt: string | null;
  purgeAfter: string | null;
};

export async function getAccountDeletionStatus(idToken: string): Promise<AccountDeletionStatus> {
  const result = await requestProjectApi<unknown>(idToken, '/account/deletion');
  if (typeof result !== 'object' || result === null || !('status' in result)
    || !['active', 'scheduled', 'processing', 'completed'].includes(String(result.status))
    || !('requestedAt' in result) || (result.requestedAt !== null && typeof result.requestedAt !== 'string')
    || !('purgeAfter' in result) || (result.purgeAfter !== null && typeof result.purgeAfter !== 'string')) {
    throw new ProjectsApiError('Account deletion status could not be read.');
  }
  return result as AccountDeletionStatus;
}

export async function requestAccountDeletion(idToken: string): Promise<AccountDeletionStatus> {
  const result = await requestProjectApi<unknown>(idToken, '/account/deletion', 'POST', {});
  if (typeof result !== 'object' || result === null || !('status' in result) || result.status !== 'scheduled'
    || !('requestedAt' in result) || typeof result.requestedAt !== 'string'
    || !('purgeAfter' in result) || typeof result.purgeAfter !== 'string') throw new ProjectsApiError('The deletion request could not be confirmed.');
  return result as AccountDeletionStatus;
}

export async function cancelAccountDeletion(idToken: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/account/deletion`, { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } });
  } catch {
    throw new ProjectsApiError('We could not reach the account service. Check your connection and try again.');
  }
  if (response.status === 204) return;
  if (response.status === 401) throw new ProjectsApiError('Your sign-in session needs to be refreshed. Please sign in again.');
  if (response.status === 409) throw new ProjectsApiError('The deletion process has started and can no longer be cancelled.');
  throw new ProjectsApiError('The deletion request could not be cancelled. Please try again.');
}
