import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { maxArtworkBytes, type ArtworkImageInfo } from '@sketchtalk/contracts/artworkPolicy';

export type PreparedImage = { bytes: Buffer; metadata: ArtworkImageInfo };
type Point = [number, number];

export function artworkDigest(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function standardBackground(bytes: Buffer): Promise<PreparedImage> {
  const png = await sharp(bytes, { limitInputPixels: 4_000_000 }).resize(1280, 720, { fit: 'cover' }).png().toBuffer();
  return describe(png, 1280, 720, [0, 0], null);
}

export function describe(bytes: Buffer, width: number, height: number, origin: Point, grip: Point | null): PreparedImage {
  if (bytes.length > maxArtworkBytes) throw new Error('artwork_image_too_large');
  return { bytes, metadata: { width, height, checksum: artworkDigest(bytes), byteSize: bytes.length, origin, grip } };
}

/** Keep a contact point on the visible cutout, including around a handle opening. */
export async function snapContact(bytes: Buffer, point: Point): Promise<Point> {
  const { data, info: { width, height } } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const radius = Math.ceil(Math.max(width, height) * .09);
  const [originX, originY] = point;
  let nearest: Point | null = null;
  let bestDistance = radius * radius;
  for (let y = Math.max(0, originY - radius); y <= Math.min(height - 1, originY + radius); y += 1) {
    for (let x = Math.max(0, originX - radius); x <= Math.min(width - 1, originX + radius); x += 1) {
      const distance = (x - originX) ** 2 + (y - originY) ** 2;
      if (distance > bestDistance || data[(y * width + x) * 4 + 3]! < 110) continue;
      nearest = [x, y];
      bestDistance = distance;
    }
  }
  if (!nearest) throw new Error('artwork_anchor_off_cutout');
  return nearest;
}

export async function fixtureCutout(sheet: Buffer, box: [number, number, number, number], origin: Point, grip: Point | null = null): Promise<PreparedImage> {
  const [left, top, width, height] = box;
  const { data, info } = await sharp(sheet).extract({ left, top, width, height })
    .resize(560, 560, { fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
  const map = ([x, y]: Point): Point => [Math.round(x * info.width / width), Math.round(y * info.height / height)];
  return describe(data, info.width, info.height, map(origin), grip ? map(grip) : null);
}

type Region = { left: number; top: number; width: number; height: number };

/** Keep existing transparency and remove the promised green matte before validating the crop. */
export async function isolate(bytes: Buffer, region?: Region): Promise<{ bytes: Buffer; width: number; height: number }> {
  let pipeline = sharp(bytes, { limitInputPixels: 4_000_000 }).toColourspace('srgb').ensureAlpha();
  if (region) pipeline = pipeline.extract(region);
  const { data, info: { width, height } } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  let xMin = width, xMax = -1, yMin = height, yMax = -1, visible = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const red = data[offset]!, green = data[offset + 1]!, blue = data[offset + 2]!;
      if (green >= 125 && green > red + 45 && green > blue + 45) data[offset + 3] = 0;
      if (data[offset + 3]! < 70) continue;
      visible += 1;
      xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
      yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
    }
  }
  if (visible < width * height * .05 || visible > width * height * .88
    || xMin < 2 || yMin < 2 || xMax >= width - 2 || yMax >= height - 2) throw new Error('artwork_cutout_invalid');
  // Keep a transparent border and a consistent scale for the normalized anchors.
  const { data: png, info } = await sharp(data, { raw: { width, height, channels: 4 } })
    .extract({ left: xMin - 2, top: yMin - 2, width: xMax - xMin + 5, height: yMax - yMin + 5 })
    .resize(560, 560, { fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
  return { bytes: png, width: info.width, height: info.height };
}
