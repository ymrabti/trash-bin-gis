import { randomUUID } from "crypto";
import { HttpError } from "./http";
import { getFeatures } from "./geoserver";
import { LIMITS, MIME_KIND } from "./permissions";
import { deleteObjects, headObject, presignDownload } from "./s3";

/** Checks an uploaded object really exists in storage and returns the row to insert. The client is not trusted. */
export async function verifyAttachment(binId: string, a: { key: string; mime: string }, username: string) {
  if (!a.key.startsWith(`bins/${binId}/`) || a.key.includes("..")) throw new HttpError(400, "Invalid attachment key");
  const kind = MIME_KIND[a.mime];
  if (!kind) throw new HttpError(400, "Unsupported file type");
  const head = await headObject(a.key);
  if (!head) throw new HttpError(400, "File not found in storage; upload it first");
  if (head.size > LIMITS[kind]) {
    await deleteObjects([a.key]);
    throw new HttpError(400, `File is too large (limit ${LIMITS[kind] / 1024 / 1024} MB for ${kind}s)`);
  }
  return {
    id: randomUUID(),
    bin_id: binId,
    kind,
    storage_key: a.key,
    mime: a.mime,
    size_bytes: head.size,
    uploaded_by: username,
    created_at: new Date().toISOString(),
  };
}

export const attachmentEntries = (r: Awaited<ReturnType<typeof verifyAttachment>>): [string, unknown][] => [
  ["id", r.id],
  ["bin_id", r.bin_id],
  ["kind", r.kind],
  ["storage_key", r.storage_key],
  ["mime", r.mime],
  ["size_bytes", r.size_bytes],
  ["uploaded_by", r.uploaded_by],
  ["created_at", r.created_at],
];

/** Attachment metadata comes from GeoServer (a layer without geometry); files come from MinIO via signed URLs. */
export async function listAttachments(ws: string, binId: string) {
  const fc = await getFeatures(ws, "attachment", `bin_id='${binId}'`);
  return Promise.all(
    fc.features.map(async (f) => ({
      id: f.properties.id as string,
      kind: f.properties.kind as "photo" | "video",
      mime: f.properties.mime as string,
      size_bytes: Number(f.properties.size_bytes ?? 0),
      storage_key: f.properties.storage_key as string,
      url: await presignDownload(f.properties.storage_key),
    }))
  );
}
