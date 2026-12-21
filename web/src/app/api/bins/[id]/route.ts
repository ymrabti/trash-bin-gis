import { z } from "zod";
import { authorize, fail, json, safe } from "@/lib/http";
import { BIN_STATUSES, BIN_TYPES, ID_RE } from "@/lib/permissions";
import { WORKSPACE, deleteOp, getFeatures, transact, updateOp } from "@/lib/geoserver";
import { listAttachments } from "@/lib/attachments";
import { deleteObjects } from "@/lib/s3";

export const dynamic = "force-dynamic";
type Ctx = { params: { id: string } };

const Patch = z
  .object({
    version: z.number().int().positive(),
    code: z.string().trim().min(1).max(50).optional(),
    type: z.enum(BIN_TYPES).optional(),
    status: z.enum(BIN_STATUSES).optional(),
    capacity_l: z.number().int().positive().max(100000).nullable().optional(),
    notes: z.string().max(1000).nullable().optional(),
    lon: z.number().min(-180).max(180).optional(),
    lat: z.number().min(-90).max(90).optional(),
  })
  .refine((v) => (v.lon === undefined) === (v.lat === undefined), "lon and lat must be sent together");

export async function GET(_req: Request, { params }: Ctx) {
  return safe(async () => {
    const a = await authorize("read");
    if ("error" in a) return a.error;
    if (!ID_RE.test(params.id)) return fail(400, "Invalid id");
    const ws = WORKSPACE[a.session.role];
    const fc = await getFeatures(ws, "bin", `id='${params.id}'`, 1);
    const f = fc.features[0];
    if (!f) return fail(404, "Bin not found");
    const [lon, lat] = f.geometry.coordinates;
    const attachments = (await listAttachments(ws, params.id)).map(({ storage_key, ...rest }) => rest);
    return json({ bin: { ...f.properties, lon, lat }, attachments });
  });
}

export async function PATCH(req: Request, { params }: Ctx) {
  return safe(async () => {
    const a = await authorize("update");
    if ("error" in a) return a.error;
    if (!ID_RE.test(params.id)) return fail(400, "Invalid id");
    const b = Patch.parse(await req.json());

    const entries: [string, unknown][] = [];
    for (const k of ["code", "type", "status", "capacity_l", "notes"] as const) if (b[k] !== undefined) entries.push([k, b[k]]);
    if (b.lon !== undefined && b.lat !== undefined) entries.push(["geom", { lon: b.lon, lat: b.lat }]);
    entries.push(["updated_by", a.session.username]);

    // Filtering on the version we read gives optimistic concurrency: 0 rows updated = someone else got there first.
    const r = await transact(
      WORKSPACE[a.session.role],
      updateOp("bin", entries, [["id", params.id], ["version", b.version]])
    );
    if (r.updated === 0) return fail(409, "This bin was changed by someone else (or no longer exists). Reload and try again.");
    return json({ ok: true });
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  return safe(async () => {
    const a = await authorize("delete");
    if ("error" in a) return a.error;
    if (!ID_RE.test(params.id)) return fail(400, "Invalid id");
    const ws = WORKSPACE[a.session.role];
    const keys = (await listAttachments(ws, params.id)).map((x) => x.storage_key);
    const r = await transact(ws, deleteOp("bin", [["id", params.id]])); // attachment rows go with it (ON DELETE CASCADE)
    if (r.deleted === 0) return fail(404, "Bin not found");
    await deleteObjects(keys);
    return json({ ok: true });
  });
}
