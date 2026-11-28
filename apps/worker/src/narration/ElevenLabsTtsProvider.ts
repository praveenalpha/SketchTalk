import { TtsProviderError, type TtsAlignment, type TtsProvider, type TtsRequest, type TtsResult } from './TtsProvider.js';

type ElevenLabsTimestampResponse = {
  audio_base64?: unknown;
  alignment?: unknown;
  normalized_alignment?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseAlignment(value: unknown): TtsAlignment | null {
  if (!isRecord(value)) return null;
  const characters = value.characters;
  const starts = value.character_start_times_seconds;
  const ends = value.character_end_times_seconds;
  if (!Array.isArray(characters) || !characters.every((item) => typeof item === 'string')
    || !Array.isArray(starts) || !starts.every((item) => typeof item === 'number' && Number.isFinite(item) && item >= 0)
    || !Array.isArray(ends) || !ends.every((item) => typeof item === 'number' && Number.isFinite(item) && item >= 0)
    || characters.length !== starts.length || characters.length !== ends.length) return null;
  return { characters, characterStartTimesSeconds: starts, characterEndTimesSeconds: ends };
}

/** Server-only ElevenLabs adapter. Construct it at job execution time; never expose its API key to web code. */
export class ElevenLabsTtsProvider implements TtsProvider {
  readonly providerId = 'elevenlabs';

  constructor(
    private readonly apiKey: string,
    private readonly options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
  ) {
    if (!apiKey.trim()) throw new TtsProviderError('tts_configuration_missing', 'Text-to-speech credentials are not configured.', false);
  }

  async synthesize(request: TtsRequest): Promise<TtsResult> {
    const text = request.text.trim();
    if (!text || Array.from(text).length > 10_000 || !request.voiceId.trim() || !request.modelId.trim()) {
      throw new TtsProviderError('tts_input_invalid', 'Narration text or voice settings are invalid.', false);
    }

    const fetchImpl = this.options.fetchImpl ?? fetch;
    let response: Response;
    try {
      response = await fetchImpl(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(request.voiceId)}/with-timestamps?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: { 'xi-api-key': this.apiKey.trim(), 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ text, model_id: request.modelId, apply_text_normalization: 'auto' }),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 45_000),
        },
      );
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new TtsProviderError(
        timedOut ? 'tts_provider_timeout' : 'tts_provider_unavailable',
        timedOut ? 'Voice generation timed out.' : 'Voice generation service could not be reached.',
        true,
      );
    }

    if (!response.ok) {
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      throw new TtsProviderError(
        retryable ? 'tts_provider_unavailable' : 'tts_provider_rejected',
        retryable ? 'Voice generation service is temporarily unavailable.' : 'Voice generation request was rejected.',
        retryable,
      );
    }

    let payload: ElevenLabsTimestampResponse;
    try {
      const parsed: unknown = await response.json();
      if (!isRecord(parsed)) throw new Error('Invalid provider payload.');
      payload = parsed as ElevenLabsTimestampResponse;
    } catch {
      throw new TtsProviderError('tts_provider_unavailable', 'Voice generation returned an unreadable response.', true);
    }

    if (typeof payload.audio_base64 !== 'string' || payload.audio_base64.length === 0
      || payload.audio_base64.length > 36_000_000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(payload.audio_base64)) {
      throw new TtsProviderError('tts_provider_unavailable', 'Voice generation returned invalid audio.', true);
    }
    const audio = Buffer.from(payload.audio_base64, 'base64');
    if (audio.length === 0 || audio.length > 27_000_000) {
      throw new TtsProviderError('tts_provider_unavailable', 'Voice generation returned invalid audio.', true);
    }

    return {
      audio,
      contentType: 'audio/mpeg',
      characterCount: Array.from(text).length,
      alignment: parseAlignment(payload.alignment) ?? parseAlignment(payload.normalized_alignment),
    };
  }
}
