
import { mkdirSync, statSync, statfsSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import type { Database } from "bun:sqlite";
import type { SessionUser } from "./sessions";
import { appendAudit } from "./audit";
import { retagDocumentsOfOffice } from "./documents";
import { disposeStoredName, filesDir, FileReject, storeAvatar } from "./files";
import { sessionIdOf } from "./sessions";
import { parseUtc } from "./time";
import { formatFullName } from "../shared/names";

export class AdminReject extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const ROLES = ["R1", "R2", "R3", "R4", "R5", "R6"] as const;

/** Accounts with their office and lock state (FR-ADM-01, S-10). */
export function listAccounts(db: Database) {
  return db
    .query<Record<string, string | number | null>, []>(
      `SELECT u.id, u.username, u.full_name, u.role, u.office_id, o.name AS office,
              u.is_active, u.is_locked_until, u.failed_attempts
         FROM users u LEFT JOIN offices o ON o.id = u.office_id
        ORDER BY u.role, u.username`,
    )
    .all();
}

export async function createAccount(
  db: Database,
  actor: SessionUser,
  input: { username: string; full_name: string; role: string; office_id: number; password: string },
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): Promise<{ id: number; username: string }> {
  if (!ROLES.includes(input.role as (typeof ROLES)[number])) {
    throw new AdminReject(422, `Role must be one of ${ROLES.join(", ")} (FR-AUTH-02).`);
  }
  const cleanFullName = formatFullName(input.full_name ?? "");
  if (!input.username?.trim() || !cleanFullName) {
    throw new AdminReject(422, "Username and full name are both required.");
  }
  if (input.password.length < 10) {
    // §6.2 length caps and a stated minimum, checked here rather than by the form alone.
    throw new AdminReject(422, "The initial password must be at least 10 characters.");
  }
  const office = db
    .query<{ id: number }, [number]>("SELECT id FROM offices WHERE id = ? AND is_active = 1")
    .get(input.office_id);
  if (!office) {
    throw new AdminReject(422, "Pick an open office from the directory (FR-DOC-04).");
  }

  const hash = await Bun.password.hash(input.password, { algorithm: "argon2id" });
  let id = 0;
  try {
    id = (
      db
        .query<{ id: number }, [string, string, string, string, number]>(
          `INSERT INTO users (username, full_name, password_hash, role, office_id)
           VALUES (?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(input.username.trim(), cleanFullName, hash, input.role, input.office_id)!
    ).id;
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new AdminReject(409, `The username "${input.username}" is taken.`);
    throw e;
  }

  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "ACCOUNT_CREATE",
    entity: "users",
    entity_id: id,
    new: { username: input.username.trim(), role: input.role, office_id: input.office_id },
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return { id, username: input.username.trim() };
}

/** Deactivate or reactivate. A deactivation is felt on the target's next request (FR-AUTH-05). */
export function setAccountActive(
  db: Database,
  actor: SessionUser,
  userId: number,
  active: boolean,
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): { id: number; is_active: number } {
  const target = db.query<Record<string, unknown>, [number]>("SELECT * FROM users WHERE id = ?").get(userId);
  if (!target) throw new AdminReject(404, "No such account.");
  db.query("UPDATE users SET is_active = ? WHERE id = ?").run(active ? 1 : 0, userId);
  if (!active) {
    // Sessions die with the account, so an existing tab cannot keep issuing reads until
    // its cookie lapses (FR-AUTH-05, criterion 11).
    db.query("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: active ? "ACCOUNT_REACTIVATE" : "ACCOUNT_DEACTIVATE",
    entity: "users",
    entity_id: userId,
    old: { is_active: target.is_active },
    new: { is_active: active ? 1 : 0 },
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return { id: userId, is_active: active ? 1 : 0 };
}

/** Update an existing account's role, office, or clear a failed-login lockout (FR-ADM-01). */
export function updateAccount(
  db: Database,
  actor: SessionUser,
  userId: number,
  patch: { role?: string; office_id?: number; unlock?: boolean },
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
) {
  const before = db
    .query<{ id: number; username: string; role: string; office_id: number | null; is_locked_until: string | null; failed_attempts: number }, [number]>(
      "SELECT id, username, role, office_id, is_locked_until, failed_attempts FROM users WHERE id = ?",
    )
    .get(userId);
  if (!before) throw new AdminReject(404, "No such account.");

  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  if (patch.role !== undefined) {
    if (!ROLES.includes(patch.role as (typeof ROLES)[number])) {
      throw new AdminReject(422, `Role must be one of ${ROLES.join(", ")} (FR-AUTH-02).`);
    }
    sets.push("role = ?");
    params.push(patch.role);
  }
  if (patch.office_id !== undefined) {
    const office = db
      .query<{ id: number }, [number]>("SELECT id FROM offices WHERE id = ? AND is_active = 1")
      .get(patch.office_id);
    if (!office) throw new AdminReject(422, "Pick an open office from the directory (FR-DOC-04).");
    sets.push("office_id = ?");
    params.push(patch.office_id);
  }
  if (patch.unlock) {
    sets.push("is_locked_until = NULL, failed_attempts = 0");
  }
  if (sets.length === 0) throw new AdminReject(400, "Nothing to change.");

  db.query(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...params, userId);
  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "ACCOUNT_UPDATE",
    entity: "users",
    entity_id: userId,
    old: { role: before.role, office_id: before.office_id, is_locked_until: before.is_locked_until },
    new: patch,
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return db
    .query<Record<string, string | number | null>, [number]>(
      `SELECT u.id, u.username, u.full_name, u.role, u.office_id, o.name AS office,
              u.is_active, u.is_locked_until, u.failed_attempts
         FROM users u LEFT JOIN offices o ON o.id = u.office_id WHERE u.id = ?`,
    )
    .get(userId)!;
}

/** Change your own password (FR-AUTH-08). The current one is verified first. */
export async function changeOwnPassword(
  db: Database,
  actor: SessionUser,
  current: string,
  next: string,
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): Promise<{ ok: true }> {
  const row = db
    .query<{ password_hash: string }, [number]>("SELECT password_hash FROM users WHERE id = ?")
    .get(actor.id);
  if (!row) throw new AdminReject(404, "No such account.");
  if (!(await Bun.password.verify(current, row.password_hash))) {
    appendAudit(db, {
      session_id: sessionIdOf(ctx.token),
      user_id: actor.id,
      role_snapshot: actor.role,
      action_type: "PASSWORD_CHANGE",
      entity: "users",
      entity_id: actor.id,
      ip: ctx.ip,
      user_agent: ctx.user_agent,
      success: false,
    });
    throw new AdminReject(401, "The current password is wrong.");
  }
  if (next.length < 10) throw new AdminReject(422, "The new password must be at least 10 characters.");
  db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(
    await Bun.password.hash(next, { algorithm: "argon2id" }),
    actor.id,
  );
  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "PASSWORD_CHANGE",
    entity: "users",
    entity_id: actor.id,
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return { ok: true };
}

/** Update the signed-in user's own display name. Role and office stay IT-managed (FR-AUTH-02). */
export function updateOwnProfile(
  db: Database,
  actor: SessionUser,
  fullName: string,
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): { ok: true; full_name: string } {
  const clean = formatFullName(fullName);
  if (!clean) throw new AdminReject(422, "Full name is required.");
  if (clean.length > 120) throw new AdminReject(422, "Full name must be 120 characters or fewer.");

  db.query("UPDATE users SET full_name = ? WHERE id = ?").run(clean, actor.id);
  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "PROFILE_UPDATE",
    entity: "users",
    entity_id: actor.id,
    old: { full_name: actor.full_name },
    new: { full_name: clean },
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return { ok: true, full_name: clean };
}

/** Upload or replace the signed-in user's own profile photo (JPG/PNG, max 2 MB). */
export async function setOwnAvatar(
  db: Database,
  actor: SessionUser,
  file: File,
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): Promise<{ ok: true; avatar_url: string }> {
  let stored;
  try {
    stored = await storeAvatar(db, file);
  } catch (e) {
    if (e instanceof FileReject) throw new AdminReject(422, e.message);
    throw e;
  }

  const prev = db
    .query<{ avatar_name: string | null }, [number]>("SELECT avatar_name FROM users WHERE id = ?")
    .get(actor.id)?.avatar_name;

  db.exec("BEGIN IMMEDIATE");
  try {
    db.query("UPDATE users SET avatar_name = ? WHERE id = ?").run(stored.stored_name, actor.id);
    appendAudit(db, {
      session_id: sessionIdOf(ctx.token),
      user_id: actor.id,
      role_snapshot: actor.role,
      action_type: "AVATAR_UPDATE",
      entity: "users",
      entity_id: actor.id,
      old: prev ? { avatar_name: prev } : null,
      new: { avatar_name: stored.stored_name, bytes: stored.bytes },
      ip: ctx.ip,
      user_agent: ctx.user_agent,
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    disposeStoredName(db, stored.stored_name);
    throw e;
  }

  if (prev && prev !== stored.stored_name) disposeStoredName(db, prev);
  return { ok: true, avatar_url: `/api/avatars/${stored.stored_name}` };
}

/** Remove the signed-in user's own profile photo. */
export function removeOwnAvatar(
  db: Database,
  actor: SessionUser,
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): { ok: true } {
  const prev = db
    .query<{ avatar_name: string | null }, [number]>("SELECT avatar_name FROM users WHERE id = ?")
    .get(actor.id)?.avatar_name;
  if (!prev) return { ok: true };

  db.exec("BEGIN IMMEDIATE");
  try {
    db.query("UPDATE users SET avatar_name = NULL WHERE id = ?").run(actor.id);
    appendAudit(db, {
      session_id: sessionIdOf(ctx.token),
      user_id: actor.id,
      role_snapshot: actor.role,
      action_type: "AVATAR_REMOVE",
      entity: "users",
      entity_id: actor.id,
      old: { avatar_name: prev },
      ip: ctx.ip,
      user_agent: ctx.user_agent,
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  disposeStoredName(db, prev);
  return { ok: true };
}

/** Personal counts, active sessions, and last 5 account events for S-12 My account. */
export function accountSummary(db: Database, actor: SessionUser) {
  const pendingOffice =
    actor.office_id == null
      ? 0
      : db
          .query<{ n: number }, [number]>(
            `SELECT COUNT(*) AS n
               FROM document_recipients dr
               JOIN documents d ON d.id = dr.document_id
              WHERE dr.office_id = ? AND dr.action_state = 'pending' AND d.is_withdrawn = 0`,
          )
          .get(actor.office_id)!.n;
  const registeredDocs = db
    .query<{ n: number }, [number]>(
      "SELECT COUNT(*) AS n FROM documents WHERE registered_by = ? AND is_withdrawn = 0",
    )
    .get(actor.id)!.n;

  const cutoff = Date.now() - 15 * 60 * 1000;
  const sessionRows = db
    .query<{ last_activity_at_utc: string }, [number]>(
      "SELECT last_activity_at_utc FROM sessions WHERE user_id = ?",
    )
    .all(actor.id);
  const activeSessions = sessionRows.filter((r) => parseUtc(r.last_activity_at_utc) > cutoff).length;

  const recentActivity = db
    .query<{ id: number; action_type: string; event_at_utc: string; ip: string | null; success: number }, [number]>(
      `SELECT id, action_type, event_at_utc, ip, success
         FROM audit_trail
        WHERE user_id = ?
          AND action_type IN ('LOGIN','LOGOUT','PASSWORD_CHANGE','PROFILE_UPDATE','AVATAR_UPDATE','AVATAR_REMOVE','SESSIONS_REVOKE','ACCOUNT_SIGNUP')
        ORDER BY id DESC
        LIMIT 5`,
    )
    .all(actor.id);

  return {
    pending_office: pendingOffice,
    registered_docs: registeredDocs,
    active_sessions: activeSessions,
    recent_activity: recentActivity,
  };
}

/** Destroy every active session for this user except the current browser session. */
export function revokeOtherSessions(
  db: Database,
  actor: SessionUser,
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
): { ok: true; revoked: number } {
  const currentId = sessionIdOf(ctx.token);
  const res = currentId
    ? db.query("DELETE FROM sessions WHERE user_id = ? AND id <> ?").run(actor.id, currentId)
    : db.query("DELETE FROM sessions WHERE user_id = ?").run(actor.id);
  const revoked = Number(res.changes ?? 0);

  appendAudit(db, {
    session_id: currentId,
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "SESSIONS_REVOKE",
    entity: "sessions",
    entity_id: actor.id,
    new: { revoked },
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return { ok: true, revoked };
}

/** Reference data an IT officer maintains (FR-ADM-02). */
export function referenceData(db: Database) {
  return {
    offices: db
      .query<Record<string, string | number | null>, []>(
        "SELECT id, name, code, level, is_active FROM offices ORDER BY level, name",
      )
      .all(),
    types: db
      .query<Record<string, string | number | null>, []>(
        "SELECT id, type_code, name, prefix, is_coa, is_active, sort_order FROM document_types ORDER BY sort_order",
      )
      .all(),
    sequences: db
      .query<Record<string, string | number | null>, []>(
        `SELECT type_code, yr, last_number FROM document_sequences ORDER BY type_code, yr`,
      )
      .all(),
    statuses: db
      .query<Record<string, string | number | null>, []>(
        "SELECT code, name, rollup_bucket FROM document_statuses ORDER BY sort_order",
      )
      .all(),
    // The officers a routing form may name. Only R3 and R4 are answerable roles, so only they
    // are offered; handing the form a full staff list would let it propose a choice the server
    // refuses anyway.
    officers: db
      .query<Record<string, string | number | null>, []>(
        `SELECT id, full_name, office_id, role FROM users
          WHERE is_active = 1 AND role IN ('R3','R4') ORDER BY office_id, full_name`,
      )
      .all(),
  };
}

export function createType(
  db: Database,
  actor: SessionUser,
  input: { name: string; prefix: string; is_coa?: boolean },
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
) {
  const name = input.name?.trim() ?? "";
  const prefix = input.prefix?.trim().toUpperCase() ?? "";
  if (name.length === 0) throw new AdminReject(422, "A document type needs a name.");
  if (!/^[A-Z]{2,4}$/.test(prefix)) {
    throw new AdminReject(422, "Prefix must be 2 to 4 uppercase letters to match the code grammar.");
  }

  let id = 0;
  try {
    const nextOrder = (
      db.query<{ m: number }, []>("SELECT COALESCE(MAX(sort_order), 0) + 1 AS m FROM document_types").get()!
    ).m;
    id = (
      db
        .query<{ id: number }, [string, string, string, number, number]>(
          `INSERT INTO document_types (type_code, name, prefix, is_coa, sort_order)
           VALUES (?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(prefix, name, prefix, input.is_coa ? 1 : 0, nextOrder)!
    ).id;
  } catch (e) {
    if (String(e).includes("UNIQUE")) {
      throw new AdminReject(409, `The type code "${prefix}" already exists.`);
    }
    throw e;
  }

  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "TYPE_CREATE",
    entity: "document_types",
    entity_id: id,
    new: { type_code: prefix, name, prefix, is_coa: Boolean(input.is_coa) },
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return db.query<Record<string, unknown>, [number]>("SELECT * FROM document_types WHERE id = ?").get(id)!;
}

export function setType(
  db: Database,
  actor: SessionUser,
  id: number,
  patch: { name?: string; is_coa?: boolean; is_active?: boolean },
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
) {
  const before = db.query<Record<string, unknown>, [number]>("SELECT * FROM document_types WHERE id = ?").get(id);
  if (!before) throw new AdminReject(404, "No such document type.");
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (patch.name !== undefined) {
    const clean = patch.name.trim();
    if (!clean) throw new AdminReject(422, "A document type name cannot be blank.");
    sets.push("name = ?");
    params.push(clean);
  }
  if (patch.is_coa !== undefined) {
    sets.push("is_coa = ?");
    params.push(patch.is_coa ? 1 : 0);
  }
  if (patch.is_active !== undefined) {
    sets.push("is_active = ?");
    params.push(patch.is_active ? 1 : 0);
  }
  if (!sets.length) throw new AdminReject(400, "Nothing to change.");
  db.query(`UPDATE document_types SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
  appendAudit(db, {
    session_id: sessionIdOf(ctx.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "TYPE_UPDATE",
    entity: "document_types",
    entity_id: id,
    old: before,
    new: patch,
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });
  return db.query<Record<string, unknown>, [number]>("SELECT * FROM document_types WHERE id = ?").get(id);
}

/**
 * Create or edit an office (FR-ADM-02). Renaming one is the case §7.5 warns about: sender and
 * recipient names are denormalised into `documents.tags_text`, so a rename recomputes that
 * column for every affected document in the same transaction. Otherwise the search index keeps
 * publishing the old name and a search for the new one misses documents that mention it.
 */
export function saveOffice(
  db: Database,
  actor: SessionUser,
  id: number | null,
  input: { name: string; code: string; level: string; is_active?: boolean },
  ctx: { ip: string | null; user_agent: string | null; token: string | undefined },
) {
  const name = input.name?.trim() ?? "";
  const code = input.code?.trim().toUpperCase() ?? "";
  if (name.length === 0 || code.length === 0) {
    throw new AdminReject(422, "An office needs both a name and a short code.");
  }
  if (!["municipal", "provincial", "ministry"].includes(input.level)) {
    throw new AdminReject(422, "Level must be municipal, provincial or ministry.");
  }

  db.exec("BEGIN IMMEDIATE");
  let renamed = false;
  let beforeRow: { name: string; code: string; level: string; is_active: number } | undefined;
  let nextActive = input.is_active === false ? 0 : 1;
  try {
    if (id == null) {
      const row = db
        .query<{ id: number }, [string, string, string]>(
          `INSERT INTO offices (name, code, level, is_active) VALUES (?, ?, ?, 1) RETURNING id`,
        )
        .get(name, code, input.level)!;
      id = row.id;
    } else {
      beforeRow = db
        .query<{ name: string; code: string; level: string; is_active: number }, [number]>(
          "SELECT name, code, level, is_active FROM offices WHERE id = ?",
        )
        .get(id) ?? undefined;
      if (!beforeRow) throw new AdminReject(404, "No such office.");
      renamed = beforeRow.name !== name;
      nextActive = input.is_active === undefined ? beforeRow.is_active : (input.is_active ? 1 : 0);
      db.query("UPDATE offices SET name = ?, code = ?, level = ?, is_active = ? WHERE id = ?").run(
        name,
        code,
        input.level,
        nextActive,
        id,
      );
    }

    if (renamed) {
      // A rebuild alone would NOT fix this, and the first version of this code got it wrong:
      // `rebuild` re-reads documents.tags_text, which still contains the old name, so it
      // republishes the stale text. The denormalised column itself has to be recomputed for
      // the rows that mention this office (§7.5), which is what retagDocumentsOfOffice does.
      // The AFTER UPDATE trigger then reindexes exactly those rows.
      retagDocumentsOfOffice(db, id);
    }

    appendAudit(db, {
      session_id: sessionIdOf(ctx.token),
      user_id: actor.id,
      role_snapshot: actor.role,
      action_type: "OFFICE_SAVE",
      entity: "offices",
      entity_id: id,
      old: beforeRow,
      new: { name, code, level: input.level, is_active: nextActive === 1 },
      ip: ctx.ip,
      user_agent: ctx.user_agent,
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    if (e instanceof AdminReject) throw e;
    if (String(e).includes("UNIQUE")) {
      throw new AdminReject(409, `The code "${code}" already belongs to another office.`);
    }
    throw e;
  }

  return db.query<Record<string, unknown>, [number]>("SELECT * FROM offices WHERE id = ?").get(id)!;
}

/** Audit view with filters, no edit or delete path anywhere (FR-ADM-03, FR-AUD-02). */
export function queryAudit(
  db: Database,
  f: { doc_code?: string; user_id?: number; action?: string; from?: string; to?: string; limit?: number; offset?: number },
) {
  const where: string[] = ["1=1"];
  const params: (string | number)[] = [];
  if (f.doc_code?.trim()) {
    where.push("a.doc_code = ?");
    params.push(f.doc_code.trim().toUpperCase());
  }
  if (f.user_id) {
    where.push("a.user_id = ?");
    params.push(f.user_id);
  }
  if (f.action) {
    where.push("a.action_type = ?");
    params.push(f.action);
  }
  // The date inputs send bare YYYY-MM-DD and the trail is displayed in Manila wall-clock
  // (S-14 shows manilaStamp), so a chosen day must bound that day in Manila, not in UTC:
  // between Manila midnight and 08:00 the UTC date is still yesterday and a UTC-day or
  // bare-string boundary would exclude the rows the screen shows as "today". Manila has no
  // DST, so a day is exactly 24h and its UTC start is the date at 00:00+08:00.
  const isBareDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const fromBoundary = f.from && isBareDate(f.from)
    ? new Date(`${f.from}T00:00:00+08:00`).toISOString()
    : f.from;
  const toBoundary = f.to && isBareDate(f.to)
    ? new Date(new Date(`${f.to}T00:00:00+08:00`).getTime() + 24 * 60 * 60 * 1000).toISOString()
    : f.to;

  if (fromBoundary) {
    where.push("a.event_at_utc >= ?");
    params.push(fromBoundary);
  }
  if (toBoundary) {
    // Exclusive of the next day's start, so "to" includes the whole chosen day rather than
    // stopping at its midnight, which a bare-string comparison would do.
    where.push("a.event_at_utc < ?");
    params.push(toBoundary);
  }
  // Same guard as the document list: a NaN limit errors in SQLite and a negative one
  // disables the cap instead of capping it.
  const requested = Number.isFinite(f.limit) ? Number(f.limit) : 100;
  const limit = Math.min(Math.max(requested, 1), 500);
  const offset = Math.max(0, Number.isFinite(f.offset) ? Number(f.offset) : 0);
  return db
    .query<Record<string, string | number | null>, (string | number)[]>(
      `SELECT a.id, a.event_at_utc, a.user_id, u.username, a.role_snapshot, a.action_type,
              a.entity, a.entity_id, a.doc_code, a.ip, a.success,
              substr(a.new_json, 1, 240) AS new_excerpt
         FROM audit_trail a LEFT JOIN users u ON u.id = a.user_id
        WHERE ${where.join(" AND ")}
        ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset);
}

/**
 * Online snapshot with `VACUUM INTO`, never a file copy: copying a WAL database mid-write
 * yields a torn snapshot (§6.3). The destination is required to be a different volume than
 * the database (FR-OPS-02); if the operator has not configured one, this says so instead of
 * quietly writing the backup beside the thing it is meant to protect.
 */
export function snapshot(
  db: Database,
  actor: SessionUser,
  ctx?: { ip: string | null; user_agent: string | null; token: string | undefined },
) {
  const dest = process.env.MAFAR_BACKUP_DIR;
  // The live file path comes from the connection rather than an argument, so a mis-threaded
  // config value cannot make the volume check compare the wrong things.
  const main = (db.query("PRAGMA database_list").all() as { file: string }[]).find((r) => r)?.file ?? "";
  if (!dest) {
    return {
      ok: false as const,
      code: 503 as const,
      message:
        "No backup destination is configured. Set MAFAR_BACKUP_DIR to a path on a different volume than the database (FR-OPS-02, Q-13).",
    };
  }
  const sameVolume = path.parse(path.resolve(dest)).root === path.parse(path.resolve(main)).root;
  const sameDir = path.resolve(dest) === path.dirname(path.resolve(main));
  if (sameDir) {
    return {
      ok: false as const,
      code: 422 as const,
      message: "The backup destination must not be the folder holding the database.",
    };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(dest, `mafar-${stamp}.db`);
  mkdirSync(dest, { recursive: true });
  db.query("VACUUM INTO ?").run(target);
  const bytes = statSync(target).size;

  // Prune snapshots older than 30 days per FR-OPS-02.
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  try {
    for (const f of readdirSync(dest)) {
      if (!f.startsWith("mafar-") || !f.endsWith(".db")) continue;
      const p = path.join(dest, f);
      if (p !== target && statSync(p).mtimeMs < cutoff) unlinkSync(p);
    }
  } catch {
    // Prune failure must not fail a completed backup.
  }

  appendAudit(db, {
    session_id: sessionIdOf(ctx?.token),
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "BACKUP_SNAPSHOT",
    entity: "system",
    entity_id: null,
    new: { file: target, bytes, same_volume: sameVolume },
    ip: ctx?.ip ?? null,
    user_agent: ctx?.user_agent ?? null,
  });

  return { ok: true as const, file: target, bytes, sameVolume };
}

/** The last few snapshots, for the S-11 status panel. */
export function listSnapshots() {
  const dir = process.env.MAFAR_BACKUP_DIR;
  if (!dir) return { configured: false as const, dir: null, files: [] };
  try {
    const files = readdirSync(dir)
      .filter((f) => f.startsWith("mafar-") && f.endsWith(".db"))
      .map((f) => ({ name: f, bytes: statSync(path.join(dir, f)).size }))
      .sort((a, b) => b.name.localeCompare(a.name))
      .slice(0, 30);
    return { configured: true as const, dir, files };
  } catch {
    return { configured: true as const, dir, files: [] };
  }
}

/** A short fingerprint of the live database and attachment volume capacity (FR-OPS-01). */
export function dbFingerprint(db: Database) {
  const counts = {
    documents: (db.query("SELECT COUNT(*) n FROM documents").get() as { n: number }).n,
    audit: (db.query("SELECT COUNT(*) n FROM audit_trail").get() as { n: number }).n,
    users: (db.query("SELECT COUNT(*) n FROM users").get() as { n: number }).n,
  };
  const journal = (db.query("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode;
  const integrity = db.query("PRAGMA integrity_check").get() as { integrity_check: string };
  let disk: { total_bytes: number; free_bytes: number; used_pct: number } | null = null;
  try {
    const st = statfsSync(filesDir());
    const total = st.blocks * st.bsize;
    const free = st.bavail * st.bsize;
    disk = {
      total_bytes: total,
      free_bytes: free,
      used_pct: total > 0 ? Math.round(((total - free) / total) * 100) : 0,
    };
  } catch {
    disk = null;
  }
  return { ...counts, journal, integrity: integrity.integrity_check, disk };
}
