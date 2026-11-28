import type { PlanScene } from './scenePolicy.js';

export type ApiTimestamp = string;

export type PlanStatus = 'draft' | 'approved' | 'superseded';
export interface PlanDraftInput { scriptText: string; scenes: PlanScene[] }
export interface ParsedPlanDraft extends PlanDraftInput { estimatedDurationSeconds: number }
export interface PlanResource extends ParsedPlanDraft {
  id: string;
  version: number;
  briefVersionId: string;
  reviewId: string | null;
  status: PlanStatus;
  sceneSchemaVersion: 1;
  contentHash: string;
  createdAt: ApiTimestamp;
  approvedAt: ApiTimestamp | null;
  modelProvider: string | null;
  modelId: string | null;
}
export interface CreatePlanRequest {
  briefVersionId?: string;
  reviewId?: string;
  force?: boolean;
}
export interface CreatePlanResponse {
  plan: PlanResource;
  cached: boolean;
  isCurrent: boolean;
}
export interface SavePlanRevisionRequest extends PlanDraftInput {
  expectedVersion: number;
}
export interface ApprovePlanRequest { contentHash: string; acknowledgeNarrationTimingMismatch?: boolean }
export interface SavePlanRevisionResponse { plan: PlanResource; isCurrent: boolean }
export interface ApprovePlanResponse { plan: PlanResource; approvedAt: ApiTimestamp }
export declare class PlanSchemaError extends Error {}
export declare function estimateNarrationDurationSeconds(scriptText: string): number;
export declare function isNarrationTimingMismatch(estimatedSeconds: number, targetSeconds: number): boolean;
export declare function parsePlanDraft(input: unknown, targetDurationSeconds: number): ParsedPlanDraft;
export declare function parsePlanResource(input: unknown): PlanResource;
