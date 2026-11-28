import { Buffer } from 'node:buffer';
import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import type { FastifyInstance } from 'fastify';
import { projectDurationSeconds, type ProjectDurationSeconds } from '@sketchtalk/contracts/briefPolicy';
import { requireAuthenticatedUser, requireResourceOwner } from '../auth/authorization.js';
import { ApiError } from '../errors.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const MAX_CURSOR_LENGTH = 512;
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

type ProjectCursor = {
  v: 1;
  id: string;
  seconds: number;
  nanoseconds: number;
};

function validationError(detail: string): ApiError {
  return new ApiError(422, 'validation_failed', 'Validation failed', detail);
}

function parsePageSize(value: string | null): number {
  if (value === null) return DEFAULT_PAGE_SIZE;
  if (!/^[1-9]\d*$/u.test(value)) {
    throw validationError('Limit must be a positive integer no greater than 50.');
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_PAGE_SIZE) {
    throw validationError('Limit must be a positive integer no greater than 50.');
  }
  return parsed;
}

function getSingleQueryParameter(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  if (values.length > 1) throw validationError(`Query parameter '${name}' may be provided only once.`);
  return values[0] ?? null;
}

function decodeCursor(value: string | null): ProjectCursor | null {
  if (value === null) return null;
  if (value.length === 0 || value.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw validationError('Cursor is invalid.');
  }

  try {
    const json = Buffer.from(value, 'base64url').toString('utf8');
    if (Buffer.from(json, 'utf8').toString('base64url') !== value) {
      throw validationError('Cursor is invalid.');
    }
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw validationError('Cursor is invalid.');
    }

    const cursor = parsed as Record<string, unknown>;
    if (
      Object.keys(cursor).sort().join(',') !== 'id,nanoseconds,seconds,v'
      || cursor.v !== 1
      || typeof cursor.id !== 'string'
      || !/^prj_[A-Za-z0-9_-]{16}$/u.test(cursor.id)
      || typeof cursor.seconds !== 'number'
      || !Number.isSafeInteger(cursor.seconds)
      || cursor.seconds < 0
      || cursor.seconds > 253_402_300_799
      || typeof cursor.nanoseconds !== 'number'
      || !Number.isInteger(cursor.nanoseconds)
      || cursor.nanoseconds < 0
      || cursor.nanoseconds > 999_999_999
    ) {
      throw validationError('Cursor is invalid.');
    }

    return {
      v: 1,
      id: cursor.id,
      seconds: cursor.seconds,
      nanoseconds: cursor.nanoseconds,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw validationError('Cursor is invalid.');
  }
}

function encodeCursor(cursor: ProjectCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function mapProjectSummary(document: FirebaseFirestore.QueryDocumentSnapshot): {
  id: string;
  title: string;
  workflowStage: string;
  targetDurationSeconds: ProjectDurationSeconds;
  updatedAt: string;
} {
  const data = document.data();
  if (
    typeof data.title !== 'string'
    || typeof data.workflowStage !== 'string'
    || !validStages.has(data.workflowStage)
    || typeof data.targetDurationSeconds !== 'number'
    || !validDurations.has(data.targetDurationSeconds)
    || !(data.updatedAt instanceof Timestamp)
  ) {
    throw new ApiError(
      500,
      'internal_error',
      'Internal Server Error',
      'A project record could not be read.',
    );
  }

  return {
    id: document.id,
    title: data.title,
    workflowStage: data.workflowStage,
    targetDurationSeconds: data.targetDurationSeconds as ProjectDurationSeconds,
    updatedAt: data.updatedAt.toDate().toISOString(),
  };
}

export function registerListProjectsRoute(app: FastifyInstance): void {
  app.get('/v1/projects', async (request, reply) => {
    const user = requireAuthenticatedUser(request);
    const queryParams = new URL(request.url, 'http://localhost').searchParams;
    const pageSize = parsePageSize(getSingleQueryParameter(queryParams, 'limit'));
    const cursor = decodeCursor(getSingleQueryParameter(queryParams, 'cursor'));
    const firestore = getFirebaseAdminFirestore();

    let query = firestore
      .collection('users')
      .doc(user.uid)
      .collection('projects')
      .where('isDeleted', '==', false)
      .orderBy('updatedAt', 'desc')
      .orderBy(FieldPath.documentId(), 'asc');

    if (cursor) {
      query = query.startAfter(new Timestamp(cursor.seconds, cursor.nanoseconds), cursor.id);
    }

    let documents: FirebaseFirestore.QueryDocumentSnapshot[];
    try {
      const snapshot = await query.limit(pageSize + 1).get();
      documents = snapshot.docs;
    } catch {
      request.log.error({ code: 'project_list_failed' }, 'Project list request failed');
      throw new ApiError(
        503,
        'firestore_unavailable',
        'Database unavailable',
        'Projects could not be loaded right now.',
      );
    }

    const hasMore = documents.length > pageSize;
    const page = documents.slice(0, pageSize);
    const items = page.map((document) => {
      requireResourceOwner(request, document.get('ownerUid'));
      return mapProjectSummary(document);
    });
    const lastDocument = page.at(-1);
    const nextCursor = hasMore && lastDocument
      ? encodeCursor({
        v: 1,
        id: lastDocument.id,
        seconds: lastDocument.get('updatedAt').seconds,
        nanoseconds: lastDocument.get('updatedAt').nanoseconds,
      })
      : null;

    return reply.code(200).send({ items, nextCursor });
  });
}
