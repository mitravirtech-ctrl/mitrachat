import crypto from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env, isStorageConfigured } from '../config/env';

let s3Client: S3Client | null = null;

function getClient(): S3Client {
  if (!isStorageConfigured) {
    throw Object.assign(new Error('Object storage is not configured on the server'), {
      statusCode: 503,
      code: 'STORAGE_NOT_CONFIGURED',
    });
  }
  if (!s3Client) {
    s3Client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  return s3Client;
}

export function buildObjectKey(folder: 'messages' | 'avatars', scopeId: string, fileName: string): string {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'file';
  const id = crypto.randomUUID();
  return `${folder}/${scopeId}/${id}-${safeName}`;
}

export async function createPresignedUploadUrl(params: {
  objectKey: string;
  contentType: string;
  expiresInSeconds?: number;
}): Promise<{ uploadUrl: string; objectKey: string; expiresInSeconds: number }> {
  const client = getClient();
  const expiresInSeconds = params.expiresInSeconds ?? 300;
  const cmd = new PutObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: params.objectKey,
    ContentType: params.contentType,
  });
  const uploadUrl = await getSignedUrl(client, cmd, { expiresIn: expiresInSeconds });
  return { uploadUrl, objectKey: params.objectKey, expiresInSeconds };
}

export async function createPresignedDownloadUrl(params: {
  objectKey: string;
  fileName?: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const client = getClient();
  const expiresInSeconds = params.expiresInSeconds ?? 900;
  const cmd = new GetObjectCommand({
    Bucket: env.S3_BUCKET,
    Key: params.objectKey,
    ...(params.fileName
      ? { ResponseContentDisposition: `inline; filename="${params.fileName.replace(/"/g, '')}"` }
      : {}),
  });
  return getSignedUrl(client, cmd, { expiresIn: expiresInSeconds });
}

export async function uploadBuffer(params: {
  objectKey: string;
  contentType: string;
  body: Buffer;
}): Promise<string> {
  const client = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: params.objectKey,
      ContentType: params.contentType,
      Body: params.body,
    })
  );
  return params.objectKey;
}

export async function deleteObject(objectKey: string): Promise<void> {
  if (!isStorageConfigured) return;
  const client = getClient();
  await client.send(
    new DeleteObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: objectKey,
    })
  );
}
