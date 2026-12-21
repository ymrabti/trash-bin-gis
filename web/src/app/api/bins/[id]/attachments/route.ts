import { z } from "zod";
import { authorize, fail, json, safe } from "@/lib/http";
import { ID_RE } from "@/lib/permissions";
import { WORKSPACE, insertOp, transact } from "@/lib/geoserver";
import { attachmentEntries, verifyAttachment } from "@/lib/attachments";

const Body = z.object({ key: z.string().max(300), mime: z.string().max(100) });

// Adding a photo or video to an existing bin counts as "create".
export async function POST(req: Request, { params }: { params: { id: string } }) {
  return safe(async () => {
    const a = await authorize("create");
    if ("error" in a) return a.error;
    if (!ID_RE.test(params.id)) return fail(400, "Invalid id");
    const row = await verifyAttachment(params.id, Body.parse(await req.json()), a.session.username);
    await transact(WORKSPACE[a.session.role], insertOp("attachment", attachmentEntries(row)));
    return json({ id: row.id }, 201);
  });
}
