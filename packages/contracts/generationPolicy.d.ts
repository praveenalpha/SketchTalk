export type GenerationStatus = 'queued' | 'running' | 'ready' | 'failed' | 'artifact_deleted';
export type GenerationStage = 'queued' | 'narrating' | 'captioning' | 'rendering' | 'assembling' | 'uploading' | 'verifying' | 'complete';
export type GenerationErrorCode = 'plan_changed' | 'quota_exceeded' | 'queue_unavailable' | 'narration_unavailable' | 'artwork_unavailable' | 'render_failed' | 'artifact_invalid' | 'storage_unavailable' | 'worker_timeout' | 'internal_error';
export declare const generationStatuses: readonly GenerationStatus[];
export declare const generationStages: readonly GenerationStage[];
export declare const generationErrorCodes: readonly GenerationErrorCode[];
export declare const generationErrorMessages: Readonly<Record<GenerationErrorCode, string>>;
export declare const generationLimits: Readonly<{
  maxAttempts: 3;
  maxFileNameCodePoints: 120;
  maxArtifactBytes: 2000000000;
  maxArtifactDimension: 3840;
  maxArtifactDurationSeconds: 120;
}>;
export interface GenerationArtifactResource {
  fileName: string;
  mimeType: 'video/mp4';
  byteSize: number;
  durationSeconds: number;
  width: number;
  height: number;
  checksumSha256: string;
  captions: GenerationCaptionArtifactResource;
}
export interface GenerationCaptionArtifactResource {
  fileName: string;
  mimeType: 'text/vtt';
  byteSize: number;
  checksumSha256: string;
}
export interface GenerationErrorResource {
  code: GenerationErrorCode;
  message: string;
  failedStage: Exclude<GenerationStage, 'complete'>;
  retryable: boolean;
}
export interface GenerationResource {
  id: string;
  planId: string;
  planHash: string;
  status: GenerationStatus;
  stage: GenerationStage;
  progressPercent: number;
  attemptCount: number;
  retryable: boolean;
  demoMode: boolean;
  localNarration?: 'macos';
  artifact: GenerationArtifactResource | null;
  error: GenerationErrorResource | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
export declare class GenerationSchemaError extends Error {}
export declare function parseGenerationResource(input: unknown): GenerationResource;
