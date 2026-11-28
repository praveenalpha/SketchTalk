import type { PlanGenerator } from './PlanGenerator.js';
import { GeminiPlanGenerator } from './GeminiPlanGenerator.js';
import { localMockPlanGenerator } from './LocalMockPlanGenerator.js';

/** Mock is the default; live generation requires explicit acknowledgement and a server-side key. */
export function getPlanGenerator(): PlanGenerator {
  const provider = process.env.PLAN_GENERATION_PROVIDER?.trim().toLowerCase() || 'mock';
  if (provider === 'mock') return localMockPlanGenerator;
  if (provider !== 'gemini') throw new Error('Plan provider configuration is unavailable.');
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || process.env.PLAN_GENERATION_PAID_SERVICE_CONFIRMED !== 'true') {
    throw new Error('Plan provider configuration is unavailable.');
  }
  return new GeminiPlanGenerator(apiKey);
}
