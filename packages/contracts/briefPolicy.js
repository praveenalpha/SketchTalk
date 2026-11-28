export const briefLimits = Object.freeze({
  titleMinCodePoints: 1,
  titleCodePoints: 120,
  descriptionMinCodePoints: 1,
  descriptionCodePoints: 10_000,
  suggestedTitleCodePoints: 80,
  suggestedTitleWords: 10,
});

export const projectDurationSeconds = Object.freeze([30, 60, 90]);
export const projectDurationOptions = Object.freeze([
  Object.freeze({ seconds: 30, label: '30 seconds' }),
  Object.freeze({ seconds: 60, label: '60 seconds' }),
  Object.freeze({ seconds: 90, label: '90 seconds' }),
]);

export const projectLanguages = Object.freeze(['en']);
export const projectLanguageOptions = Object.freeze([
  Object.freeze({ id: 'en', label: 'English' }),
]);

export const projectVoiceIds = Object.freeze(['en-IN-Neural2-A', 'en-US-Neural2-A']);
export const projectVoiceOptions = Object.freeze([
  Object.freeze({ id: 'en-IN-Neural2-A', label: 'Indian English' }),
  Object.freeze({ id: 'en-US-Neural2-A', label: 'US English' }),
]);

export const projectVisualStyleIds = Object.freeze(['diagram-v1']);
export const projectVisualStyleOptions = Object.freeze([
  Object.freeze({ id: 'diagram-v1', label: 'Animated diagrams' }),
]);

export const defaultProjectSettings = Object.freeze({
  targetDurationSeconds: 60,
  language: 'en',
  voiceId: 'en-IN-Neural2-A',
  visualStyleId: 'diagram-v1',
});

export function countTrimmedCodePoints(value) {
  return Array.from(value.trim()).length;
}
