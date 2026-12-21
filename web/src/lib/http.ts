import { ZodError } from "zod";
import { getSession, type SessionUser } from "./session";
import { can, type Action } from "./permissions";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export const fail = (status: number, error: string) => json({ error }, status);

/** 401 when signed out, 403 when the role is not allowed to perform the action. */
export async function authorize(
  action: Action
): Promise<{ session: SessionUser } | { error: Response }> {
  const session = await getSession();
  if (!session) return { error: fail(401, "Sign in required") };
  if (!can(session.role, action)) return { error: fail(403, `Your role (${session.role}) cannot ${action}`) };
  return { session };
}

export async function safe(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ZodError)
      return fail(400, e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
    if (e instanceof HttpError) return fail(e.status, e.message);
    console.error(e);
    return fail(500, "Unexpected server error");
  }
}
