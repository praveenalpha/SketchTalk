import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { sceneVisualLimits } from '@sketchtalk/contracts/scenePolicy';
import { TtsProviderError, type TtsProvider, type TtsRequest, type TtsResult } from './TtsProvider.js';

const runFile = promisify(execFile);
const voices = ['Rishi', 'Samantha'] as const;
const processOptions = { timeout: 30_000, killSignal: 'SIGKILL' } as const;

export function macOsNarrationVoice(projectVoiceId: unknown): typeof voices[number] {
  return projectVoiceId === 'en-US-Neural2-A' ? 'Samantha' : 'Rishi';
}

export class MacOsTtsProvider implements TtsProvider {
  readonly providerId = 'macos';

  async synthesize({ text, voiceId }: TtsRequest): Promise<TtsResult> {
    if (process.platform !== 'darwin') {
      throw new TtsProviderError('tts_configuration_missing', 'macOS narration requires a Mac worker.', 'never', 'none');
    }
    const narration = text.trim();
    const characterCount = Array.from(narration).length;
    const voice = voices.find((candidate) => candidate === voiceId);
    if (!voice || characterCount < 1 || characterCount > sceneVisualLimits.sceneNarrationCodePoints) {
      throw new TtsProviderError('tts_input_invalid', 'Narration text or voice settings are invalid.', 'never', 'none');
    }

    const directory = await mkdtemp(join(tmpdir(), 'sketchtalk-narration-'));
    try {
      const inputPath = join(directory, 'script.txt');
      const aiffPath = join(directory, 'narration.aiff');
      const mp3Path = join(directory, 'narration.mp3');
      // Keep narration out of process arguments and prevent embedded Apple speech commands.
      await writeFile(inputPath, narration.replace(/\[\[|\]\]/gu, ''), { mode: 0o600 });
      await runFile('/usr/bin/say', ['-v', voice, '-r', '145', '-f', inputPath, '-o', aiffPath], processOptions);
      await runFile(ffmpegInstaller.path, [
        '-hide_banner', '-loglevel', 'error', '-i', aiffPath,
        '-ac', '2', '-ar', '44100', '-codec:a', 'libmp3lame', '-b:a', '96k', mp3Path,
      ], processOptions);
      const audio = await readFile(mp3Path);
      if (audio.length === 0) throw new Error('empty_narration');
      return { audio, contentType: 'audio/mpeg', characterCount, alignment: null };
    } catch {
      throw new TtsProviderError('tts_provider_unavailable', 'macOS could not create the voiceover.', 'never', 'none');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
