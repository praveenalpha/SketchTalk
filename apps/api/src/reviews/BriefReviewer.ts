import type { ProjectDurationSeconds } from '@sketchtalk/contracts';
import type { ReviewOutput } from '@sketchtalk/contracts/reviewPolicy';

/** The minimum immutable brief context needed by a reviewer implementation. */
export interface ReviewBriefInput {
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
}

export interface ReviewProviderResult {
  output: ReviewOutput;
  usage: { inputTokens: number | null; outputTokens: number | null };
}

/** Provider boundary used by review orchestration; implementations return schema-safe output. */
export interface BriefReviewer {
  readonly provider: string;
  readonly modelId: string;
  readonly promptVersion: string;
  review(brief: ReviewBriefInput): Promise<ReviewProviderResult>;
}
