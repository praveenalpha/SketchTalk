import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface PrivateArtifactStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
}

class LocalPrivateArtifactStorage implements PrivateArtifactStorage {
  private readonly baseDirectory: string;

  constructor(directory: string) {
    this.baseDirectory = resolve(directory);
  }

  private path(key: string): string {
    const path = resolve(this.baseDirectory, key);
    if (!path.startsWith(`${this.baseDirectory}/`)) throw new Error('Artifact path is invalid.');
    return path;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, bytes, { mode: 0o600 });
  }

  async get(key: string): Promise<Uint8Array | null> {
    try { return await readFile(this.path(key)); }
    catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(this.path(prefix), { recursive: true, force: true });
  }
}

class S3PrivateArtifactStorage implements PrivateArtifactStorage {
  private readonly client: S3Client;

  constructor(private readonly bucket: string) {
    const endpoint = process.env.R2_ENDPOINT;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) throw new Error('Private object storage configuration is incomplete.');
    this.client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: false,
    });
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType }));
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return response.Body ? new Uint8Array(await response.Body.transformToByteArray()) : null;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'NoSuchKey') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async deletePrefix(prefix: string): Promise<void> {
    let continuationToken: string | undefined;
    do {
      const listed = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: continuationToken }));
      const objects = (listed.Contents ?? []).flatMap((object) => object.Key ? [{ Key: object.Key }] : []);
      if (objects.length > 0) {
        const response = await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: objects, Quiet: true } }));
        if (response.Errors?.length) {
          // DeleteObjects may succeed at the HTTP layer while failing individual keys.
          // Throwing keeps the durable cleanup job pending so a later sweep retries leftovers.
          throw new Error('private_object_delete_incomplete');
        }
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
  }
}

let storage: PrivateArtifactStorage | undefined;

export function getPrivateArtifactStorage(): PrivateArtifactStorage {
  if (storage) return storage;
  const bucket = process.env.R2_BUCKET;
  if (bucket) {
    storage = new S3PrivateArtifactStorage(bucket);
    return storage;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Private object storage is not configured.');
  const configuredDirectory = process.env.LOCAL_GENERATION_ARTIFACT_DIRECTORY;
  const directory = configuredDirectory && isAbsolute(configuredDirectory)
    ? configuredDirectory
    : resolve(process.cwd(), 'generation-output');
  storage = new LocalPrivateArtifactStorage(directory);
  return storage;
}
