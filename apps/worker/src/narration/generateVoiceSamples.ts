import { access, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ElevenLabsTtsProvider } from './ElevenLabsTtsProvider.js';
import { GoogleCloudTtsProvider } from './GoogleCloudTtsProvider.js';
import { TtsProviderError, type TtsProvider } from './TtsProvider.js';
import { voiceEvaluationSamples, type VoiceEvaluationSampleId } from './voiceSamples.js';

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const providerName = option('provider');
const voiceId = option('voice-id');
const modelId = option('model-id') ?? (providerName === 'google' ? 'Neural2' : undefined);
const sampleList = option('samples');
if (process.argv.includes('--help')) {
  process.stdout.write('Usage: npm run voice-evaluation -- --provider elevenlabs|google --voice-id ID [--model-id ID] --samples story,technical,numbers --confirm-paid-requests\n');
  process.exit(0);
}
if (!process.argv.includes('--confirm-paid-requests')) fail('This command makes billable voice-generation requests. Add --confirm-paid-requests only after reviewing the selected provider, voice, and expected charge.');
if (providerName !== 'elevenlabs' && providerName !== 'google') fail('--provider must be elevenlabs or google.');
if (!voiceId?.trim()) fail('--voice-id is required.');
if (!modelId?.trim()) fail('--model-id is required for ElevenLabs.');
if (!sampleList) fail('--samples is required (story, technical, numbers).');

const sampleIds = sampleList.split(',').map((sample) => sample.trim()).filter(Boolean);
if (sampleIds.length === 0 || new Set(sampleIds).size !== sampleIds.length || sampleIds.some((sample): sample is string => !(sample in voiceEvaluationSamples))) {
  fail('Samples must be selected from story, technical, numbers.');
}

let provider: TtsProvider;
if (providerName === 'elevenlabs') {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) fail('Set ELEVENLABS_API_KEY in the local worker environment.');
  provider = new ElevenLabsTtsProvider(apiKey);
} else {
  const accessToken = process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN;
  if (!accessToken) fail('Set GOOGLE_CLOUD_TTS_ACCESS_TOKEN to a short-lived OAuth token with Cloud Text-to-Speech access.');
  provider = new GoogleCloudTtsProvider(accessToken);
}

const outputDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../voice-evaluation-output');
await mkdir(outputDirectory, { recursive: true });
const filenames = sampleIds.map((sampleId) => `${provider.providerId}-${voiceId}-${sampleId}`.replace(/[^A-Za-z0-9_-]/gu, '_'));
for (const filename of filenames) {
  for (const suffix of ['.mp3', '.json', '.requesting.json', '.uncertain.json']) {
    try {
      await access(resolve(outputDirectory, `${filename}${suffix}`));
      fail(`Output already exists for ${filename}; refusing to risk a duplicate billable request.`);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
}
for (const sampleId of sampleIds as VoiceEvaluationSampleId[]) {
  const startedAt = Date.now();
  const filename = `${provider.providerId}-${voiceId}-${sampleId}`.replace(/[^A-Za-z0-9_-]/gu, '_');
  const markerPath = resolve(outputDirectory, `${filename}.requesting.json`);
  await writeFile(markerPath, JSON.stringify({ provider: provider.providerId, voiceId, modelId, sampleId, status: 'request_started', createdAt: new Date().toISOString() }), { flag: 'wx' });
  try {
    const result = await provider.synthesize({ text: voiceEvaluationSamples[sampleId], voiceId: voiceId!, modelId: modelId! });
    await writeFile(resolve(outputDirectory, `${filename}.mp3`), result.audio, { flag: 'wx' });
    await writeFile(resolve(outputDirectory, `${filename}.json`), JSON.stringify({
      provider: provider.providerId,
      modelId,
      voiceId,
      sampleId,
      characterCount: result.characterCount,
      durationMs: Date.now() - startedAt,
      alignmentCharacterCount: result.alignment?.characters.length ?? null,
      generatedAt: new Date().toISOString(),
    }, null, 2), { flag: 'wx' });
    await unlink(markerPath);
    process.stdout.write(`Saved ${sampleId} sample: ${resolve(outputDirectory, `${filename}.mp3`)} (${result.characterCount} characters, ${Date.now() - startedAt} ms)\n`);
  } catch (error) {
    if (error instanceof TtsProviderError && error.retryDisposition !== 'uncertain') {
      await unlink(markerPath).catch(() => undefined);
    } else {
      await rename(markerPath, resolve(outputDirectory, `${filename}.uncertain.json`)).catch(() => undefined);
    }
    const safeMessage = error instanceof TtsProviderError ? `${error.code}; retryDisposition=${error.retryDisposition}; billingRisk=${error.billingRisk}` : 'unexpected error; billing outcome may be uncertain';
    process.stderr.write(`Sample ${sampleId} failed (${safeMessage}). No automatic retry was attempted.\n`);
    process.exitCode = 1;
    break;
  }
}
