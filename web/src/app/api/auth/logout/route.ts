import { destroySession } from "@/lib/session";
import { json } from "@/lib/http";

export async function POST() {
  destroySession();
  return json({ ok: true });
}
