import { deepEqual, equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { artworkBeats, artworkRoles } from '@sketchtalk/contracts/artworkPolicy';
import { parsePlanDraft } from '@sketchtalk/contracts/planPolicy';
import { generateArtworkPlan, UnsupportedArtworkBrief } from '../src/artwork/provider.ts';

const narration = [
  { narrationText: 'A young capybara spots a small copper cup.', captionText: 'A cup in the clearing.' },
  { narrationText: 'It reaches a paw toward the handle.', captionText: 'Reach for the handle.' },
  { narrationText: 'It lifts the copper cup into the sunlight.', captionText: 'The cup lifts.' },
  { narrationText: 'It smiles at the little flash of light.', captionText: 'A shiny surprise.' },
];

const setId = 'art_123456789abcdefg';
const textReply = (object) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(object) }] } }] });

async function matteArt(size, boxes) {
  const pixels = Buffer.alloc(size * size * 3);
  for (let index = 0; index < pixels.length; index += 3) pixels[index + 1] = 255;
  for (const [left, top, width, height] of boxes) {
    for (let y = top; y < top + height; y += 1) {
      for (let x = left; x < left + width; x += 1) {
        const offset = (y * size + x) * 3;
        pixels[offset] = 170;
        pixels[offset + 1] = 85;
        pixels[offset + 2] = 42;
      }
    }
  }
  return sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
}

test('live artwork adapter turns one generated pose sheet and prop into private-ready assets', async (t) => {
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture-key';
  t.after(() => { if (previous === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previous; });
  const [background, prop, sheet] = await Promise.all([
    sharp({ create: { width: 160, height: 90, channels: 3, background: '#a3b4cf' } }).png().toBuffer(),
    matteArt(128, [[36, 25, 54, 80]]),
    matteArt(256, [[22, 22, 84, 83], [153, 22, 82, 85], [22, 149, 85, 79], [151, 148, 85, 82]]),
  ]);
  const point = { x: 700, y: 300 };
  const anchor = { origin: { x: 500, y: 960 }, grip: point };
  let images = 0;
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    const request = JSON.parse(init.body);
    if (url.endsWith('/interactions')) {
      equal(request.store, false);
      equal(request.response_format.mime_type, 'image/png');
      images += 1;
      const prompt = request.input[0].text;
      const png = prompt.includes('sprite atlas') ? sheet : prompt.includes('Isolated single') ? prop : background;
      return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'image', data: png.toString('base64') }] }] });
    }
    if (url.includes('gemini-3.1-flash-lite:')) {
      equal(request.contents[0].parts.length, 5);
      return textReply({ prop: point, notice: anchor.origin, reach: anchor, hold: anchor, react: anchor });
    }
    return textReply({ suitable: true, character: 'A young capybara', prop: 'A copper cup', background: 'A woodland clearing', narration });
  });
  const generated = await generateArtworkPlan('gemini', 'A capybara lifts a copper cup.', setId);
  equal(fetch.mock.callCount(), 5);
  equal(images, 3);
  deepEqual(Object.keys(generated.manifest), artworkRoles);
  deepEqual(parsePlanDraft(generated.output, 30).scenes.map(({ visual }) => visual.beat), artworkBeats);
  equal((await sharp(generated.files.reach).metadata()).hasAlpha, true);
});

test('an incompatible brief stops before any image requests', async (t) => {
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture-key';
  t.after(() => { if (previous === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previous; });
  const fetch = t.mock.method(globalThis, 'fetch', async () => textReply({ suitable: false }));
  await rejects(generateArtworkPlan('gemini', 'Three dragons fly to different planets.', setId), UnsupportedArtworkBrief);
  equal(fetch.mock.callCount(), 1);
});
