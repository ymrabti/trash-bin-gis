import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const BUCKET = process.env.MINIO_BUCKET ?? "bins-media";

const make = (endpoint?: string) =>
  new S3Client({
    region: "us-east-1",
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.MINIO_ROOT_USER ?? "",
      secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? "",
    },
    // newer SDK versions add checksum params that browsers' presigned uploads cannot satisfy
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  } as any);

// Presigned URLs embed the host that was signed, so sign with the address the *browser* uses.
// Signing is offline, no connection to the public address is made from the container.
const publicClient = make(process.env.MINIO_PUBLIC_URL);
// Server-side calls (head, delete) use the internal Docker network address.
const internalClient = make(process.env.MINIO_INTERNAL_URL);

export const presignUpload = (key: string, mime: string) =>
  getSignedUrl(publicClient, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: mime }), { expiresIn: 300 });

export const presignDownload = (key: string) =>
  getSignedUrl(publicClient, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 900 });

export async function headObject(key: string): Promise<{ size: number; mime: string } | null> {
  try {
    const r = await internalClient.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return { size: Number(r.ContentLength ?? 0), mime: r.ContentType ?? "" };
  } catch {
    return null;
  }
}

export async function deleteObjects(keys: string[]) {
  await Promise.allSettled(keys.map((Key) => internalClient.send(new DeleteObjectCommand({ Bucket: BUCKET, Key }))));
}
