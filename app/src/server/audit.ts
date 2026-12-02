import type { Database } from "bun:sqlite";

export interface AuditEvent {
  session_id: string | null;
  user_id: number | null;
  role_snapshot: string | null;
  action_type: string;
  entity: string;
  entity_id?: string | number | null;
  doc_code?: string | null;
  old?: unknown;
  new?: unknown;
  ip?: string | null;
  user_agent?: string | null;
  success?: boolean;
}

/**
 * Append one audit row (FR-AUD-01). There is deliberately no update or delete path
 * anywhere in this module, because being prunable defeats the trail's purpose
 * (FR-AUD-02, FR-AUD-04).
 */
export function appendAudit(db: Database, e: AuditEvent): void {
  db.query(
    `INSERT INTO audit_trail
       (event_at_utc, session_id, user_id, role_snapshot, action_type, entity,
        entity_id, doc_code, old_json, new_json, ip, user_agent, success)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    new Date().toISOString(),
    e.session_id,
    e.user_id,
    e.role_snapshot,
    e.action_type,
    e.entity,
    e.entity_id == null ? null : String(e.entity_id),
    e.doc_code ?? null,
    e.old === undefined ? null : JSON.stringify(e.old),
    e.new === undefined ? null : JSON.stringify(e.new),
    e.ip ?? null,
    e.user_agent ?? null,
    e.success === false ? 0 : 1,
  );
}
