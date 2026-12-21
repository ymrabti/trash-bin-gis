import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getUser } from "./db";
import type { Role } from "./permissions";

export type SessionUser = { username: string; role: Role };

const COOKIE = "session";
const secret = () => new TextEncoder().encode(process.env.SESSION_SECRET ?? "");

export async function createSession(user: SessionUser) {
  const token = await new SignJWT({ role: user.role })
    .setSubject(user.username)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(secret());
  cookies().set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: 8 * 3600,
  });
}

export function destroySession() {
  cookies().delete(COOKIE);
}

export async function getSession(): Promise<SessionUser | null> {
  const token = cookies().get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) return null;
    // The role is re-read from the database on every request, so a demotion applies immediately.
    const user = await getUser(payload.sub);
    return user ? { username: user.username, role: user.role } : null;
  } catch {
    return null;
  }
}
