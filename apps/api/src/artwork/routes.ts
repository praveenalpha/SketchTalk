import type { FastifyInstance } from 'fastify';
import { artworkRoles, artworkSetIdPattern, parseArtworkManifest, type ArtworkRole } from '@sketchtalk/contracts/artworkPolicy';
import { requireAuthenticatedUser } from '../auth/authorization.js';
import { getFirebaseAdminFirestore } from '../firebase/firestore.js';
import { ApiError } from '../errors.js';
import { artworkDigest } from './imageFiles.js';
import { getArtworkMode } from './provider.js';
import { readArtwork } from './storage.js';

const notFound = () => new ApiError(404, 'not_found', 'Not Found', 'The artwork was not found.');

export function registerArtworkRoutes(app: FastifyInstance): void {
  app.get('/v1/artwork/capability', async (request) => {
    requireAuthenticatedUser(request);
    return { mode: getArtworkMode() };
  });
  app.get<{ Params: { projectId: string; setId: string; role: string } }>('/v1/projects/:projectId/artwork/:setId/:role', async (request, reply) => {
    const { uid } = requireAuthenticatedUser(request);
    const { projectId, setId, role: roleParam } = request.params;
    const role = artworkRoles.find((known): known is ArtworkRole => known === roleParam);
    if (!/^prj_[A-Za-z0-9_-]{16}$/u.test(projectId) || !artworkSetIdPattern.test(setId) || !role) throw notFound();
    const projectRef = getFirebaseAdminFirestore().collection('users').doc(uid).collection('projects').doc(projectId);
    const [project, artwork] = await Promise.all([projectRef.get(), projectRef.collection('artworkSets').doc(setId).get()]);
    if (project.get('ownerUid') !== uid || project.get('isDeleted') !== false || !artwork.exists) throw notFound();
    try {
      const manifest = parseArtworkManifest(artwork.get('manifest'));
      const bytes = await readArtwork(uid, projectId, setId, role);
      if (bytes.length !== manifest[role].byteSize || artworkDigest(bytes) !== manifest[role].checksum) throw notFound();
      return reply.header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').type('image/png').send(bytes);
    } catch { throw notFound(); }
  });
}
