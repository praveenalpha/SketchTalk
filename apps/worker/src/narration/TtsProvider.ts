export type TtsAlignment = {
  characters: string[];
  characterStartTimesSeconds: number[];
  characterEndTimesSeconds: number[];
};

export type TtsRequest = {
  text: string;
  voiceId: string;
  modelId: string;
};

export type TtsResult = {
  audio: Uint8Array;
  contentType: 'audio/mpeg';
  characterCount: number;
  alignment: TtsAlignment | null;
};

export interface TtsProvider {
  readonly providerId: string;
  synthesize(request: TtsRequest): Promise<TtsResult>;
}

export type TtsProviderErrorCode =
  | 'tts_configuration_missing'
  | 'tts_input_invalid'
  | 'tts_provider_rejected'
  | 'tts_provider_unavailable'
  | 'tts_provider_timeout';

export type TtsRetryDisposition = 'never' | 'safe' | 'uncertain';
export type TtsBillingRisk = 'none' | 'possible' | 'confirmed';

export class TtsProviderError extends Error {
  constructor(
    readonly code: TtsProviderErrorCode,
    message: string,
    readonly retryDisposition: TtsRetryDisposition,
    readonly billingRisk: TtsBillingRisk,
  ) {
    super(message);
    this.name = 'TtsProviderError';
  }
}
