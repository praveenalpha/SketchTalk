import { parseReviewOutput } from '@sketchtalk/contracts/reviewPolicy';
import type { BriefReviewer, ReviewBriefInput } from './BriefReviewer.js';

const instructionalLanguage = /\b(explain|teach|lesson|show|solution|steps?|how to|walk through|algorithm|concept)\b/iu;
const concreteExample = /\b(example|input|output|sample|case|scenario|try|demonstrat\w*)\b/iu;
const audienceLanguage = /\b(audience|beginner|student|child|children|expert|learner|age\s*\d+|for kids|for developers)\b/iu;
const absoluteClaim = /\b(always|never|guaranteed|guarantee|everyone|no one|100 percent|100%)\b/iu;

/** Deterministic local rules for manual development. This implementation makes no network calls. */
export class LocalMockBriefReviewer implements BriefReviewer {
  readonly provider = 'local-mock';
  readonly modelId = 'rules-v1';
  readonly promptVersion = 'mock-review-v1';

  async review(brief: ReviewBriefInput) {
    const description = brief.description.trim();
    const findings: Array<Record<string, string>> = [];

    if (!audienceLanguage.test(description)) {
      findings.push({
        category: 'clarity',
        severity: 'suggestion',
        message: 'Naming the intended audience may help shape the wording and examples.',
        suggestedQuestion: 'Who is this video for?',
      });
    }

    if (instructionalLanguage.test(description) && !concreteExample.test(description)) {
      findings.push({
        category: 'completeness',
        severity: 'suggestion',
        message: 'A concrete example could make the explanation easier to follow.',
        suggestedQuestion: 'What example should the video walk through?',
      });
    }

    if (absoluteClaim.test(description)) {
      findings.push({
        category: 'possible_accuracy_issue',
        severity: 'concern',
        message: 'Absolute wording can hide exceptions; consider checking the claim or stating its limits.',
        suggestedQuestion: 'Does this claim have exceptions or a source you want to include?',
      });
    }

    const summary = findings.length === 0
      ? `Local mock review: no rule-based suggestions for this ${brief.targetDurationSeconds}-second draft. This is not an accuracy check.`
      : `Local mock review: ${findings.length} suggestion${findings.length === 1 ? '' : 's'} to consider for this ${brief.targetDurationSeconds}-second draft. Feedback is advisory, not a fact-check.`;

    return {
      output: parseReviewOutput({ summary, findings }),
      usage: { inputTokens: null, outputTokens: null },
    };
  }
}

export const localMockBriefReviewer: BriefReviewer = new LocalMockBriefReviewer();
