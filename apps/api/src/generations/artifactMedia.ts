import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { resolve } from 'node:path';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { FastifyInstance } from 'fastify';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { recordProductEvent } from '../analytics/productEvents.js';

type MediaPurpose = 'preview' | 'download' | 'captions';
type MediaClaims = { uid: string; projectId: string; generationId: string; media: 'video' | 'captions'; purpose: MediaPurpose; exp: number };
const projectIdPattern = /^prj_[A-Za-z0-9_-]{16}$/u;
const generationIdPattern = /^gen_[A-Za-z0-9_-]{16}$/u;
const mediaTokenTtlSeconds = 5 * 60;
const localDevSecret = 'sketchtalk-local-media-signing-secret-change-before-production';
const isLocalFirestoreEmulator = /^(?:127\.0\.0\.1|localhost):\d+$/u.test(process.env.FIRESTORE_EMULATOR_HOST ?? '');
const isLocalEnvironment = process.env.NODE_ENV === 'test'
  || (process.env.NODE_ENV === 'development' && isLocalFirestoreEmulator);
const s3Client = new S3Client({
  region: 'auto',
  endpoint: process.env.R2_ENDPOINT,
  credentials: process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY
    ? { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY }
    : undefined,
  forcePathStyle: false,
});

function notFound(): ApiError { return new ApiError(404, 'not_found', 'Not Found', 'The requested media was not found or has expired.'); }
function getSigningSecret(): string {
  const secret = process.env.GENERATION_MEDIA_SIGNING_SECRET;
  if (secret && Buffer.byteLength(secret) >= 32) return secret;
  if (isLocalEnvironment) return localDevSecret;
  throw new ApiError(503, 'media_unavailable', 'Media unavailable', 'Media delivery is not configured.');
}
function sign(value: string, secret: string): string { return createHmac('sha256', secret).update(value).digest('base64url'); }
function issueMediaToken(claims: MediaClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${payload}.${sign(payload, getSigningSecret())}`;
}
function verifyMediaToken(token: string): MediaClaims {
  const parts = token.split('.');
  if (parts.length !== 2 || parts[0]!.length > 2048) throw notFound();
  const [payload, suppliedSignature] = parts as [string, string];
  const expectedSignature = sign(payload, getSigningSecret());
  const expected = Buffer.from(expectedSignature);
  const supplied = Buffer.from(suppliedSignature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw notFound();
  let claims: unknown;
  try { claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw notFound(); }
  if (typeof claims !== 'object' || claims === null || Array.isArray(claims)) throw notFound();
  const data = claims as Record<string, unknown>;
  if (typeof data.uid !== 'string' || data.uid.length < 1 || data.uid.length > 128
    || typeof data.projectId !== 'string' || !projectIdPattern.test(data.projectId)
    || typeof data.generationId !== 'string' || !generationIdPattern.test(data.generationId)
    || (data.media !== 'video' && data.media !== 'captions')
    || (data.purpose !== 'preview' && data.purpose !== 'download' && data.purpose !== 'captions')
    || !Number.isSafeInteger(data.exp) || (data.exp as number) <= Math.floor(Date.now() / 1000)) throw notFound();
  if ((data.media === 'captions') !== (data.purpose === 'captions')) throw notFound();
  return data as MediaClaims;
}

function safeStorageKey(key: unknown, claims: MediaClaims): key is string {
  const expectedFile = claims.media === 'video' ? 'video.mp4' : 'captions.vtt';
  return typeof key === 'string' && key === `private/${claims.uid}/${claims.projectId}/${claims.generationId}/${expectedFile}`;
}

function localMediaPath(key: string): string {
  const configured = process.env.LOCAL_GENERATION_ARTIFACT_DIRECTORY;
  const base = resolve(configured ?? resolve(process.cwd(), '../worker/generation-output'));
  const fullPath = resolve(base, key);
  if (!fullPath.startsWith(`${base}/`)) throw notFound();
  return fullPath;
}

function parseRange(range: string | undefined, size: number): { start: number; end: number } | null | 'invalid' {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/u.exec(range);
  if (!match || (!match[1] && !match[2])) return 'invalid';
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) return 'invalid';
  return { start, end: Math.min(end, size - 1) };
}

async function streamLocal(key: string, rangeHeader?: string) {
  const path = localMediaPath(key);
  const metadata = await stat(path);
  const range = parseRange(rangeHeader, metadata.size);
  if (range === 'invalid') return { invalidRange: true as const, size: metadata.size };
  const rangeValue = range ?? { start: 0, end: metadata.size - 1 };
  return {
    invalidRange: false as const,
    stream: createReadStream(path, range ? rangeValue : undefined),
    size: metadata.size,
    contentLength: rangeValue.end - rangeValue.start + 1,
    contentRange: range ? `bytes ${range.start}-${range.end}/${metadata.size}` : undefined,
    partial: range !== null,
  };
}

async function streamObject(key: string, rangeHeader?: string) {
  const bucket = process.env.R2_BUCKET;
  if (!bucket || !process.env.R2_ENDPOINT || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) {
    throw new Error('Private object storage configuration is incomplete.');
  }
  const response = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: key, ...(rangeHeader ? { Range: rangeHeader } : {}) }));
  if (!response.Body) throw new Error('Media object is empty.');
  return {
    invalidRange: false as const,
    stream: Readable.from(response.Body as AsyncIterable<Uint8Array>),
    size: response.ContentLength ?? 0,
    contentLength: response.ContentLength ?? undefined,
    contentRange: response.ContentRange ?? undefined,
    partial: response.ContentRange !== undefined,
  };
}

export function registerArtifactMediaRoutes(app: FastifyInstance): void {
  app.post<{ Params: { projectId: string; generationId: string }; Body: { purpose?: unknown } }>(
    '/v1/projects/:projectId/generations/:generationId/download-url', async (request, reply) => {
      const user = requireAuthenticatedUser(request);
      const { projectId, generationId } = request.params;
      if (!projectIdPattern.test(projectId) || !generationIdPattern.test(generationId)) throw notFound();
      const body = request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'purpose')
        || (body.purpose !== 'preview' && body.purpose !== 'download')) {
        throw new ApiError(422, 'validation_failed', 'Validation failed', 'Choose preview or download.');
      }
      const db = getFirebaseAdminFirestore();
      const projectRef = db.collection('users').doc(user.uid).collection('projects').doc(projectId);
      const [projectSnapshot, generationSnapshot, accountSnapshot] = await Promise.all([
        projectRef.get(), projectRef.collection('generations').doc(generationId).get(), db.collection('users').doc(user.uid).get(),
      ]);
      const generation = generationSnapshot.data();
      const artifact = generation && typeof generation.artifact === 'object' && generation.artifact !== null
        ? generation.artifact as Record<string, unknown> : null;
      if (!projectSnapshot.exists || projectSnapshot.get('isDeleted') !== false || accountSnapshot.get('accountState') === 'deletion_requested'
        || !generationSnapshot.exists || generationSnapshot.get('ownerUid') !== user.uid || generationSnapshot.get('status') !== 'ready'
        || !artifact || typeof artifact.fileName !== 'string') throw notFound();
      if (!process.env.PUBLIC_API_BASE_URL && !isLocalEnvironment) {
        throw new ApiError(503, 'media_unavailable', 'Media unavailable', 'Media delivery is not configured.');
      }
      const exp = Math.floor(Date.now() / 1000) + mediaTokenTtlSeconds;
      const media = issueMediaToken({ uid: user.uid, projectId, generationId, media: 'video', purpose: body.purpose, exp });
      const captions = issueMediaToken({ uid: user.uid, projectId, generationId, media: 'captions', purpose: 'captions', exp });
      const baseUrl = process.env.PUBLIC_API_BASE_URL?.replace(/\/+$/u, '')
        ?? (isLocalEnvironment ? 'http://127.0.0.1:8081' : '');
      return reply.code(200).send({
        url: `${baseUrl}/media/${media}`,
        captionsUrl: `${baseUrl}/media/${captions}`,
        expiresAt: new Date(exp * 1000).toISOString(),
        filename: artifact.fileName,
        mimeType: 'video/mp4',
        byteSize: artifact.byteSize,
      });
    },
  );

  app.get<{ Params: { token: string } }>('/media/:token', async (request, reply) => {
    try {
      const claims = verifyMediaToken(request.params.token);
      const projectRef = getFirebaseAdminFirestore().collection('users').doc(claims.uid).collection('projects').doc(claims.projectId);
      const [projectSnapshot, generationSnapshot, accountSnapshot] = await Promise.all([
        projectRef.get(), projectRef.collection('generations').doc(claims.generationId).get(),
        getFirebaseAdminFirestore().collection('users').doc(claims.uid).get(),
      ]);
      const generation = generationSnapshot.data();
      const artifact = generation && typeof generation.artifact === 'object' && generation.artifact !== null
        ? generation.artifact as Record<string, unknown> : null;
      const objectKey = claims.media === 'video' ? artifact?.objectKey
        : artifact?.captions && typeof artifact.captions === 'object' ? (artifact.captions as Record<string, unknown>).objectKey : null;
      const expiresAt = generation?.artifactExpiresAt;
      if (!projectSnapshot.exists || projectSnapshot.get('isDeleted') !== false || accountSnapshot.get('accountState') === 'deletion_requested'
        || !generationSnapshot.exists || generationSnapshot.get('status') !== 'ready' || !safeStorageKey(objectKey, claims)
        || !(expiresAt instanceof Timestamp) || expiresAt.toMillis() <= Date.now()) throw notFound();

      const mediaMetadata = claims.media === 'video' ? artifact
        : artifact?.captions && typeof artifact.captions === 'object' ? artifact.captions as Record<string, unknown> : null;
      const mediaSize = mediaMetadata && Number.isSafeInteger(mediaMetadata.byteSize) ? mediaMetadata.byteSize as number : 0;
      if (mediaSize <= 0) throw notFound();
      const range = parseRange(request.headers.range, mediaSize);
      if (range === 'invalid') return reply.code(416).header('content-range', `bytes */${mediaSize}`).send();

      const data = process.env.R2_BUCKET ? await streamObject(objectKey, request.headers.range) : await streamLocal(objectKey, request.headers.range);
      if (data.invalidRange) return reply.code(416).header('content-range', `bytes */${data.size}`).send();
      const isVideo = claims.media === 'video';
      const fileName = isVideo ? String(artifact?.fileName ?? 'video.mp4') : String((artifact?.captions as Record<string, unknown> | undefined)?.fileName ?? 'captions.vtt');
      reply.code(data.partial ? 206 : 200)
        .type(isVideo ? 'video/mp4' : 'text/vtt; charset=utf-8')
        .header('accept-ranges', 'bytes')
        .header('content-disposition', `${isVideo && claims.purpose === 'download' ? 'attachment' : 'inline'}; filename="${fileName.replace(/["\\\r\n]/gu, '')}"`)
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff');
      if (data.contentLength !== undefined) reply.header('content-length', data.contentLength);
      if (data.contentRange) reply.header('content-range', data.contentRange);
      if (isVideo && claims.purpose === 'download') {
        reply.raw.once('finish', () => {
          if (reply.raw.statusCode >= 200 && reply.raw.statusCode < 300) {
            void recordProductEvent(getFirebaseAdminFirestore(), request.log, 'video_downloaded', claims.uid, claims.projectId, {
              bytesTransferred: data.contentLength ?? mediaSize,
            }, claims.generationId);
          }
        });
      }
      return reply.send(data.stream);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'media_unavailable') throw error;
      return reply.code(404).type('application/problem+json').send({ type: 'about:blank', title: 'Not Found', status: 404, code: 'not_found', detail: 'The requested media was not found or has expired.' });
    }
  });

  app.delete<{ Params: { projectId: string; generationId: string } }>(
    '/v1/projects/:projectId/generations/:generationId/artifact', async (request, reply) => {
      const user = requireAuthenticatedUser(request);
      const { projectId, generationId } = request.params;
      if (!projectIdPattern.test(projectId) || !generationIdPattern.test(generationId)) throw notFound();
      const db = getFirebaseAdminFirestore();
      const projectRef = db.collection('users').doc(user.uid).collection('projects').doc(projectId);
      const generationRef = projectRef.collection('generations').doc(generationId);
      const cleanupRef = db.collection('generationMediaCleanupQueue').doc(generationId);
      try {
        await db.runTransaction(async (transaction) => {
          const [projectSnapshot, generationSnapshot, cleanupSnapshot] = await Promise.all([
            transaction.get(projectRef), transaction.get(generationRef), transaction.get(cleanupRef),
          ]);
          if (!projectSnapshot.exists || projectSnapshot.get('ownerUid') !== user.uid || projectSnapshot.get('isDeleted') !== false
            || !generationSnapshot.exists || generationSnapshot.get('ownerUid') !== user.uid
            || generationSnapshot.get('status') !== 'ready' || !generationSnapshot.get('artifact')) throw notFound();
          if (cleanupSnapshot.exists) throw new ApiError(409, 'artifact_deletion_in_progress', 'Deletion in progress', 'The video file is already being removed.');
          const prefix = `private/${user.uid}/${projectId}/${generationId}/`;
          transaction.update(generationRef, {
            status: 'artifact_deleted', artifact: null, artifactExpiresAt: null,
            artifactDeletedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
          });
          transaction.create(cleanupRef, {
            ownerUid: user.uid, projectId, generationId, prefix, status: 'pending', attemptCount: 0,
            nextAttemptAt: Timestamp.now(), leaseUntil: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
          });
        });
        return reply.code(204).send();
      } catch (error) {
        if (error instanceof ApiError) throw error;
        request.log.error({ code: 'artifact_delete_failed' }, 'Artifact deletion request failed');
        throw new ApiError(503, 'storage_unavailable', 'Storage unavailable', 'The video could not be scheduled for removal.');
      }
    },
  );
}
