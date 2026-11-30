import { createHash } from 'node:crypto';
import { artworkObjectKey, artworkRoles, parseArtworkManifest, type ArtworkImageInfo, type ArtworkRole } from '@sketchtalk/contracts/artworkPolicy';
import type { ArtworkSceneVisual } from '@sketchtalk/contracts/scenePolicy';
import { getPrivateArtifactStorage } from './artifactStorage.js';
import { ease, mix, stageDepth } from './storyStage.js';

type Point = { x: number; y: number };
type Image = ArtworkImageInfo & { url: string };
type Pose = Point & { scale: number; angle: number };
export type ArtworkImages = Record<ArtworkRole, Image>;

const digest = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');

export async function loadArtwork(visual: ArtworkSceneVisual, rawManifest: unknown, uid: string, projectId: string): Promise<ArtworkImages> {
  const manifest = parseArtworkManifest(rawManifest);
  if (digest(JSON.stringify(manifest)) !== visual.artworkHash) throw new Error('artwork_manifest_changed');
  const images = await Promise.all(artworkRoles.map(async (role) => {
    const metadata = manifest[role];
    const bytes = await getPrivateArtifactStorage().get(artworkObjectKey(uid, projectId, visual.artworkSetId, role));
    if (!bytes || bytes.byteLength !== metadata.byteSize || digest(bytes) !== metadata.checksum) throw new Error('artwork_image_changed');
    return [role, { ...metadata, url: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` }] as const;
  }));
  return Object.fromEntries(images) as ArtworkImages;
}

function gripOffset(actor: Image, pose: Pose): Point {
  if (!actor.grip) throw new Error('artwork_grip_missing');
  const [anchorX, anchorY] = actor.grip;
  const x = (anchorX - actor.origin[0]) * pose.scale, y = (anchorY - actor.origin[1]) * pose.scale;
  const rotation = pose.angle * Math.PI / 180;
  return { x: x * Math.cos(rotation) - y * Math.sin(rotation), y: x * Math.sin(rotation) + y * Math.cos(rotation) };
}

const image = (asset: Image, x: number, y: number, width: number, height: number) =>
  `<image href="${asset.url}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none"/>`;
const sprite = (asset: Image, pose: Pose) =>
  `<g transform="translate(${pose.x} ${pose.y}) rotate(${pose.angle}) scale(${pose.scale})">${image(asset, -asset.origin[0], -asset.origin[1], asset.width, asset.height)}</g>`;
const actorPose = (actor: Image, x: number, y: number, angle: number): Pose =>
  ({ x, y, angle, scale: Math.min(290 / actor.height, 430 / actor.width) });

function worldGrip(actor: Image, pose: Pose): Point {
  const delta = gripOffset(actor, pose);
  return { x: pose.x + delta.x, y: pose.y + delta.y };
}

function pin(actor: Image, pose: Pose, target: Point): Pose {
  const delta = gripOffset(actor, pose);
  return { ...pose, x: target.x - delta.x, y: target.y - delta.y };
}

export function artworkShot(visual: ArtworkSceneVisual, images: ArtworkImages, frameCount: number) {
  const { beat } = visual;
  const { background, prop, notice, reach, hold, react } = images;
  const propScale = Math.min(100 / prop.height, 128 / prop.width);
  const reachPose = actorPose(reach, 508, 586, -10);
  const rest = worldGrip(reach, reachPose);
  // Keep the prop and its handle in frame when a pose or prop is unusually tall.
  rest.y = Math.min(rest.y, 665 - (prop.height - prop.origin[1]) * propScale);
  const reaching = pin(reach, reachPose, rest);
  const upright = actorPose(hold, 522, 586, -4);
  const liftStart = pin(hold, { ...upright, angle: 18 }, rest);
  const lifted = worldGrip(hold, upright);
  const closer = beat === 'lift' || beat === 'react';
  const zoom = closer ? 1.13 : 1.03;
  const camera = (artwork: string) => `<g transform="translate(630 482) scale(${zoom}) translate(-630 -482)">${artwork}</g>`;
  const stage = camera(image(background, 0, 0, 1280, 720));

  return (index: number) => {
    const t = index / (frameCount - 1);
    let actor = notice;
    let pose = actorPose(notice, mix(425, 455, ease(t, .08, .78)), 590 - Math.sin(t * Math.PI) * 6, mix(0, 3, t));
    let location = rest;
    let sway = 0;
    if (beat === 'reach') {
      actor = t < .16 ? notice : reach;
      const movement = ease(t, .02, .77);
      pose = actorPose(actor, mix(reaching.x - 61, reaching.x, movement), mix(590, reaching.y, movement), mix(3, reaching.angle, movement));
    }
    if (beat === 'lift') {
      actor = hold;
      const raise = ease(t, .08, .64);
      pose = { ...upright, x: mix(liftStart.x, upright.x, raise), y: mix(liftStart.y, upright.y, raise), angle: mix(liftStart.angle, upright.angle, raise) };
      location = worldGrip(actor, pose);
      sway = Math.sin(raise * Math.PI * 3) * 9;
    }
    if (beat === 'react') {
      actor = t < .17 ? hold : react;
      const delight = Math.sin(ease(t, .12, .78) * Math.PI);
      pose = pin(actor, actorPose(actor, upright.x, upright.y, upright.angle - delight * 4), { x: lifted.x - delight * 13, y: lifted.y - delight * 18 });
      location = worldGrip(actor, pose);
      sway = delight * 6;
    }
    const shadow = stageDepth(pose.x, pose.y + 2, 117, .31)
      + stageDepth(rest.x, rest.y + (prop.height - prop.origin[1]) * propScale, 25, closer ? .09 : .28);
    return [
      { name: 'Setting', artwork: stage },
      { name: 'Shadows', artwork: camera(shadow) },
      { name: 'Prop', artwork: camera(sprite(prop, { ...location, scale: propScale, angle: sway })) },
      { name: 'Character', artwork: camera(sprite(actor, pose)) },
    ];
  };
}
