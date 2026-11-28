import type { BriefReviewer } from './BriefReviewer.js';
import { GeminiBriefReviewer } from './GeminiBriefReviewer.js';
import { localMockBriefReviewer } from './LocalMockBriefReviewer.js';

/** Mock is the safe default. Live Gemini calls require explicit provider opt-in and a server key. */
export function getBriefReviewer(): BriefReviewer {
  const provider = process.env.BRIEF_REVIEW_PROVIDER?.trim().toLowerCase() || 'mock';
  if (provider === 'mock') return localMockBriefReviewer;
  if (provider !== 'gemini') throw new Error('Review provider configuration is unavailable.');

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || process.env.GEMINI_PAID_SERVICE_CONFIRMED !== 'true') {
    throw new Error('Review provider configuration is unavailable.');
  }
  return new GeminiBriefReviewer(apiKey);
}
