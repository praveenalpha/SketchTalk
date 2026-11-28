export const reviewCategories = Object.freeze([
  'clarity',
  'completeness',
  'possible_accuracy_issue',
]);

export const reviewSeverities = Object.freeze([
  'note',
  'suggestion',
  'concern',
]);

export const reviewDispositions = Object.freeze([
  'pending',
  'accepted',
  'dismissed',
]);

export const reviewStatuses = Object.freeze([
  'queued',
  'running',
  'completed',
  'failed',
]);

export const reviewLimits = Object.freeze({
  summaryCodePoints: 500,
  findingCount: 12,
  findingMessageCodePoints: 500,
  suggestedQuestionCodePoints: 300,
  suggestedRewriteCodePoints: 1000,
});

export class ReviewSchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReviewSchemaError';
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textField(value, field, maxCodePoints, optional = false) {
  if (value === undefined && optional) return undefined;
  if (typeof value !== 'string') throw new ReviewSchemaError(`${field} must be text.`);
  const normalized = value.trim();
  const count = Array.from(normalized).length;
  if (count === 0 && optional) return undefined;
  if (count === 0 || count > maxCodePoints) {
    throw new ReviewSchemaError(`${field} must contain 1–${maxCodePoints} characters.`);
  }
  return normalized;
}

function hasOnlyKeys(value, allowed) {
  return Object.keys(value).every((key) => allowed.has(key));
}

/** Validate and normalize untrusted structured output from a reviewer. */
export function parseReviewOutput(input) {
  if (!isRecord(input) || !hasOnlyKeys(input, new Set(['summary', 'findings']))) {
    throw new ReviewSchemaError('Review output must contain only summary and findings.');
  }
  const summary = textField(input.summary, 'summary', reviewLimits.summaryCodePoints);
  if (!Array.isArray(input.findings) || input.findings.length > reviewLimits.findingCount) {
    throw new ReviewSchemaError(`findings must be an array of at most ${reviewLimits.findingCount} items.`);
  }
  const findings = input.findings.map((finding) => {
    if (!isRecord(finding) || !hasOnlyKeys(finding, new Set([
      'category', 'severity', 'message', 'suggestedQuestion', 'suggestedRewrite',
    ]))) {
      throw new ReviewSchemaError('Each finding contains an unsupported field.');
    }
    if (!reviewCategories.includes(finding.category)) throw new ReviewSchemaError('Finding category is unsupported.');
    if (!reviewSeverities.includes(finding.severity)) throw new ReviewSchemaError('Finding severity is unsupported.');
    const normalized = {
      category: finding.category,
      severity: finding.severity,
      message: textField(finding.message, 'message', reviewLimits.findingMessageCodePoints),
    };
    const suggestedQuestion = textField(finding.suggestedQuestion, 'suggestedQuestion', reviewLimits.suggestedQuestionCodePoints, true);
    const suggestedRewrite = textField(finding.suggestedRewrite, 'suggestedRewrite', reviewLimits.suggestedRewriteCodePoints, true);
    if (suggestedQuestion !== undefined) normalized.suggestedQuestion = suggestedQuestion;
    if (suggestedRewrite !== undefined) normalized.suggestedRewrite = suggestedRewrite;
    return normalized;
  });
  return { summary, findings };
}

/** Validate one API/database finding, including its user-controlled disposition. */
export function parseReviewFinding(input) {
  if (!isRecord(input) || !hasOnlyKeys(input, new Set([
    'id', 'category', 'severity', 'message', 'suggestedQuestion', 'suggestedRewrite', 'disposition',
  ]))) {
    throw new ReviewSchemaError('Finding contains an unsupported field.');
  }
  const id = textField(input.id, 'id', 100);
  if (!reviewCategories.includes(input.category)) throw new ReviewSchemaError('Finding category is unsupported.');
  if (!reviewSeverities.includes(input.severity)) throw new ReviewSchemaError('Finding severity is unsupported.');
  if (!reviewDispositions.includes(input.disposition)) throw new ReviewSchemaError('Finding disposition is unsupported.');
  const modelFinding = parseReviewOutput({
    summary: 'ok',
    findings: [{
      category: input.category,
      severity: input.severity,
      message: input.message,
      ...(input.suggestedQuestion === undefined ? {} : { suggestedQuestion: input.suggestedQuestion }),
      ...(input.suggestedRewrite === undefined ? {} : { suggestedRewrite: input.suggestedRewrite }),
    }],
  }).findings[0];
  return { id, ...modelFinding, disposition: input.disposition };
}
