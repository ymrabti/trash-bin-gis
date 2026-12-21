import { authorize, fail, json, safe } from "@/lib/http";
import { ID_RE } from "@/lib/permissions";
import { WORKSPACE, deleteOp, getFeatures, transact } from "@/lib/geoserver";
import { deleteObjects } from "@/lib/s3";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  return safe(async () => {
    const a = await authorize("delete");
    if ("error" in a) return a.error;
    if (!ID_RE.test(params.id)) return fail(400, "Invalid id");
    const ws = WORKSPACE[a.session.role];
    const f = (await getFeatures(ws, "attachment", `id='${params.id}'`, 1)).features[0];
    if (!f) return fail(404, "Attachment not found");
    const r = await transact(ws, deleteOp("attachment", [["id", params.id]]));
    if (r.deleted === 0) return fail(404, "Attachment not found");
    await deleteObjects([f.properties.storage_key]);
    return json({ ok: true });
  });
}
