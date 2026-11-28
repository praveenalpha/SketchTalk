import type { ProjectDurationSeconds } from '@sketchtalk/contracts';
import type { ReviewOutput } from '@sketchtalk/contracts/reviewPolicy';

/** The minimum immutable brief context needed by a reviewer implementation. */
export interface ReviewBriefInput {
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
}

/** Provider boundary used by review orchestration; implementations return schema-safe output. */
export interface BriefReviewer {
  review(brief: ReviewBriefInput): Promise<ReviewOutput>;
}
