import { parseScene, sceneSchemaVersion, sceneVisualLimits } from './scenePolicy.js';
import { artworkBeats } from './artworkPolicy.js';

const planStatuses = Object.freeze(['draft', 'approved', 'superseded']);

export class PlanSchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PlanSchemaError';
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value, field, maxCodePoints) {
  if (typeof value !== 'string') throw new PlanSchemaError(`${field} must be text.`);
  const normalized = value.trim();
  const count = Array.from(normalized).length;
  if (count < 1 || count > maxCodePoints) throw new PlanSchemaError(`${field} must contain 1–${maxCodePoints} characters.`);
  return normalized;
}

function parseContent(input, targetDurationSeconds) {
  if (!isRecord(input) || Object.keys(input).some((key) => !['scriptText', 'scenes'].includes(key))) {
    throw new PlanSchemaError('Plan content must contain only scriptText and scenes.');
  }
  const scriptText = text(input.scriptText, 'scriptText', sceneVisualLimits.scriptCodePoints);
  if (!Array.isArray(input.scenes) || input.scenes.length < 1 || input.scenes.length > sceneVisualLimits.sceneCount) {
    throw new PlanSchemaError(`scenes must contain 1–${sceneVisualLimits.sceneCount} items.`);
  }
  let scenes;
  try {
    scenes = input.scenes.map(parseScene);
  } catch (error) {
    if (error instanceof Error) throw new PlanSchemaError(error.message);
    throw new PlanSchemaError('A scene is invalid.');
  }
  const ids = new Set(scenes.map((scene) => scene.sceneId));
  if (ids.size !== scenes.length) throw new PlanSchemaError('sceneId values must be unique.');
  if (scenes.some((scene, index) => scene.order !== index + 1)) throw new PlanSchemaError('Scene order values must be contiguous and start at 1.');
  const artwork = scenes.filter(({ visual }) => visual.type === 'artwork_scene');
  if (artwork.length) {
    const first = artwork[0].visual;
    if (scenes.length !== artworkBeats.length || scenes.some(({ visual }, index) => visual.type !== 'artwork_scene'
      || visual.artworkSetId !== first.artworkSetId || visual.artworkHash !== first.artworkHash || visual.beat !== artworkBeats[index])) {
      throw new PlanSchemaError('Artwork scenes must use one set and follow the order notice, reach, lift, react.');
    }
  }
  const totalDuration = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  const tolerance = Math.max(3, Math.round(targetDurationSeconds * 0.15));
  if (Math.abs(totalDuration - targetDurationSeconds) > tolerance) {
    throw new PlanSchemaError(`Scene durations must total approximately ${targetDurationSeconds} seconds.`);
  }
  return { scriptText, scenes };
}

export function estimateNarrationDurationSeconds(scriptText) {
  if (typeof scriptText !== 'string') throw new PlanSchemaError('scriptText must be text.');
  const words = scriptText.trim().split(/\s+/u).filter(Boolean).length;
  return Math.max(1, Math.round(words / 130 * 60));
}

/** Require explicit approval acknowledgement for estimates well outside target length. */
export function isNarrationTimingMismatch(estimatedSeconds, targetSeconds) {
  if (![30, 60, 90].includes(targetSeconds) || !Number.isFinite(estimatedSeconds) || estimatedSeconds < 0) {
    throw new PlanSchemaError('Narration timing values are invalid.');
  }
  const toleranceSeconds = Math.max(10, Math.ceil(targetSeconds * 0.25));
  return Math.abs(estimatedSeconds - targetSeconds) > toleranceSeconds;
}

/** Validate model output or user edits against a target duration. */
export function parsePlanDraft(input, targetDurationSeconds) {
  if (![30, 60, 90].includes(targetDurationSeconds)) throw new PlanSchemaError('Target duration is unsupported.');
  const content = parseContent(input, targetDurationSeconds);
  return { ...content, estimatedDurationSeconds: estimateNarrationDurationSeconds(content.scriptText) };
}

/** Validate the public API representation of a saved plan. */
export function parsePlanResource(input) {
  const allowed = new Set([
    'id', 'version', 'briefVersionId', 'reviewId', 'status', 'scriptText', 'estimatedDurationSeconds',
    'scenes', 'sceneSchemaVersion', 'contentHash', 'createdAt', 'approvedAt', 'modelProvider', 'modelId',
  ]);
  if (!isRecord(input) || Object.keys(input).some((key) => !allowed.has(key))) throw new PlanSchemaError('Plan resource contains an unsupported field.');
  const id = text(input.id, 'id', 100);
  const briefVersionId = text(input.briefVersionId, 'briefVersionId', 100);
  if (!/^pln_[A-Za-z0-9_-]{16}$/u.test(id) || !/^brf_[A-Za-z0-9_-]{16}$/u.test(briefVersionId)) throw new PlanSchemaError('Plan identifiers are invalid.');
  if (input.reviewId !== null && typeof input.reviewId !== 'string') throw new PlanSchemaError('reviewId must be text or null.');
  if (typeof input.reviewId === 'string' && !/^rev_[A-Za-z0-9_-]{16}$/u.test(input.reviewId)) throw new PlanSchemaError('reviewId is invalid.');
  if (!planStatuses.includes(input.status)) throw new PlanSchemaError('Plan status is unsupported.');
  if (input.sceneSchemaVersion !== sceneSchemaVersion) throw new PlanSchemaError('Scene schema version is unsupported.');
  const createdAt = text(input.createdAt, 'createdAt', 40);
  const approvedAt = input.approvedAt === null ? null : text(input.approvedAt, 'approvedAt', 40);
  if ((input.status === 'approved' && approvedAt === null) || (input.status === 'draft' && approvedAt !== null)) {
    throw new PlanSchemaError('Approval timestamp does not match the plan status.');
  }
  if (Number.isNaN(Date.parse(createdAt)) || (approvedAt !== null && Number.isNaN(Date.parse(approvedAt)))) throw new PlanSchemaError('Plan timestamps must be valid date-time values.');
  if (typeof input.estimatedDurationSeconds !== 'number' || !Number.isFinite(input.estimatedDurationSeconds) || input.estimatedDurationSeconds < 1 || input.estimatedDurationSeconds > 3600) {
    throw new PlanSchemaError('estimatedDurationSeconds is invalid.');
  }
  if (input.estimatedDurationSeconds !== estimateNarrationDurationSeconds(input.scriptText)) {
    throw new PlanSchemaError('estimatedDurationSeconds must match the script estimate.');
  }
  if (typeof input.contentHash !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(input.contentHash)) throw new PlanSchemaError('contentHash is invalid.');
  const modelProvider = input.modelProvider === null ? null : text(input.modelProvider, 'modelProvider', 40);
  const modelId = input.modelId === null ? null : text(input.modelId, 'modelId', 100);
  const scenesDuration = Array.isArray(input.scenes)
    ? input.scenes.reduce((sum, scene) => sum + (isRecord(scene) && typeof scene.durationSeconds === 'number' ? scene.durationSeconds : 0), 0)
    : 0;
  const content = parseContent({ scriptText: input.scriptText, scenes: input.scenes }, scenesDuration);
  if (!Number.isSafeInteger(input.version) || input.version < 1) throw new PlanSchemaError('version must be a positive integer.');
  return {
    id,
    version: input.version,
    briefVersionId,
    reviewId: input.reviewId,
    status: input.status,
    ...content,
    estimatedDurationSeconds: input.estimatedDurationSeconds,
    sceneSchemaVersion: sceneSchemaVersion,
    contentHash: input.contentHash,
    createdAt,
    approvedAt,
    modelProvider,
    modelId,
  };
}
