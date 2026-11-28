import type {
  CreateProjectRequest,
  DeleteProjectResponse,
  ListProjectsResponse,
  ProjectResource,
  RenameProjectResponse,
  UpdateBriefRequest,
} from '@sketchtalk/contracts';
import { projectDurationSeconds } from '@sketchtalk/contracts/briefPolicy';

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
    if (response.status === 422) {
      try {
        const problem: unknown = await response.json();
        if (typeof problem === 'object' && problem !== null && 'detail' in problem && typeof problem.detail === 'string') {
          throw new ProjectsApiError(problem.detail);
        }
      } catch (error) {
        if (error instanceof ProjectsApiError) throw error;
      }
      throw new ProjectsApiError('Please check the project details and try again.');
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
