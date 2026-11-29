import { pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import { OAuth2Client } from 'google-auth-library';
import { processGenerationTask, RetryableGenerationError } from './processGeneration.js';

const oauth = new OAuth2Client();
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

async function isAuthorized(authorization: string | undefined): Promise<boolean> {
  const match = typeof authorization === 'string' ? /^Bearer\s+([^\s]+)$/iu.exec(authorization.trim()) : null;
  if (!match) return false;
  const token = match[1]!;
  const localSecret = process.env.GENERATION_WORKER_TOKEN;
  if (process.env.NODE_ENV !== 'production' && localSecret && token === localSecret) return true;
  const audience = process.env.GENERATION_WORKER_AUDIENCE ?? process.env.GENERATION_WORKER_URL;
  const expectedEmail = process.env.GENERATION_WORKER_SERVICE_ACCOUNT;
  if (!audience || !expectedEmail) return false;
  try {
    const ticket = await oauth.verifyIdToken({ idToken: token, audience });
    const payload = ticket.getPayload();
    return payload?.email === expectedEmail && payload.email_verified === true;
  } catch {
    return false;
  }
}

export function buildGenerationWorkerServer() {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers.x-api-key'], censor: '[REDACTED]' },
    },
  });
  app.get('/healthz', async () => ({ status: 'ok', service: 'sketchtalk-generation-worker' }));
  app.post('/tasks/generate', async (request, reply) => {
    if (!await isAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'unauthorized' });
    const body: unknown = request.body;
    if (!isRecord(body) || Object.keys(body).some((key) => !['projectId', 'generationId'].includes(key))
      || typeof body.projectId !== 'string' || typeof body.generationId !== 'string') {
      return reply.code(422).send({ error: 'invalid_task' });
    }
    try {
      await processGenerationTask({ projectId: body.projectId, generationId: body.generationId });
      return reply.code(204).send();
    } catch (error) {
      if (error instanceof RetryableGenerationError) return reply.code(503).send({ error: 'retryable_generation_failure' });
      request.log.error({ event: 'generation_task_failed', severity: 'ERROR', code: 'generation_task_failed', projectId: body.projectId, generationId: body.generationId }, 'Generation task failed safely.');
      return reply.code(500).send({ error: 'generation_failed' });
    }
  });
  return app;
}

export async function startGenerationWorkerServer(): Promise<void> {
  const app = buildGenerationWorkerServer();
  const port = Number(process.env.PORT ?? process.env.GENERATION_WORKER_PORT ?? 8090);
  await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  void startGenerationWorkerServer().catch(() => {
    process.stderr.write('Generation worker could not start.\n');
    process.exitCode = 1;
  });
}
