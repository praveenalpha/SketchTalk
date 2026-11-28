export declare const briefLimits: Readonly<{
  titleMinCodePoints: 1;
  titleCodePoints: 120;
  descriptionMinCodePoints: 1;
  descriptionCodePoints: 10_000;
  suggestedTitleCodePoints: 80;
  suggestedTitleWords: 10;
}>;

export declare const projectDurationSeconds: readonly [30, 60, 90];
export type ProjectDurationSeconds = (typeof projectDurationSeconds)[number];
export declare const projectDurationOptions: readonly [
  { readonly seconds: 30; readonly label: '30 seconds' },
  { readonly seconds: 60; readonly label: '60 seconds' },
  { readonly seconds: 90; readonly label: '90 seconds' },
];

export declare const projectLanguages: readonly ['en'];
export type ProjectLanguage = (typeof projectLanguages)[number];
export declare const projectLanguageOptions: readonly [{ readonly id: 'en'; readonly label: 'English' }];

export declare const projectVoiceIds: readonly ['en-IN-Neural2-A', 'en-US-Neural2-A'];
export type ProjectVoiceId = (typeof projectVoiceIds)[number];
export declare const projectVoiceOptions: readonly [
  { readonly id: 'en-IN-Neural2-A'; readonly label: 'Indian English' },
  { readonly id: 'en-US-Neural2-A'; readonly label: 'US English' },
];

export declare const projectVisualStyleIds: readonly ['diagram-v1'];
export type ProjectVisualStyleId = (typeof projectVisualStyleIds)[number];
export declare const projectVisualStyleOptions: readonly [{ readonly id: 'diagram-v1'; readonly label: 'Animated diagrams' }];

export declare const defaultProjectSettings: Readonly<{
  targetDurationSeconds: 60;
  language: ProjectLanguage;
  voiceId: ProjectVoiceId;
  visualStyleId: ProjectVisualStyleId;
}>;

export declare function countTrimmedCodePoints(value: string): number;
