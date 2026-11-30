import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { artworkObjectKey, artworkRoles, maxArtworkBytes, type ArtworkRole } from '@sketchtalk/contracts/artworkPolicy';

type Storage = {
  put: (key: string, bytes: Buffer) => Promise<unknown>;
  get: (key: string) => Promise<Buffer>;
  delete: (key: string) => Promise<unknown>;
};

function artworkStorage(): Storage {
  const bucket = process.env.R2_BUCKET;
  if (bucket) {
    const { R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
    if (!R2_ENDPOINT || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) throw new Error('artwork_storage_unavailable');
    const s3 = new S3Client({ endpoint: R2_ENDPOINT, region: 'auto', credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
    return {
      put: (key, bytes) => s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: 'image/png' })),
      get: async (key) => {
        const image = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!image.Body || !image.ContentLength || image.ContentLength > maxArtworkBytes) throw new Error('artwork_image_invalid');
        return Buffer.from(await image.Body.transformToByteArray());
      },
      delete: (key) => s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
    };
  }
  if (process.env.NODE_ENV === 'production') throw new Error('artwork_storage_unavailable');
  const root = resolve(process.env.LOCAL_GENERATION_ARTIFACT_DIRECTORY ?? '../worker/generation-output');
  return {
    put: async (key, bytes) => {
      const path = resolve(root, key);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, bytes, { mode: 0o600 });
    },
    get: (key) => readFile(resolve(root, key)),
    delete: (key) => rm(resolve(root, key), { force: true }),
  };
}

export async function saveArtwork(uid: string, projectId: string, setId: string, images: Record<ArtworkRole, Buffer>): Promise<void> {
  const storage = artworkStorage();
  // Wait for all writes so cleanup cannot race a still-pending upload.
  const results = await Promise.allSettled(artworkRoles.map((role) =>
    storage.put(artworkObjectKey(uid, projectId, setId, role), images[role])));
  if (results.some(({ status }) => status === 'rejected')) throw new Error('artwork_upload_failed');
}

export async function removeArtwork(uid: string, projectId: string, setId: string): Promise<void> {
  const storage = artworkStorage();
  await Promise.allSettled(artworkRoles.map((role) => storage.delete(artworkObjectKey(uid, projectId, setId, role))));
}

export function readArtwork(uid: string, projectId: string, setId: string, role: ArtworkRole): Promise<Buffer> {
  return artworkStorage().get(artworkObjectKey(uid, projectId, setId, role));
}
