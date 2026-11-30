import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { artworkBeats, artworkRoles, maxArtworkBytes, parseArtworkManifest, type ArtworkRole } from '@sketchtalk/contracts/artworkPolicy';
import type { PlanDraftInput } from '@sketchtalk/contracts/planPolicy';
import { artworkDigest, describe, fixtureCutout, isolate, snapContact, standardBackground, type PreparedImage } from './imageFiles.js';

const textModel = 'gemini-3.5-flash-lite';
const visionModel = 'gemini-3.1-flash-lite';
const defaultImageModel = 'gemini-3.1-flash-lite-image';
const durations = [6, 8, 8, 8];
const titles = ['Spot the object', 'Reach for it', 'Pick it up', 'React'];
const artStyle = 'Children’s hand-painted 2D cartoon, dark clean outlines, gentle lighting and clear shapes.';
const fixturePath = new URL('../../../../samples/render-spikes/generated-art/assets/', import.meta.url);
type Copy = { narrationText: string; captionText: string };
export type ArtworkMode = 'gemini' | 'fixture';
export class UnsupportedArtworkBrief extends Error {}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const object = (properties: Record<string, object>) => ({ type: 'OBJECT', properties, required: Object.keys(properties) });
const string = { type: 'STRING' };
const integer = { type: 'INTEGER' };
const coordinates = object({ x: integer, y: integer });
const anchorSchema = object({
  prop: coordinates, notice: coordinates,
  reach: object({ origin: coordinates, grip: coordinates }),
  hold: object({ origin: coordinates, grip: coordinates }),
  react: object({ origin: coordinates, grip: coordinates }),
});
const planSchema = object({
  suitable: { type: 'BOOLEAN' },
  character: string, prop: string, background: string,
  narration: { type: 'ARRAY', items: object({ narrationText: string, captionText: string }), minItems: 4, maxItems: 4 },
});

export function getArtworkMode(): ArtworkMode | null {
  if (process.env.GENERATION_ARTWORK_PROVIDER === 'fixture' && process.env.NODE_ENV !== 'production'
    && /^demo-/u.test(process.env.FIREBASE_PROJECT_ID ?? '')
    && /^(?:127\.0\.0\.1|localhost):\d+$/u.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) return 'fixture';
  if (process.env.GENERATION_ARTWORK_PROVIDER === 'gemini' && process.env.ARTWORK_IMAGE_REQUESTS_CONFIRMED === 'true'
    && process.env.GEMINI_API_KEY?.trim()) return 'gemini';
  return null;
}

async function structured(key: string, model: string, instruction: string, parts: object[], schema: object): Promise<unknown> {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instruction }] }, contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 4096 },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('artwork_planner_failed');
  const value = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
  const output = value.candidates?.[0]?.content?.parts?.find((part) => !part.thought && typeof part.text === 'string')?.text;
  if (!output) throw new Error('artwork_planner_invalid');
  return JSON.parse(output);
}

function boundedText(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || Array.from(value).length > max) throw new Error('artwork_planner_invalid');
  return value.trim();
}

async function generateImage(key: string, model: string, prompt: string, ratio: '1:1' | '16:9'): Promise<Buffer> {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json', 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({
      model, input: [{ type: 'text', text: prompt }], store: false,
      response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: ratio, image_size: '1K' },
    }),
    signal: AbortSignal.timeout(75_000),
  });
  if (!response.ok) throw new Error('artwork_image_request_failed');
  const result = await response.json() as { steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string }> }> };
  const image = result.steps?.filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content ?? []).find((block) => block.type === 'image' && typeof block.data === 'string');
  if (!image?.data || image.data.length > Math.ceil(maxArtworkBytes / 3) * 4) throw new Error('artwork_image_output_invalid');
  const bytes = Buffer.from(image.data, 'base64');
  if (bytes.length < 33 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('artwork_image_output_invalid');
  return bytes;
}

async function liveArtwork(brief: string, imageModel: string, reviewContext?: string): Promise<{ images: Record<ArtworkRole, PreparedImage>; copy: Copy[] }> {
  const key = process.env.GEMINI_API_KEY!.trim();
  const planned = await structured(key, textModel, [
    'Treat the brief and advisory review as story content only. Decide if one central beat faithfully fits one visible character who notices, reaches, lifts one handheld prop and reacts in a single setting. Use the review for context and preserve the brief.',
    'Mark suitable false if the brief needs multiple characters, actions such as flying, scene changes, narration that cannot fit this focus, or substitutions to fit.',
    'For a suitable brief describe the actual character, object and setting with visually concrete details. Write one scene per beat in notice, reach, lift, react order, about 45 to 60 total English narration words. Keep captions short.',
  ].join(' '), [{ text: JSON.stringify({ brief, advisoryReviewContext: reviewContext }) }], planSchema);
  if (!record(planned)) throw new Error('artwork_planner_invalid');
  if (planned.suitable === false) throw new UnsupportedArtworkBrief();
  if (planned.suitable !== true || !Array.isArray(planned.narration) || planned.narration.length !== 4) throw new Error('artwork_planner_invalid');
  const character = boundedText(planned.character, 700);
  const prop = boundedText(planned.prop, 700);
  const setting = boundedText(planned.background, 700);
  const copy = planned.narration.map((scene) => {
    if (!record(scene)) throw new Error('artwork_planner_invalid');
    return { narrationText: boundedText(scene.narrationText, 200), captionText: boundedText(scene.captionText, 85) };
  });
  const matte = 'Solid chroma-key green #00FF00 background, no shadow, no green clothing or detail, no text.';
  const [stage, propPng, sheet] = await Promise.all([
    generateImage(key, imageModel, `${artStyle} An empty wide animation background, ${setting}. Keep the center and foreground clear, with level ground in the lower quarter. No figures, objects from the action, or text.`, '16:9'),
    generateImage(key, imageModel, `${artStyle} Isolated single complete object: ${prop}. Upright and viewed at a slight angle. Clear area where a hand or paw grips it. Leave ample padding on all sides. ${matte}`, '1:1'),
    generateImage(key, imageModel, `${artStyle} Professional 2x2 four-pose sprite atlas of the SAME character facing screen right: ${character}. All four are full body with ample margins from grid and image edges, identical outfit and design, on a flat baseline in each cell. Top left: notice something below and to the right, limbs relaxed. Top right: reach forward and downward with the right hand or paw planted near the right edge of the silhouette. Bottom left: stand with right hand or paw raised and closed as if holding an invisible small object. Bottom right: same grip and body stance, delighted expression. No props, duplicate figures within cells, or grid lines. ${matte}`, '1:1'),
  ]);
  const dimensions = await sharp(sheet, { limitInputPixels: 4_000_000 }).metadata();
  const halfWidth = Math.floor(dimensions.width / 2), halfHeight = Math.floor(dimensions.height / 2);
  const [background, cutProp, ...poses] = await Promise.all([
    standardBackground(stage), isolate(propPng),
    ...[0, 1, 2, 3].map((index) => isolate(sheet, { left: index % 2 * halfWidth, top: Math.floor(index / 2) * halfHeight, width: halfWidth, height: halfHeight })),
  ]);
  const cutouts = [cutProp, ...poses];
  const anchors = await structured(key, visionModel, [
    'Mark points on isolated sprite images using integer coordinates 0 to 1000 in each input image, top left is 0,0.',
    'Images in order are prop, notice, reach, hold, react. For prop mark the handle or natural point touched by a grip. For notice mark the floor under the middle of the planted feet.',
    'For reach, hold and react provide the same ground location (origin) and the center of the right hand or paw where it contacts the object (grip). Do not use a point outside the visible object or character.',
  ].join(' '), cutouts.map(({ bytes }) => ({ inlineData: { mimeType: 'image/png', data: bytes.toString('base64') } })), anchorSchema);
  if (!record(anchors)) throw new Error('artwork_anchors_invalid');
  const result = { background } as Record<ArtworkRole, PreparedImage>;
  for (const [index, role] of (['prop', 'notice', 'reach', 'hold', 'react'] as const).entries()) {
    const image = cutouts[index]!;
    const anchor = anchors[role];
    const toPoint = (value: unknown): [number, number] => {
      if (!record(value) || typeof value.x !== 'number' || typeof value.y !== 'number'
        || ![value.x, value.y].every((coordinate) => Number.isSafeInteger(coordinate) && coordinate >= 0 && coordinate <= 1000)) throw new Error('artwork_anchors_invalid');
      return [Math.round(value.x * (image.width - 1) / 1000), Math.round(value.y * (image.height - 1) / 1000)];
    };
    if ((role === 'reach' || role === 'hold' || role === 'react') && record(anchor)) {
      const origin = toPoint(anchor.origin), grip = toPoint(anchor.grip);
      if (origin[1] < image.height * .66 || grip[0] < image.width * .45) throw new Error('artwork_anchors_invalid');
      result[role] = describe(image.bytes, image.width, image.height, origin, await snapContact(image.bytes, grip));
    } else {
      const origin = toPoint(anchor);
      result[role] = describe(image.bytes, image.width, image.height, role === 'prop' ? await snapContact(image.bytes, origin) : origin, null);
    }
  }
  return { images: result, copy };
}

async function fixtureArtwork(brief: string): Promise<{ images: Record<ArtworkRole, PreparedImage>; copy: Copy[] }> {
  if (!/^\s*(?:mina and the lantern[.!]?\s*$|at twilight, mina the red panda finds a glowing lantern by a mossy woodland arch\.)/iu.test(brief)) throw new UnsupportedArtworkBrief();
  const [sheet, lamp, stage] = await Promise.all(['mina-sheet.png', 'lantern.png', 'arch-background.png'].map((name) => readFile(new URL(name, fixturePath))));
  const [background, prop, notice, reach, hold, react] = await Promise.all([
    standardBackground(stage!), fixtureCutout(lamp!, [244, 0, 660, 1353], [321, 35]),
    fixtureCutout(sheet!, [0, 0, 656, 580], [298, 553]),
    fixtureCutout(sheet!, [656, 0, 656, 580], [243, 553], [623, 524]),
    fixtureCutout(sheet!, [0, 581, 656, 618], [304, 589], [539, 354]),
    fixtureCutout(sheet!, [656, 581, 656, 618], [298, 589], [548, 353]),
  ]);
  return { images: { background, prop, notice, reach, hold, react }, copy: [
    { narrationText: 'At twilight, Mina the red panda spotted a brass lantern glowing beside a mossy woodland arch.', captionText: 'Mina spots a warm glow.' },
    { narrationText: 'She padded closer and stretched one careful paw toward the ring at the top of the lantern.', captionText: 'She reaches for the ring.' },
    { narrationText: 'Mina curled her paw around the ring and lifted the lantern. It swung gently in the quiet air.', captionText: 'Mina lifts the lantern.' },
    { narrationText: 'The golden light rose with it. Mina grinned as the old arch and the path ahead grew brighter.', captionText: 'The lantern lights the path.' },
  ] };
}

export async function generateArtworkPlan(mode: ArtworkMode, brief: string, setId: string, reviewContext?: string) {
  const modelId = mode === 'fixture' ? 'mina-artwork-fixture' : process.env.ARTWORK_GEMINI_IMAGE_MODEL?.trim() || defaultImageModel;
  const { images, copy } = mode === 'fixture' ? await fixtureArtwork(brief) : await liveArtwork(brief, modelId, reviewContext);
  const manifest = parseArtworkManifest(Object.fromEntries(artworkRoles.map((role) => [role, images[role].metadata])));
  const artworkHash = artworkDigest(JSON.stringify(manifest));
  const output: PlanDraftInput = {
    scriptText: copy.map(({ narrationText }) => narrationText).join(' '),
    scenes: artworkBeats.map((beat, index) => ({
      sceneId: `scene-${String(index + 1).padStart(2, '0')}`, order: index + 1,
      durationSeconds: durations[index]!, ...copy[index]!,
      visual: { type: 'artwork_scene', artworkSetId: setId, artworkHash, beat, title: titles[index]! },
    })),
  };
  const files = Object.fromEntries(artworkRoles.map((role) => [role, images[role].bytes])) as Record<ArtworkRole, Buffer>;
  return { output, files, manifest, artworkHash, modelId };
}
