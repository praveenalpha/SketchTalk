export const voiceEvaluationSamples = Object.freeze({
  story: 'At dusk, Lumi the firefly worried that her light was too small to guide anyone home. Milo stayed beside her through the storm. When the clouds cleared, Lumi discovered that her own light had been shining all along.',
  technical: 'Binary search works on a sorted array. Compare the target with the middle value. If the target is larger, discard the left half; otherwise, keep the left half. Repeat until the value is found, or the search range is empty. The algorithm takes O of log n time.',
  numbers: 'In 2026, a list with 1,024 items can be narrowed in about 10 steps. For example: check 512, then 768, then 640. Does the target belong before or after the middle?',
});

export type VoiceEvaluationSampleId = keyof typeof voiceEvaluationSamples;
