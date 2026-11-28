import type { FastifyRequest } from 'fastify';
import type { AuthenticatedUser } from './verifyFirebaseToken.js';
import { ApiError } from '../errors.js';

/** Returns the user attached by the Firebase token verification hook. */
export function requireAuthenticatedUser(
  request: Pick<FastifyRequest, 'user'>,
): AuthenticatedUser {
  if (!request.user) {
    throw new ApiError(
      401,
      'unauthorized',
      'Unauthorized',
      'A valid bearer token is required.',
    );
  }

  return request.user;
}

/**
 * Confirms that a resource belongs to the authenticated user.
 * Missing/malformed ownership and foreign ownership share the same 404 response.
 */
export function requireResourceOwner(
  request: Pick<FastifyRequest, 'user'>,
  ownerUid: unknown,
): AuthenticatedUser {
  const user = requireAuthenticatedUser(request);
  if (typeof ownerUid !== 'string' || ownerUid !== user.uid) {
    throw new ApiError(
      404,
      'not_found',
      'Not Found',
      'The requested resource was not found.',
    );
  }

  return user;
}
