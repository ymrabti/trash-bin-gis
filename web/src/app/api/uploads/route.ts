import { randomUUID } from "crypto";
import { z } from "zod";
import { authorize, fail, json, safe } from "@/lib/http";
import { ID_RE, LIMITS, MIME_KIND } from "@/lib/permissions";
import { presignUpload } from "@/lib/s3";

const Body = z.object({
  binId: z.string().regex(ID_RE),
  filename: z.string().min(1).max(200),
  mime: z.string().refine((m) => m in MIME_KIND, "Unsupported file type"),
  size: z.number().int().positive(),
});

// Step 1 of an upload: returns a short-lived presigned URL; the browser then PUTs the file straight to MinIO.
export async function POST(req: Request) {
  return safe(async () => {
    const a = await authorize("create");
    if ("error" in a) return a.error;
    const b = Body.parse(await req.json());
    const kind = MIME_KIND[b.mime];
    if (b.size > LIMITS[kind]) return fail(400, `File is too large (limit ${LIMITS[kind] / 1024 / 1024} MB for ${kind}s)`);
    const safeName = b.filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(-80);
    const key = `bins/${b.binId}/${randomUUID()}-${safeName}`;
    return json({ key, uploadUrl: await presignUpload(key, b.mime) });
  });
}
