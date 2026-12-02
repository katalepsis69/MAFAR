import { createHash, randomBytes } from "node:crypto";
import { parseUtc } from "./time";
import type { Database } from "bun:sqlite";

export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role: string;
  office_id: number | null;
  office: string | null;
  avatar_url: string | null;
  is_active: number;
}

const IDLE_MS = 15 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * The value an audit row may carry for a session (FR-AUD-01).
 *
 * This is the sessions.id, which is the SHA-256 of the cookie token, never the token
 * itself. §6.2 forbids writing tokens to logs, and a raw token in audit_trail is a
 * reusable credential that also happens not to join to the sessions table. The v1.3.2
 * audit found the first version of this code storing the raw token there.
 */
export function sessionIdOf(token: string | undefined | null): string | null {
  return token ? hashToken(token) : null;
}

/** Issue a session, persisting it so restarts and idle state survive reboots (FR-AUTH-05, FR-OPS-04). */
export function createSession(
  db: Database,
  userId: number,
  ip: string | null,
  userAgent: string | null,
): { token: string; expiresAt: Date } {
  const token = randomBytes(32).toString("base64url");
  const now = new Date().toISOString();
  db.query(
    `INSERT INTO sessions (id, user_id, created_at_utc, last_activity_at_utc, created_ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(hashToken(token), userId, now, now, ip, userAgent);
  return { token, expiresAt: new Date(Date.now() + IDLE_MS) };
}

/**
 * Validate a session token. Re-reads live account state every call (FR-AUTH-05):
 * deactivation or a lock takes effect on the next request, not when the cookie lapses.
 * Returns null for unknown, expired-idle, deactivated or locked sessions.
 */
export function validateSession(
  db: Database,
  token: string | undefined,
): SessionUser | null {
  if (!token) return null;
  const row = db
    .query<
      { id: string; user_id: number; last_activity_at_utc: string; avatar_name: string | null } & SessionUser & {
        is_locked_until: string | null;
      },
      [string]
    >(
      `SELECT s.id, s.user_id, s.last_activity_at_utc,
              u.username, u.full_name, u.role, u.office_id, o.name AS office,
              u.avatar_name, u.is_active, u.is_locked_until
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN offices o ON o.id = u.office_id
       WHERE s.id = ?`,
    )
    .get(hashToken(token));
  if (!row) return null;

  const idleFor = Date.now() - parseUtc(row.last_activity_at_utc);
  if (idleFor > IDLE_MS) {
    destroySession(db, token);
    return null;
  }
  if (!row.is_active) return null;
  if (row.is_locked_until && parseUtc(row.is_locked_until) > Date.now()) {
    return null;
  }

  return {
    id: row.user_id,
    username: row.username,
    full_name: row.full_name,
    role: row.role,
    office_id: row.office_id,
    office: row.office ?? null,
    avatar_url: row.avatar_name ? `/api/avatars/${row.avatar_name}` : null,
    is_active: row.is_active,
  };
}

/** Touch last-activity — call ONLY on user-initiated routes, never the poll route (FR-AUTH-06). */
export function touchSession(db: Database, token: string | undefined) {
  if (!token) return;
  db.query(`UPDATE sessions SET last_activity_at_utc = ? WHERE id = ?`).run(
    new Date().toISOString(),
    hashToken(token),
  );
}

export function destroySession(db: Database, token: string | undefined) {
  if (!token) return;
  db.query(`DELETE FROM sessions WHERE id = ?`).run(hashToken(token));
}
