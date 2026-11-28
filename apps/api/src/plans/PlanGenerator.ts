import type { ProjectDurationSeconds } from '@sketchtalk/contracts';

export interface PlanGenerationInput {
  description: string;
  targetDurationSeconds: ProjectDurationSeconds;
  reviewContext?: string;
}

export interface PlanGenerationResult {
  output: unknown;
  usage: { inputTokens: number | null; outputTokens: number | null };
}

export interface PlanGenerator {
  readonly provider: string;
  readonly modelId: string;
  readonly promptVersion: string;
  generate(input: PlanGenerationInput): Promise<PlanGenerationResult>;
}
