import { z } from "zod";
import bcrypt from "bcryptjs";
import { ensureSeed, getUser } from "@/lib/db";
import { createSession } from "@/lib/session";
import { fail, json, safe } from "@/lib/http";

const Body = z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  return safe(async () => {
    const { username, password } = Body.parse(await req.json());
    await ensureSeed();
    const user = await getUser(username);
    const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!user || !ok) return fail(401, "Wrong username or password");
    await createSession({ username: user.username, role: user.role });
    return json({ username: user.username, role: user.role });
  });
}
