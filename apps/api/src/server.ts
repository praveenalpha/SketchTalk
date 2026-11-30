import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import { verifyFirebaseIdToken, type AuthenticatedUser } from './auth/verifyFirebaseToken.js';
import { ApiError } from './errors.js';
import { registerCreateProjectRoute } from './projects/createProject.js';
import { registerDeleteProjectRoute } from './projects/deleteProject.js';
import { registerProjectDeletionStatusRoute } from './projects/getProjectDeletionStatus.js';
import { registerGetProjectRoute } from './projects/getProject.js';
import { registerListProjectsRoute } from './projects/listProjects.js';
import { registerRenameProjectRoute } from './projects/renameProject.js';
import { registerUpdateBriefRoute } from './projects/updateBrief.js';
import { registerIdeaChatRoute } from './projects/ideaChat.js';
import { registerReviewRoutes } from './reviews/reviewRoutes.js';
import { registerArtworkRoutes } from './artwork/routes.js';
import { registerPlanRoutes } from './plans/planRoutes.js';
import { registerGenerationRoutes } from './generations/generationRoutes.js';
import { registerArtifactMediaRoutes } from './generations/artifactMedia.js';
import { registerAccountDeletionRoutes } from './account/accountDeletionRoutes.js';
import { registerFeedbackRoutes } from './analytics/feedbackRoutes.js';
import { getFirebaseAdminFirestore } from './firebase/firestore.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthenticatedUser | null;
  }
}

function getBearerToken(authorization: string | string[] | undefined): string | null {
  if (typeof authorization !== 'string') return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization.trim());
  return match?.[1] ?? null;
}

function problem(
  requestId: string,
  status: number,
  code: string,
  title: string,
  detail: string,
) {
  return { type: 'about:blank', title, status, code, detail, requestId };
}

function getAllowedWebOrigins(): Set<string> {
  const configured = process.env.WEB_ORIGINS;
  if (configured !== undefined) {
    return new Set(configured.split(',').map((origin) => origin.trim()).filter(Boolean));
  }
  if (process.env.NODE_ENV === 'production') return new Set();
  return new Set(['http://127.0.0.1:5173', 'http://localhost:5173']);
}

async function getAccountProfileState(uid: string): Promise<unknown> {
  const profile = await getFirebaseAdminFirestore().collection('users').doc(uid).get();
  return profile.get('accountState');
}

export function buildServer(): FastifyInstance {
  const app = Fastify({
    // Media tokens are intentionally longer than Fastify's 100-character default.
    routerOptions: { maxParamLength: 1024 },
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers.x-api-key'],
        censor: '[REDACTED]',
      },
      serializers: {
        req: (request) => ({ method: request.method, url: request.url.replace(/^\/media\/[^/?]+/u, '/media/[SIGNED_TOKEN]') }),
      },
    },
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  });

  app.decorateRequest('user', null);
  const allowedWebOrigins = getAllowedWebOrigins();

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);

    const origin = request.headers.origin;
    const allowedOrigin = typeof origin === 'string' && allowedWebOrigins.has(origin) ? origin : null;
    if (allowedOrigin !== null) {
      reply
        .header('access-control-allow-origin', allowedOrigin)
        .header('access-control-expose-headers', 'x-request-id')
        .header('vary', 'Origin');
    }

    if (request.method === 'OPTIONS') {
      if (allowedOrigin === null) return reply.code(403).send();
      return reply
        .code(204)
        .header('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        .header('access-control-allow-headers', 'Authorization, Content-Type, Idempotency-Key')
        .send();
    }

    const pathname = new URL(request.url, 'http://localhost').pathname;
    const isPublicHealthCheck = request.method === 'GET' && pathname === '/v1/healthz';
    if (!pathname.startsWith('/v1/') || isPublicHealthCheck) return;

    const token = getBearerToken(request.headers.authorization);
    if (!token) {
      throw new ApiError(401, 'unauthorized', 'Unauthorized', 'A valid bearer token is required.');
    }

    try {
      request.user = await verifyFirebaseIdToken(token);
      if (pathname !== '/v1/account/deletion') {
        const accountProfile = await getAccountProfileState(request.user.uid);
        if (accountProfile === 'deletion_requested') {
          throw new ApiError(403, 'account_deletion_pending', 'Account deletion pending', 'This account is scheduled for deletion. Visit account settings to cancel the request during the 30-day grace period.');
        }
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.statusCode === 401) {
          request.log.info({ code: error.code }, 'Request authentication rejected');
        }
        throw error;
      }
      throw error;
    }
  });

  app.get('/healthz', async () => ({ status: 'ok', service: 'sketchtalk-api' }));
  app.get('/v1/healthz', async () => ({ status: 'ok', version: '1.0.0' }));
  registerCreateProjectRoute(app);
  registerDeleteProjectRoute(app);
  registerProjectDeletionStatusRoute(app);
  registerListProjectsRoute(app);
  registerGetProjectRoute(app);
  registerRenameProjectRoute(app);
  registerUpdateBriefRoute(app);
  registerIdeaChatRoute(app);
  registerReviewRoutes(app);
  registerPlanRoutes(app);
  registerArtworkRoutes(app);
  registerGenerationRoutes(app);
  registerArtifactMediaRoutes(app);
  registerAccountDeletionRoutes(app);
  registerFeedbackRoutes(app);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      if (error.statusCode >= 500) {
        request.log.error({ event: 'api_request_failed', severity: 'ERROR', requestId: request.id, code: error.code, statusCode: error.statusCode }, 'API request failed.');
      }
      return reply
        .code(error.statusCode)
        .type('application/problem+json')
        .send(problem(request.id, error.statusCode, error.code, error.title, error.detail));
    }

    const errorStatusCode = typeof error === 'object' && error !== null && 'statusCode' in error
      ? error.statusCode
      : undefined;
    const statusCode = typeof errorStatusCode === 'number'
      && errorStatusCode >= 400 && errorStatusCode < 500
      ? errorStatusCode
      : 500;

    if (statusCode >= 500) {
      request.log.error({ event: 'api_request_failed', severity: 'ERROR', requestId: request.id, code: 'internal_error', statusCode }, 'Request failed');
    }

    const isClientError = statusCode < 500;
    const code = isClientError ? 'invalid_request' : 'internal_error';
    const title = isClientError ? 'Bad Request' : 'Internal Server Error';
    const detail = isClientError
      ? 'The request could not be processed.'
      : 'An unexpected error occurred.';

    return reply
      .code(statusCode)
      .type('application/problem+json')
      .send(problem(request.id, statusCode, code, title, detail));
  });

  app.setNotFoundHandler((request, reply) => reply
    .code(404)
    .type('application/problem+json')
    .send(problem(request.id, 404, 'not_found', 'Not Found', 'The requested resource was not found.')));

  return app;
}

export async function startServer(): Promise<void> {
  const port = Number(process.env.PORT ?? 8081);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = buildServer();

  try {
    await server.listen({ port, host });
  } catch (error: unknown) {
    server.log.error({ code: 'server_start_failed' }, 'SketchTalk API failed to start');
    process.exitCode = 1;
    if (process.env.NODE_ENV === 'development') {
      server.log.debug({ errorType: error instanceof Error ? error.name : 'unknown' }, 'Startup failure detail');
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  void startServer();
}
