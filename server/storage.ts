/**
 * Private S3/MinIO bucket, used the same way as in my-dnc-v2: the database keeps only the object key,
 * the browser sends and reads the bytes itself through short-lived signed URLs, so they never pass through a function.
 */

import type { S3Client } from "@aws-sdk/client-s3";

export interface StorageEnv {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

const UPLOAD_TTL_S = 60 * 60;
/** Three hours, as in my-dnc-v2. */
export const DOWNLOAD_TTL_S = 3 * 60 * 60;

/** null when the bucket is not configured: attachments are then switched off, everything else works. */
export function resolveStorageEnv(env: Record<string, string | undefined> = process.env): StorageEnv | null {
  const read = (key: string): string => (env[key] ?? "").trim();
  const accessKeyId = read("S3_ACCESS_KEY_ID");
  const secretAccessKey = read("S3_SECRET_ACCESS_KEY");
  const bucket = read("S3_BUCKET_NAME");
  if (!accessKeyId || !secretAccessKey || !bucket) return null;
  return { endpoint: read("S3_ENDPOINT"), region: read("S3_REGION") || "us-east-1", accessKeyId, secretAccessKey, bucket };
}

let client: S3Client | null = null;
let clientEnv: StorageEnv | null = null;

/** Loaded on first use: the comments themselves do not need the SDK. */
async function connect(env: StorageEnv) {
  const sdk = await import("@aws-sdk/client-s3");
  if (!client || clientEnv !== env) {
    client = new sdk.S3Client({
      region: env.region,
      credentials: { accessKeyId: env.accessKeyId, secretAccessKey: env.secretAccessKey },
      ...(env.endpoint ? { endpoint: env.endpoint, forcePathStyle: true } : {}), // MinIO needs path-style addresses
      // Otherwise the checksum of an empty body is signed into upload URLs.
      requestChecksumCalculation: "WHEN_REQUIRED",
    });
    clientEnv = env;
  }
  return { sdk, client };
}

/** The type and the size are part of the signature, so nothing else can be sent to this URL. */
export async function signUpload(env: StorageEnv, key: string, type: string, size: number): Promise<string> {
  const [{ sdk, client: s3 }, { getSignedUrl }] = await Promise.all([connect(env), import("@aws-sdk/s3-request-presigner")]);
  const command = new sdk.PutObjectCommand({ Bucket: env.bucket, Key: key, ContentType: type, ContentLength: size });
  return getSignedUrl(s3, command, { expiresIn: UPLOAD_TTL_S, signableHeaders: new Set(["content-type"]) });
}

export async function signDownload(env: StorageEnv, key: string, type: string, disposition: string): Promise<string> {
  const [{ sdk, client: s3 }, { getSignedUrl }] = await Promise.all([connect(env), import("@aws-sdk/s3-request-presigner")]);
  const command = new sdk.GetObjectCommand({
    Bucket: env.bucket,
    Key: key,
    ResponseContentType: type,
    ResponseContentDisposition: disposition,
    ResponseCacheControl: "private, max-age=86400",
  });
  return getSignedUrl(s3, command, { expiresIn: DOWNLOAD_TTL_S });
}

/** Size of a stored object, or null when it is not there. */
export async function storedSize(env: StorageEnv, key: string): Promise<number | null> {
  const { sdk, client: s3 } = await connect(env);
  try {
    const head = await s3.send(new sdk.HeadObjectCommand({ Bucket: env.bucket, Key: key }));
    return head.ContentLength ?? 0;
  } catch (err) {
    if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

/** Best effort: a leftover object must not keep a comment from being deleted. */
export async function deleteStored(env: StorageEnv, keys: string[]): Promise<void> {
  if (!keys.length) return;
  const { sdk, client: s3 } = await connect(env);
  const results = await Promise.allSettled(keys.map((Key) => s3.send(new sdk.DeleteObjectCommand({ Bucket: env.bucket, Key }))));
  for (const [i, r] of results.entries()) {
    if (r.status === "rejected") console.error("[storage] delete failed:", keys[i], r.reason instanceof Error ? r.reason.message : r.reason);
  }
}
