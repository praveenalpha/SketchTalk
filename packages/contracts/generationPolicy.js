export const generationStatuses = Object.freeze([
  'queued',
  'running',
  'ready',
  'failed',
  'artifact_deleted',
]);

export const generationStages = Object.freeze([
  'queued',
  'narrating',
  'captioning',
  'rendering',
  'assembling',
  'uploading',
  'verifying',
  'complete',
]);

export const generationLimits = Object.freeze({
  maxAttempts: 3,
  maxFileNameCodePoints: 120,
  maxArtifactBytes: 2_000_000_000,
  maxArtifactDimension: 3840,
  maxArtifactDurationSeconds: 120,
});

export const generationErrorMessages = Object.freeze({
  plan_changed: 'The approved plan changed. Review and approve it before generating again.',
  quota_exceeded: 'The generation limit has been reached. Try again later.',
  queue_unavailable: 'The generation service could not start the job.',
  narration_unavailable: 'Narration could not be created.',
  artwork_unavailable: 'The approved artwork could not be loaded. Check the artwork draft or renderer setup.',
  render_failed: 'The video could not be rendered.',
  artifact_invalid: 'The generated video did not pass verification.',
  storage_unavailable: 'The video could not be saved.',
  worker_timeout: 'Generation took too long to finish.',
  internal_error: 'Generation failed unexpectedly.',
});

export const generationErrorCodes = Object.freeze(Object.keys(generationErrorMessages));

export class GenerationSchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GenerationSchemaError';
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyKeys(value, allowed, label) {
  if (!isRecord(value) || Object.keys(value).some((key) => !allowed.has(key))) {
    throw new GenerationSchemaError(`${label} contains unsupported fields.`);
  }
}

function timestamp(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value) || Number.isNaN(Date.parse(value))) {
    throw new GenerationSchemaError(`${label} must be a UTC ISO timestamp.`);
  }
  return value;
}

function parseCaptions(input) {
  if (input === null) return null;
  onlyKeys(input, new Set(['fileName', 'mimeType', 'byteSize', 'checksumSha256']), 'Caption artifact');
  if (typeof input.fileName !== 'string' || Array.from(input.fileName).length < 1 || Array.from(input.fileName).length > generationLimits.maxFileNameCodePoints || /[\\/\u0000-\u001f\u007f]/u.test(input.fileName)) {
    throw new GenerationSchemaError('Caption fileName is invalid.');
  }
  if (input.mimeType !== 'text/vtt' || !Number.isSafeInteger(input.byteSize) || input.byteSize < 1 || input.byteSize > 1_000_000) {
    throw new GenerationSchemaError('Caption metadata is invalid.');
  }
  if (typeof input.checksumSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(input.checksumSha256)) {
    throw new GenerationSchemaError('Caption checksumSha256 is invalid.');
  }
  return { fileName: input.fileName, mimeType: input.mimeType, byteSize: input.byteSize, checksumSha256: input.checksumSha256 };
}

function parseArtifact(input) {
  if (input === null) return null;
  onlyKeys(input, new Set(['fileName', 'mimeType', 'byteSize', 'durationSeconds', 'width', 'height', 'checksumSha256', 'captions']), 'Artifact');
  if (typeof input.fileName !== 'string' || Array.from(input.fileName).length < 1 || Array.from(input.fileName).length > generationLimits.maxFileNameCodePoints || /[\\/\u0000-\u001f\u007f]/u.test(input.fileName)) {
    throw new GenerationSchemaError('Artifact fileName is invalid.');
  }
  if (input.mimeType !== 'video/mp4') throw new GenerationSchemaError('Artifact mimeType is unsupported.');
  if (!Number.isSafeInteger(input.byteSize) || input.byteSize < 1 || input.byteSize > generationLimits.maxArtifactBytes) {
    throw new GenerationSchemaError('Artifact byteSize is invalid.');
  }
  if (typeof input.durationSeconds !== 'number' || !Number.isFinite(input.durationSeconds) || input.durationSeconds <= 0 || input.durationSeconds > generationLimits.maxArtifactDurationSeconds) {
    throw new GenerationSchemaError('Artifact durationSeconds is invalid.');
  }
  for (const field of ['width', 'height']) {
    if (!Number.isSafeInteger(input[field]) || input[field] < 1 || input[field] > generationLimits.maxArtifactDimension) {
      throw new GenerationSchemaError(`Artifact ${field} is invalid.`);
    }
  }
  if (typeof input.checksumSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(input.checksumSha256)) {
    throw new GenerationSchemaError('Artifact checksumSha256 is invalid.');
  }
  const captions = parseCaptions(input.captions);
  if (captions === null) throw new GenerationSchemaError('A ready artifact must include captions.');
  return {
    fileName: input.fileName,
    mimeType: input.mimeType,
    byteSize: input.byteSize,
    durationSeconds: input.durationSeconds,
    width: input.width,
    height: input.height,
    checksumSha256: input.checksumSha256,
    captions,
  };
}

/** Parse the public generation resource. Storage object keys and provider diagnostics are never accepted. */
export function parseGenerationResource(input) {
  onlyKeys(input, new Set([
    'id', 'planId', 'planHash', 'status', 'stage', 'progressPercent', 'attemptCount',
    'retryable', 'demoMode', 'localNarration', 'artifact', 'error', 'createdAt', 'updatedAt', 'completedAt',
  ]), 'Generation resource');

  if (typeof input.id !== 'string' || !/^gen_[A-Za-z0-9_-]{16}$/u.test(input.id)) throw new GenerationSchemaError('Generation id is invalid.');
  if (typeof input.planId !== 'string' || !/^pln_[A-Za-z0-9_-]{16}$/u.test(input.planId)) throw new GenerationSchemaError('Generation planId is invalid.');
  if (typeof input.planHash !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(input.planHash)) throw new GenerationSchemaError('Generation planHash is invalid.');
  if (!generationStatuses.includes(input.status)) throw new GenerationSchemaError('Generation status is unsupported.');
  if (!generationStages.includes(input.stage)) throw new GenerationSchemaError('Generation stage is unsupported.');
  if (!Number.isSafeInteger(input.progressPercent) || input.progressPercent < 0 || input.progressPercent > 100) throw new GenerationSchemaError('Generation progressPercent is invalid.');
  if (!Number.isSafeInteger(input.attemptCount) || input.attemptCount < 0 || input.attemptCount > generationLimits.maxAttempts) throw new GenerationSchemaError('Generation attemptCount is invalid.');
  if (typeof input.retryable !== 'boolean') throw new GenerationSchemaError('Generation retryable must be boolean.');
  if (typeof input.demoMode !== 'boolean') throw new GenerationSchemaError('Generation demoMode must be boolean.');
  if (input.localNarration !== undefined && (input.localNarration !== 'macos' || !input.demoMode)) {
    throw new GenerationSchemaError('Local narration is unsupported.');
  }

  const createdAt = timestamp(input.createdAt, 'createdAt');
  const updatedAt = timestamp(input.updatedAt, 'updatedAt');
  const completedAt = input.completedAt === null ? null : timestamp(input.completedAt, 'completedAt');
  const artifact = parseArtifact(input.artifact);
  let error = null;
  if (input.error !== null) {
    onlyKeys(input.error, new Set(['code', 'message', 'failedStage', 'retryable']), 'Generation error');
    if (!generationErrorCodes.includes(input.error.code) || input.error.message !== generationErrorMessages[input.error.code]) {
      throw new GenerationSchemaError('Generation error is invalid.');
    }
    if (!generationStages.includes(input.error.failedStage) || input.error.failedStage === 'complete') {
      throw new GenerationSchemaError('Generation error failedStage is invalid.');
    }
    if (typeof input.error.retryable !== 'boolean') throw new GenerationSchemaError('Generation error retryable must be boolean.');
    error = {
      code: input.error.code,
      message: input.error.message,
      failedStage: input.error.failedStage,
      retryable: input.error.retryable,
    };
  }

  if (Date.parse(updatedAt) < Date.parse(createdAt)) throw new GenerationSchemaError('updatedAt cannot precede createdAt.');
  if (input.status === 'queued' && (input.stage !== 'queued' || input.progressPercent !== 0 || input.attemptCount !== 0 || completedAt !== null || artifact !== null || error !== null || input.retryable)) {
    throw new GenerationSchemaError('Queued generation fields are inconsistent.');
  }
  if (input.status === 'running' && (input.stage === 'queued' || input.stage === 'complete' || input.attemptCount < 1 || completedAt !== null || artifact !== null || error !== null || input.retryable)) {
    throw new GenerationSchemaError('Running generation fields are inconsistent.');
  }
  if (input.status === 'ready' && (input.stage !== 'complete' || input.progressPercent !== 100 || input.attemptCount < 1 || completedAt === null || artifact === null || error !== null || input.retryable)) {
    throw new GenerationSchemaError('Ready generation fields are inconsistent.');
  }
  if (input.status === 'failed' && (input.stage === 'complete' || completedAt === null || artifact !== null || error === null || input.retryable !== error.retryable || input.stage !== error.failedStage)) {
    throw new GenerationSchemaError('Failed generation fields are inconsistent.');
  }
  if (input.status === 'artifact_deleted' && (input.stage !== 'complete' || input.progressPercent !== 100 || input.attemptCount < 1 || completedAt === null || artifact !== null || error !== null || input.retryable)) {
    throw new GenerationSchemaError('Deleted-artifact generation fields are inconsistent.');
  }

  return {
    id: input.id,
    planId: input.planId,
    planHash: input.planHash,
    status: input.status,
    stage: input.stage,
    progressPercent: input.progressPercent,
    attemptCount: input.attemptCount,
    retryable: input.retryable,
    demoMode: input.demoMode,
    ...(input.localNarration === 'macos' ? { localNarration: input.localNarration } : {}),
    artifact,
    error,
    createdAt,
    updatedAt,
    completedAt,
  };
}
