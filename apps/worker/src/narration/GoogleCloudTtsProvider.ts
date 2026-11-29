import { TtsProviderError, type TtsProvider, type TtsRequest, type TtsResult } from './TtsProvider.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Google Cloud TTS adapter; production workers may supply a refreshable service-identity token source. */
export class GoogleCloudTtsProvider implements TtsProvider {
  readonly providerId = 'google-cloud-tts';

  constructor(
    private readonly accessToken: string | (() => Promise<string>),
    private readonly options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
  ) {
    if (typeof accessToken === 'string' && !accessToken.trim()) throw new TtsProviderError('tts_configuration_missing', 'Google Cloud TTS credentials are not configured.', 'never', 'none');
  }

  async synthesize(request: TtsRequest): Promise<TtsResult> {
    const text = request.text.trim();
    const locale = /^([a-z]{2}-[A-Z]{2})-/u.exec(request.voiceId)?.[1];
    if (!text || Array.from(text).length > 10_000 || !locale) {
      throw new TtsProviderError('tts_input_invalid', 'Narration text or voice settings are invalid.', 'never', 'none');
    }

    let token: string;
    try {
      token = typeof this.accessToken === 'string' ? this.accessToken.trim() : (await this.accessToken()).trim();
      if (!token) throw new Error('Empty access token.');
    } catch (error) {
      if (error instanceof TtsProviderError) throw error;
      throw new TtsProviderError('tts_configuration_missing', 'Google Cloud TTS credentials are not available.', 'never', 'none');
    }

    let response: Response;
    try {
      response = await (this.options.fetchImpl ?? fetch)('https://texttospeech.googleapis.com/v1/text:synthesize', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: locale, name: request.voiceId },
          audioConfig: { audioEncoding: 'MP3', speakingRate: 1, pitch: 0 },
        }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 45_000),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      throw new TtsProviderError(
        timedOut ? 'tts_provider_timeout' : 'tts_provider_unavailable',
        timedOut ? 'Voice generation timed out.' : 'Voice generation service could not be reached.',
        'uncertain',
        'possible',
      );
    }

    if (!response.ok) {
      const safeRetry = response.status === 429;
      const uncertain = response.status === 408 || response.status >= 500;
      throw new TtsProviderError(
        safeRetry || uncertain ? 'tts_provider_unavailable' : 'tts_provider_rejected',
        safeRetry || uncertain ? 'Voice generation service is temporarily unavailable.' : 'Voice generation request was rejected.',
        safeRetry ? 'safe' : uncertain ? 'uncertain' : 'never',
        uncertain ? 'possible' : 'none',
      );
    }

    let audioContent: unknown;
    try {
      const payload: unknown = await response.json();
      if (!isRecord(payload)) throw new Error('Invalid provider payload.');
      audioContent = payload.audioContent;
    } catch {
      throw new TtsProviderError('tts_provider_unavailable', 'Voice generation returned an unreadable response.', 'uncertain', 'possible');
    }
    if (typeof audioContent !== 'string' || audioContent.length === 0 || audioContent.length > 36_000_000
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(audioContent)) {
      throw new TtsProviderError('tts_provider_unavailable', 'Voice generation returned invalid audio.', 'uncertain', 'possible');
    }
    const audio = Buffer.from(audioContent, 'base64');
    if (audio.length === 0 || audio.length > 27_000_000) {
      throw new TtsProviderError('tts_provider_unavailable', 'Voice generation returned invalid audio.', 'uncertain', 'possible');
    }

    return { audio, contentType: 'audio/mpeg', characterCount: Array.from(text).length, alignment: null };
  }
}
