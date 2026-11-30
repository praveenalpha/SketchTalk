import { execFile } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Resvg } from '@resvg/resvg-js';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import {
  getOpenToonzConfig, renderOpenToonzLayers,
} from '../../../apps/worker/dist/generations/openToonzRenderer.js';

const execute = promisify(execFile);
const width = 1280;
const height = 720;
const safeId = /^[a-z][a-z0-9-]{0,39}$/u;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function tuple(values, length) {
  return Array.isArray(values) && values.length === length && values.every(Number.isFinite);
}

function pngSize(bytes) {
  check(bytes.length >= 33 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR', 'Artwork must be PNG.');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  check(width > 0 && height > 0 && width <= 2800 && height <= 2800, 'PNG is too large for this spike.');
  return [width, height];
}

const pngUrl = (bytes) => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
const svgImage = (src, x, y, width, height) => `<image href="${src}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none"/>`;

async function prepareArtwork(manifest, root) {
  const artwork = new Map();
  const sheets = new Map();
  check(Object.keys(manifest.artwork).length <= 24, 'Too many artwork references.');
  for (const [id, definition] of Object.entries(manifest.artwork)) {
    check(safeId.test(id) && /^[a-z][a-z0-9-]{0,39}\.png$/u.test(definition.file), 'Invalid artwork reference.');
    if (!sheets.has(definition.file)) {
      const bytes = await readFile(join(root, 'assets', definition.file));
      check(bytes.length <= 10_000_000, 'Artwork file is too large.');
      const size = pngSize(bytes);
      sheets.set(definition.file, { url: pngUrl(bytes), width: size[0], height: size[1] });
    }
    const source = sheets.get(definition.file);
    if (!definition.crop) {
      artwork.set(id, source);
      continue;
    }
    check(tuple(definition.crop, 4), 'Invalid crop.');
    const [x, y, w, h] = definition.crop;
    check(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= source.width && y + h <= source.height, 'Artwork crop is outside its image.');
    const withinCrop = (point) => tuple(point, 2) && point[0] >= 0 && point[0] <= w && point[1] >= 0 && point[1] <= h;
    check(withinCrop(definition.origin) && (!definition.grip || withinCrop(definition.grip)), 'Artwork anchor is outside its pose.');
    const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${svgImage(source.url, 0, 0, source.width, source.height)}</svg>`;
    const cutout = new Resvg(drawing, { fitTo: { mode: 'width', value: Math.ceil(w * .75) } }).render().asPng();
    artwork.set(id, { url: pngUrl(cutout), width: w, height: h, origin: definition.origin, grip: definition.grip });
  }
  return artwork;
}

const mix = (start, end, amount) => start + (end - start) * amount;

function poseAt(poses, frame) {
  const nextIndex = poses.findIndex((key) => key.frame > frame);
  if (nextIndex < 0) return poses.at(-1);
  const left = poses[nextIndex - 1], right = poses[nextIndex];
  const fraction = (frame - left.frame) / (right.frame - left.frame);
  const ease = fraction * fraction * (3 - 2 * fraction);
  return {
    asset: left.asset, x: mix(left.x, right.x, ease), y: mix(left.y, right.y, ease),
    scale: mix(left.scale, right.scale, ease), angle: mix(left.angle, right.angle, ease),
  };
}

function worldPoint(pose, artwork, point) {
  const dx = (point[0] - artwork.origin[0]) * pose.scale;
  const dy = (point[1] - artwork.origin[1]) * pose.scale;
  const theta = pose.angle * Math.PI / 180;
  return {
    x: pose.x + dx * Math.cos(theta) - dy * Math.sin(theta),
    y: pose.y + dx * Math.sin(theta) + dy * Math.cos(theta),
  };
}

function sprite(artwork, { x, y, angle, scale }) {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${svgImage(artwork.url, -artwork.origin[0], -artwork.origin[1], artwork.width, artwork.height)}</g>`;
}

function prepareShot(shot, artwork, fps) {
  check(safeId.test(shot.id) && Number.isInteger(shot.frames) && shot.frames >= 2 && shot.frames <= fps * 15, 'Invalid shot.');
  const background = artwork.get(shot.background);
  const prop = artwork.get(shot.prop.asset);
  check(background && prop?.origin && ['x', 'y', 'scale', 'lightOffsetY'].every((field) => Number.isFinite(shot.prop[field]))
    && shot.prop.scale > 0 && shot.prop.scale <= 2, 'Shot artwork or prop placement is missing.');
  check(shot.poses.length >= 2 && shot.poses.length <= 30 && shot.poses[0].frame === 0
    && shot.poses.at(-1).frame === shot.frames - 1, 'Pose track must cover the shot.');
  for (const [index, pose] of shot.poses.entries()) {
    check(Number.isInteger(pose.frame) && (index === 0 || pose.frame > shot.poses[index - 1].frame)
      && artwork.get(pose.asset)?.origin && ['x', 'y', 'scale', 'angle'].every((field) => Number.isFinite(pose[field]))
      && pose.scale > 0 && pose.scale <= 2, 'Invalid pose track.');
  }
  const { attachFrame } = shot.prop;
  if (attachFrame !== undefined) {
    check(Number.isInteger(attachFrame) && attachFrame >= 0 && attachFrame < shot.frames, 'Invalid prop attachment frame.');
    const first = poseAt(shot.poses, attachFrame);
    const drawing = artwork.get(first.asset);
    check(drawing.grip && shot.poses.filter(({ frame }) => frame >= attachFrame).every(({ asset }) => artwork.get(asset)?.grip), 'Attached prop requires a grip anchor in every active pose.');
    const grip = worldPoint(first, drawing, drawing.grip);
    check(Math.hypot(grip.x - shot.prop.x, grip.y - shot.prop.y) <= 16, 'The contact pose is too far from the prop to lift it.');
  }
  const { x, y, zoom } = shot.camera;
  check([x, y, zoom].every(Number.isFinite) && x >= 0 && x <= width && y >= 0 && y <= height && zoom >= 1 && zoom <= 1.6, 'Invalid camera.');
  const camera = (art) => `<g transform="translate(${x} ${y}) scale(${zoom}) translate(${-x} ${-y})">${art}</g>`;
  const stage = camera(svgImage(background.url, 0, 0, width, height));

  return (frame) => {
    const pose = poseAt(shot.poses, frame);
    const drawing = artwork.get(pose.asset);
    const attached = attachFrame !== undefined && frame >= attachFrame;
    const grip = attached ? worldPoint(pose, drawing, drawing.grip) : shot.prop;
    const elapsed = attached ? (frame - attachFrame) / fps : 0;
    const sway = Math.sin(elapsed * 8) * 12 * Math.exp(-elapsed * .69);
    const propPose = { ...grip, scale: shot.prop.scale, angle: sway };
    const glow = .77 + .09 * Math.sin(frame / fps * 6);
    const ambience = `<defs><radialGradient id="glow"><stop stop-color="#ffd377" stop-opacity=".62"/><stop offset="1" stop-color="#fcae65" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="${pose.x - 22}" cy="${pose.y - 2}" rx="113" ry="19" fill="#283138" opacity=".48"/>
      <circle cx="${grip.x}" cy="${grip.y + shot.prop.lightOffsetY}" r="104" fill="url(#glow)" opacity="${glow}"/>`;
    return [
      { name: 'Setting', artwork: stage },
      { name: 'Light and shadow', artwork: camera(ambience) },
      { name: 'Prop', artwork: camera(sprite(prop, propPose)) },
      { name: 'Character', artwork: camera(sprite(drawing, pose)) },
    ];
  };
}

const [inputPath, outputPath] = process.argv.slice(2);
check(inputPath && outputPath, 'Usage: node render.mjs <storyboard.json> <new-output-directory>');
const input = resolve(inputPath);
const config = getOpenToonzConfig();
check(config, 'Configure OPENTOONZ_TCOMPOSER and OPENTOONZ_STUFF_DIR before rendering.');
const manifest = JSON.parse(await readFile(input, 'utf8'));
check(Number.isInteger(manifest.fps) && manifest.fps >= 12 && manifest.fps <= 24 && Array.isArray(manifest.shots)
  && manifest.shots.length > 0 && manifest.shots.length <= 8 && new Set(manifest.shots.map(({ id }) => id)).size === manifest.shots.length, 'Invalid storyboard.');
const art = await prepareArtwork(manifest, dirname(input));
const shots = manifest.shots.map((shot) => prepareShot(shot, art, manifest.fps));
const output = resolve(outputPath);
await mkdir(output);
const inputs = [];
for (const [index, shot] of manifest.shots.entries()) {
  const pattern = await renderOpenToonzLayers(output, shot.id, shot.frames, manifest.fps, config, shots[index]);
  inputs.push('-framerate', String(manifest.fps), '-start_number', '1', '-i', pattern);
  console.log(`${shot.id}: OpenToonz composited ${shot.frames} frames.`);
}
const video = join(output, 'preview.mp4');
await execute(ffmpeg.path, [
  '-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', `${shots.map((_, index) => `[${index}:v]`).join('')}concat=n=${shots.length}:v=1:a=0[v]`,
  '-map', '[v]', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart',
  '-metadata', `comment=Story shots composited in OpenToonz: ${shots.length}`, video,
], { timeout: 120_000 });
console.log(`Rendered ${basename(video)} to ${output}.`);
