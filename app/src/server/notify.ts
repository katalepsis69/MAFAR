import type { Database } from "bun:sqlite";
import { appendAudit } from "./audit";

/** One holder office's active users, notified (FR-NOT-01, [A9]). */
export function notifyOffice(
  db: Database,
  officeId: number,
  documentId: number,
  message: string,
  type: "routed" | "overdue" | "due_soon" = "routed",
): number {
  const r = db
    .query(
      `INSERT INTO notifications (user_id, document_id, type, message, created_at_utc)
       SELECT u.id, ?, ?, ?, ? FROM users u
        WHERE u.office_id = ? AND u.is_active = 1`,
    )
    .run(documentId, type, message, new Date().toISOString(), officeId);
  const changes = Number(r.changes);
  if (changes > 0) {
    const doc = db.query<{ doc_code: string }, [number]>("SELECT doc_code FROM documents WHERE id = ?").get(documentId);
    appendAudit(db, {
      session_id: null,
      user_id: null,
      role_snapshot: null,
      action_type: "NOTIFICATION_SEND",
      entity: "notifications",
      entity_id: documentId,
      doc_code: doc?.doc_code ?? null,
      new: { office_id: officeId, type, recipients_notified: changes },
    });
  }
  return changes;
}

/** Notify the Record Officer who registered the document (FR-NOT-03). */
export function notifyOriginator(
  db: Database,
  documentId: number,
  type: string,
  message: string,
): void {
  const r = db.query(
    `INSERT INTO notifications (user_id, document_id, type, message, created_at_utc)
     SELECT d.registered_by, ?, ?, ?, ? FROM documents d WHERE d.id = ?`,
  ).run(documentId, type, message, new Date().toISOString(), documentId);
  if (Number(r.changes) > 0) {
    const doc = db.query<{ doc_code: string }, [number]>("SELECT doc_code FROM documents WHERE id = ?").get(documentId);
    appendAudit(db, {
      session_id: null,
      user_id: null,
      role_snapshot: null,
      action_type: "NOTIFICATION_SEND",
      entity: "notifications",
      entity_id: documentId,
      doc_code: doc?.doc_code ?? null,
      new: { target: "originator", type },
    });
  }
}

export interface SweepResult {
  windowStart: string;
  windowEnd: string;
  notified: number;
  /** Already past its Manila due date. */
  overdue: number;

  /** Falls due tomorrow, the advance notice FR-NOT-02 asks for. */
  advance: number;
}

/**
 * The alert sweep (FR-NOT-02, FR-NOT-07). Two selections, both bounded: the documents due
 * tomorrow, which is the advance notice FR-NOT-02 asks for, and the documents already past
 * their due date inside a lookback window, which is the overdue alert. Computed in
 * Asia/Manila, because the ministry's deadline boundary is not UTC.
 *
 * It is bounded on purpose: at 500,000 documents the unbounded form returned all 125,001
 * pending rows on every tick (§6.1), which is a shape defect rather than a slow query. The
 * lookback (default 30 days) keeps the scan indexed by `idx_doc_due` while still catching a
 * document nobody alerted because the server was down the week it fell due.
 *
 * Idempotent: a candidate already notified for that office today is skipped, so a restart or
 * a duplicate tick cannot spam the office (FR-NOT-07).
 */
export function runSweep(db: Database, now = new Date()): SweepResult {
  const manila = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const manilaToday = manila(now);
  const tomorrow = manila(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  const rawLookback = Number(process.env.MAFAR_SWEEP_LOOKBACK_DAYS ?? 30);
  const lookbackDays = Math.max(1, Number.isFinite(rawLookback) ? rawLookback : 30);
  const oldest = manila(new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000));

  const windowStart = now.toISOString();
  const candidates = db
    .query<{ id: number; doc_code: string; office_id: number; due_date: string }, [string, string, string, string]>(
      `SELECT d.id, d.doc_code, dr.office_id, d.due_date
         FROM documents d
         JOIN document_statuses ds ON ds.id = d.status_id
         JOIN document_recipients dr ON dr.document_id = d.id
        WHERE d.is_withdrawn = 0
          AND ds.rollup_bucket = 'pending'
          AND dr.action_state = 'pending'
          AND d.due_date IS NOT NULL
          AND (d.due_date = ? OR (d.due_date < ? AND d.due_date >= ?))
          -- The guard is per sweep alert and per day. It deliberately ignores the routing
          -- notification written when the document was registered: matching on any
          -- notification made a freshly routed document impossible to ever alert as overdue.
          -- The bound is Manila midnight expressed in UTC, not a UTC date string:
          -- created_at_utc is UTC and the day is Manila's, so between Manila midnight and
          -- 08:00 the two dates differ and a date-string comparison never matches, which
          -- re-alerted the office on every tick.
          AND NOT EXISTS (
            SELECT 1 FROM notifications n
             WHERE n.document_id = d.id
               AND n.type IN ('overdue', 'due_soon')
               AND n.user_id IN (SELECT id FROM users WHERE office_id = dr.office_id)
               AND n.created_at_utc >= ?
          )`,
    )
    .all(tomorrow, manilaToday, oldest, new Date(`${manilaToday}T00:00:00+08:00`).toISOString());

  let notified = 0;
  let overdue = 0;
  let advance = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const c of candidates) {
      // Two branches, matching the two selections the query can return. A document falling due
      // today is in neither on purpose: calling it overdue would alert a day early, which is
      // the exact defect class this boundary exists to avoid, and its advance notice went out
      // on the previous tick.
      const isOverdue = c.due_date < manilaToday;
      if (isOverdue) overdue++;
      else advance++;
      const message = isOverdue
        ? `Document ${c.doc_code} is overdue (due ${c.due_date}).`
        : `Document ${c.doc_code} is due tomorrow (${c.due_date}).`;
      if (notifyOffice(db, c.office_id, c.id, message, isOverdue ? "overdue" : "due_soon") > 0) notified++;
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  return { windowStart, windowEnd: now.toISOString(), notified, overdue, advance };
}

export interface Unread {
  count: number;
  items: { id: number; message: string; type: string; doc_code: string | null; created_at_utc: string }[];
}

/** The bell and the poll route (FR-NOT-06). The poll must not extend the idle deadline,
 *  which is enforced by the route list in app.ts, not here. */
export function unreadFor(db: Database, userId: number, limit = 20): Unread {
  const count = (
    db.query<{ n: number }, [number]>(
      "SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at_utc IS NULL",
    ).get(userId) ?? { n: 0 }
  ).n;

  const items = db
    .query<Unread["items"][number], [number, number]>(
      `SELECT n.id, n.message, n.type, d.doc_code, n.created_at_utc
         FROM notifications n LEFT JOIN documents d ON d.id = n.document_id
        WHERE n.user_id = ? AND n.read_at_utc IS NULL
        ORDER BY n.id DESC LIMIT ?`,
    )
    .all(userId, limit);

  return { count, items };
}

/** Mark read on open (FR-NOT-06). */
export function markRead(db: Database, userId: number, id: number | "all"): number {
  const r =
    id === "all"
      ? db
          .query("UPDATE notifications SET read_at_utc = ? WHERE user_id = ? AND read_at_utc IS NULL")
          .run(new Date().toISOString(), userId)
      : db
          .query(
            "UPDATE notifications SET read_at_utc = ? WHERE user_id = ? AND id = ? AND read_at_utc IS NULL",
          )
          .run(new Date().toISOString(), userId, id);
  return Number(r.changes);
}

/** Retain 90 days (FR-NOT-06). The audit trail is never pruned (FR-AUD-04). */
export function pruneNotifications(db: Database, now = new Date()): number {
  const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const r = db
    .query("DELETE FROM notifications WHERE read_at_utc IS NOT NULL AND created_at_utc < ?")
    .run(cutoff);
  return Number(r.changes);
}
