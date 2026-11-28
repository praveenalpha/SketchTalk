import { createHash } from 'node:crypto';
import { sceneSchemaVersion } from './scenePolicy.js';

/** Server-only canonical integrity hash. Import from the /planHash subpath, never into browser bundles. */
export function computePlanContentHash(briefVersionId, visualStyleId, scriptText, scenes) {
  return `sha256:${createHash('sha256').update(JSON.stringify([
    briefVersionId,
    sceneSchemaVersion,
    visualStyleId,
    scriptText,
    scenes,
  ])).digest('hex')}`;
}
