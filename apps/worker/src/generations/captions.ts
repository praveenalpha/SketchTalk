import type { PlanScene } from '@sketchtalk/contracts/scenePolicy';

export type CaptionCue = { startSeconds: number; endSeconds: number; text: string };

function timestamp(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(remainder).padStart(3, '0')}`;
}

function splitCaption(text: string, maxCharacters = 42): string[] {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (Array.from(next).length > maxCharacters && current) {
      chunks.push(current);
      current = word;
    } else current = next;
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Produce readable scene-level WebVTT cues; times use measured scene audio duration. */
export function createCaptionCues(scenes: PlanScene[], audioDurationsSeconds: number[], sceneDurationsSeconds = audioDurationsSeconds): CaptionCue[] {
  if (scenes.length < 1 || scenes.length !== audioDurationsSeconds.length || scenes.length !== sceneDurationsSeconds.length) throw new Error('Caption scene/audio counts do not match.');
  const cues: CaptionCue[] = [];
  let offset = 0;
  for (let index = 0; index < scenes.length; index += 1) {
    const captionText = scenes[index]?.captionText.trim();
    const duration = audioDurationsSeconds[index];
    const sceneDuration = sceneDurationsSeconds[index];
    if (!captionText || Array.from(captionText).length > 300 || !Number.isFinite(duration) || duration <= 0 || duration > 120
      || !Number.isFinite(sceneDuration) || sceneDuration < duration || sceneDuration > 120) {
      throw new Error('Caption text or measured scene duration is invalid.');
    }
    const chunks = splitCaption(captionText);
    const totalWeight = chunks.reduce((total, chunk) => total + Math.max(1, Array.from(chunk).length), 0);
    let localOffset = 0;
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const chunk = chunks[chunkIndex]!;
      const weight = Math.max(1, Array.from(chunk).length);
      const chunkDuration = chunkIndex === chunks.length - 1
        ? duration - localOffset
        : duration * (weight / totalWeight);
      const cue = { startSeconds: offset + localOffset, endSeconds: offset + localOffset + chunkDuration, text: chunk };
      if (Array.from(cue.text).length < 1 || Array.from(cue.text).length > 42 || cue.endSeconds <= cue.startSeconds
        || cue.endSeconds - cue.startSeconds < 0.15) throw new Error('Caption timing is not readable.');
      const previous = cues.at(-1);
      if (previous && cue.startSeconds < previous.endSeconds) throw new Error('Caption cues overlap.');
      cues.push(cue);
      localOffset += chunkDuration;
    }
    offset += sceneDuration;
  }
  return cues;
}

export function toWebVtt(cues: CaptionCue[]): string {
  if (cues.length < 1 || cues.length > 200) throw new Error('Caption cue count is invalid.');
  let previousEnd = 0;
  const blocks = cues.map((cue, index) => {
    if (!Number.isFinite(cue.startSeconds) || !Number.isFinite(cue.endSeconds) || cue.startSeconds < previousEnd
      || cue.endSeconds <= cue.startSeconds || Array.from(cue.text).length > 42 || /[\r\n\u0000]/u.test(cue.text)) {
      throw new Error('Caption cue failed validation.');
    }
    previousEnd = cue.endSeconds;
    const safeText = cue.text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
    return `${index + 1}\n${timestamp(cue.startSeconds)} --> ${timestamp(cue.endSeconds)}\n${safeText}`;
  });
  return `WEBVTT\n\n${blocks.join('\n\n')}\n`;
}
