import { Pool } from "pg";
import bcrypt from "bcryptjs";
import type { Role } from "./permissions";

// This pool only touches the app_user table. All GIS data goes through GeoServer.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

export type DbUser = { username: string; password_hash: string; role: Role };

export async function getUser(username: string): Promise<DbUser | null> {
  const r = await pool.query<DbUser>(
    "SELECT username, password_hash, role FROM app_user WHERE username = $1",
    [username]
  );
  return r.rows[0] ?? null;
}

const DEMO_USERS: [string, string, Role][] = [
  ["viewer", "viewer123", "viewer"],
  ["contributor", "contrib123", "contributor"],
  ["editor", "editor123", "editor"],
];

let seeding: Promise<void> | null = null;
/** Creates the three demo accounts the first time the app is used. */
export function ensureSeed(): Promise<void> {
  if (!seeding) {
    seeding = (async () => {
      const c = await pool.query("SELECT count(*)::int AS n FROM app_user");
      if (c.rows[0].n > 0) return;
      for (const [username, password, role] of DEMO_USERS) {
        await pool.query(
          "INSERT INTO app_user (username, password_hash, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
          [username, await bcrypt.hash(password, 10), role]
        );
      }
    })().catch((e) => {
      seeding = null;
      throw e;
    });
  }
  return seeding;
}
