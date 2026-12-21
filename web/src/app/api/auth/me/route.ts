import { getSession } from "@/lib/session";
import { fail, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSession();
  return s ? json(s) : fail(401, "Sign in required");
}
