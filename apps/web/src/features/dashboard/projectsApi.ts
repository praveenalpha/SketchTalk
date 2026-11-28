import type { ListProjectsResponse } from '@sketchtalk/contracts';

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
    && [30, 60, 90].includes(project.targetDurationSeconds as number)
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
