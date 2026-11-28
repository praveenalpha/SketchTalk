export declare const reviewCategories: readonly ['clarity', 'completeness', 'possible_accuracy_issue'];
export type ReviewCategory = (typeof reviewCategories)[number];

export declare const reviewSeverities: readonly ['note', 'suggestion', 'concern'];
export type ReviewSeverity = (typeof reviewSeverities)[number];

export declare const reviewDispositions: readonly ['pending', 'accepted', 'dismissed'];
export type ReviewDisposition = (typeof reviewDispositions)[number];

export declare const reviewStatuses: readonly ['queued', 'running', 'completed', 'failed'];
export type ReviewStatus = (typeof reviewStatuses)[number];

export declare const reviewLimits: Readonly<{
  summaryCodePoints: 500;
  findingCount: 12;
  findingMessageCodePoints: 500;
  suggestedQuestionCodePoints: 300;
  suggestedRewriteCodePoints: 1000;
}>;

export interface ReviewFindingContent {
  category: ReviewCategory;
  severity: ReviewSeverity;
  message: string;
  suggestedQuestion?: string;
  suggestedRewrite?: string;
}

export interface ReviewFinding extends ReviewFindingContent {
  id: string;
  disposition: ReviewDisposition;
}

/** Untrusted-output shape returned by a reviewer before IDs/dispositions are assigned. */
export interface ReviewOutput {
  summary: string;
  findings: ReviewFindingContent[];
}

/** API view of a review tied to one immutable brief revision. */
export interface ReviewResource extends ReviewOutput {
  id: string;
  briefVersionId: string;
  status: ReviewStatus;
  findings: ReviewFinding[];
  createdAt: string;
  completedAt: string | null;
}

export declare class ReviewSchemaError extends Error {}
export declare function parseReviewOutput(input: unknown): ReviewOutput;
export declare function parseReviewFinding(input: unknown): ReviewFinding;
export declare function parseReviewResource(input: unknown): ReviewResource;
