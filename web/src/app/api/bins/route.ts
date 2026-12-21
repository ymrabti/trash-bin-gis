import { z } from "zod";
import { authorize, fail, json, safe } from "@/lib/http";
import { BIN_STATUSES, BIN_TYPES, ID_RE } from "@/lib/permissions";
import { WORKSPACE, insertOp, transact } from "@/lib/geoserver";
import { attachmentEntries, verifyAttachment } from "@/lib/attachments";

const Body = z.object({
  id: z.string().regex(ID_RE),
  code: z.string().trim().min(1).max(50),
  type: z.enum(BIN_TYPES),
  status: z.enum(BIN_STATUSES),
  capacity_l: z.number().int().positive().max(100000).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  attachments: z.array(z.object({ key: z.string().max(300), mime: z.string().max(100) })).max(10).default([]),
});

// Create a bin and its attachment rows in ONE WFS-T transaction.
export async function POST(req: Request) {
  return safe(async () => {
    const a = await authorize("create");
    if ("error" in a) return a.error;
    const b = Body.parse(await req.json());
    const user = a.session.username;
    const now = new Date().toISOString();

    const rows = await Promise.all(b.attachments.map((x) => verifyAttachment(b.id, x, user)));
    const ops =
      insertOp("bin", [
        ["id", b.id],
        ["code", b.code],
        ["type", b.type],
        ["status", b.status],
        ["capacity_l", b.capacity_l],
        ["notes", b.notes],
        ["geom", { lon: b.lon, lat: b.lat }],
        ["version", 1],
        ["created_by", user],
        ["updated_by", user],
        ["created_at", now],
        ["updated_at", now],
      ]) + rows.map((r) => insertOp("attachment", attachmentEntries(r))).join("");

    const result = await transact(WORKSPACE[a.session.role], ops);
    if (result.inserted !== 1 + rows.length) return fail(500, "GeoServer did not insert every record");
    return json({ id: b.id }, 201);
  });
}
