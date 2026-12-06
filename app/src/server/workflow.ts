import type { Database } from "bun:sqlite";
import type { SessionUser } from "./sessions";
import { appendAudit } from "./audit";
import { notifyOffice, notifyOriginator } from "./notify";
import { notifyExternalMilestone } from "./requests";
import { buildScope, resolveAssignments, retagDocument, RejectRequest } from "./documents";
import { ruleFor, type Action, type Status } from "./policy";

export class TransitionReject extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface TransitionInput {
  action: Action;
  remarks?: string;
  recipient_office_ids?: number[];
  /** One officer named on each action copy, so a single person answers it (§4.4.1). */
  recipient_assignments?: { office_id: number; user_id: number }[];
  /** Offices that receive the paper to know about it and owe no answer (§4.4.1). */
  information_office_ids?: number[];
  endorse_to_office_id?: number;
}

interface DocHead {
  id: number;
  doc_code: string;
  status: Status;
  registered_by: number;
  sender_office_id: number | null;
  title: string;
}

function head(db: Database, code: string, user: SessionUser): DocHead {
  const scope = buildScope(user);
  const row = db
    .query<DocHead | null, (string | number)[]>(
      `SELECT d.id, d.doc_code, ds.code AS status, d.registered_by, d.sender_office_id, d.title,
              d.is_withdrawn
         FROM documents d JOIN document_statuses ds ON ds.id = d.status_id
        WHERE d.doc_code = ? AND ${scope.clause}`,
    )
    .get(code, ...scope.params);
  if (!row) throw new TransitionReject(404, `No document ${code} is visible to you.`);
  if ((row as DocHead & { is_withdrawn: number }).is_withdrawn) {
    throw new TransitionReject(409, `${code} is withdrawn and cannot be transited (FR-DOC-07).`);
  }
  return row;
}

/**
 * Route and endorse targets must be real, open offices (FR-DOC-04). Before this check a made-up
 * id reached the foreign key inside the transaction and the client got a 500 with a SQLite
 * message instead of a 422 it can show, which is the failure FR-WF-07 exists to prevent. The
 * names come back resolved so the notify loop below does not re-query per office.
 */
function openOffices(db: Database, ids: number[], what: string): Map<number, string> {
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .query<{ id: number; name: string }, number[]>(
      `SELECT id, name FROM offices WHERE id IN (${placeholders}) AND is_active = 1`,
    )
    .all(...ids);
  if (rows.length !== ids.length) {
    throw new TransitionReject(
      422,
      `Every ${what} has to be an open office in the directory (FR-DOC-04). A closed or unknown office is refused.`,
    );
  }
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * The same officer check the registration path runs, translated into the status the transition
 * route already speaks. Two doors into one state must refuse with the same words, and a
 * RejectRequest escaping here would surface as a 500 instead of the 422 the form can show.
 */
function namedOfficers(
  db: Database,
  officeIds: number[],
  assignments: { office_id: number; user_id: number }[] | undefined,
): Map<number, number> {
  try {
    return resolveAssignments(db, officeIds, assignments ?? []);
  } catch (e) {
    if (e instanceof RejectRequest) {
      throw new TransitionReject(422, e.fields[0]?.message ?? "The officer named on this copy is not valid.");
    }
    throw e;
  }
}

/**
 * Apply one workflow transition (FR-WF-01 to 07, UC-02, §4.4.1). Everything happens in one
 * IMMEDIATE transaction: the status write, the routing log, the recipient obligation, the
 * notifications and the audit row. A rejected transition writes nothing at all, so there is
 * no half-applied state to explain (SRS §6.3).
 */
export function applyTransition(
  db: Database,
  user: SessionUser,
  code: string,
  input: TransitionInput,
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): { doc_code: string; from: Status; to: Status } {
  const doc = head(db, code, user);
  const rule = ruleFor(user.role, doc.status, input.action);
  if (!rule) {
    // The matrix is exhaustive: an absent row is forbidden, and the message names what is
    // actually possible so a records officer is not left guessing (FR-WF-03, §6.4).
    throw new TransitionReject(
      403,
      `${user.role} cannot ${input.action} a document that is ${doc.status}.`,
    );
  }

  const reason = input.remarks?.trim() ?? "";
  if (rule.requires.includes("reason") && reason.length === 0) {
    throw new TransitionReject(422, `${rule.label} requires a written reason (FR-WF-04).`);
  }

  let recipients: number[] = [];
  let information: number[] = [];
  let assigned = new Map<number, number>();
  let routedNames = new Map<number, string>();
  let informedNames = new Map<number, string>();
  if (rule.requires.includes("recipients")) {
    const existing = db
      .query<{ id: number }, [number]>("SELECT id FROM document_recipients WHERE document_id = ?")
      .all(doc.id);
    const clean = (ids?: number[]) => [...new Set((ids ?? []).filter((n) => Number.isInteger(n) && n > 0))];
    const supplied = clean(input.recipient_office_ids);
    // An office named in both lists gets the higher obligation, so one office can never hold
    // two contradictory kinds of copy on the same document.
    const infoSupplied = clean(input.information_office_ids).filter((id) => !supplied.includes(id));
    if (existing.length === 0 && supplied.length === 0 && infoSupplied.length === 0) {
      throw new TransitionReject(422, "At least one recipient office is required (FR-WF-01).");
    }
    recipients = supplied;
    information = infoSupplied;
    routedNames = openOffices(db, recipients, "recipient office");
    informedNames = openOffices(db, information, "information copy");
    assigned = namedOfficers(db, recipients, input.recipient_assignments);
  }

  // A re-route after a return may put a different name on the same copies. That is the only way
  // forward when the officer who was named is away, and it keeps the change on the desk's side
  // of the counter rather than letting anyone in the office answer for the missing one.
  if (rule.action === "resubmit" && (input.recipient_assignments?.length ?? 0) > 0) {
    const held = db
      .query<{ office_id: number }, [number]>(
        `SELECT office_id FROM document_recipients
          WHERE document_id = ? AND action_state <> 'information'`,
      )
      .all(doc.id)
      .map((r) => r.office_id);
    assigned = namedOfficers(db, held, input.recipient_assignments);
  }

  let endorseTo: number | null = null;
  let endorsedName = "";
  if (rule.requires.includes("endorse_to")) {
    endorseTo = input.endorse_to_office_id ?? null;
    if (endorseTo == null || !Number.isInteger(endorseTo) || endorseTo <= 0) {
      throw new TransitionReject(422, "Endorsing needs the office you are endorsing it to.");
    }
    if (endorseTo === user.office_id) {
      throw new TransitionReject(422, "An office cannot endorse a document to itself.");
    }
    endorsedName = openOffices(db, [endorseTo], "endorsement target").get(endorseTo) ?? "";
  }

  // One signature cannot appear twice on one document. The officer named to answer a copy has
  // already put their name on it, so they are not also the person who endorses or decides it.
  //
  // Not reachable by choosing a role: an action copy can only be named to an R3 or an R4, and
  // endorsing or deciding needs an R5 or an R6. The door left open is a role change after the
  // assignment, so an officer who answers and is then promoted does not become both halves. A
  // repeat endorsement by the same Provincial Head still works, because the row that records
  // their endorsement belongs to their office and is not assigned to them personally.
  if (rule.action === "approve" || rule.action === "disapprove" || rule.action === "endorse") {
    const alreadyAnswered = db
      .query<{ n: number }, [number, number, number]>(
        `SELECT COUNT(*) AS n FROM document_recipients
          WHERE document_id = ? AND assigned_to_user_id = ? AND acted_by_user_id = ?`,
      )
      .get(doc.id, user.id, user.id)!.n;
    if (alreadyAnswered > 0) {
      throw new TransitionReject(
        403,
        "You answered this document as the officer it was named to, so you cannot decide it as well.",
      );
    }
  }

  const now = new Date().toISOString();

  db.exec("BEGIN IMMEDIATE");
  try {
    const statusId = (
      db.query<{ id: number }, [string]>("SELECT id FROM document_statuses WHERE code = ?").get(rule.to)!
    ).id;
    db.query("UPDATE documents SET status_id = ? WHERE id = ?").run(statusId, doc.id);

    // One office gets its own column in the log; more than one is written into the remarks,
    // including the ones merely told, so the history names every desk the step reached.
    const onlyOffice =
      recipients.length + information.length === 1 ? (recipients[0] ?? information[0] ?? null) : null;
    const logToOffice = endorseTo ?? (rule.action === "route" ? onlyOffice : null);
    const distribution = [
      ...[...routedNames.values()],
      ...[...informedNames.values()].map((n) => `${n} for information`),
    ];
    const logRemarks =
      reason ||
      (rule.action === "route" && distribution.length > 1
        ? `Routed to ${distribution.join(", ")}`
        : null);

    db.query(
      `INSERT INTO routing_logs
         (document_id, from_status, to_status, from_office_id, to_office_id, actor_user_id, actor_role, acted_at_utc, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(doc.id, doc.status, rule.to, user.office_id, logToOffice, user.id, user.role, now, logRemarks);

    if (rule.action === "route") {
      for (const officeId of recipients) {
        db.query(
          `INSERT INTO document_recipients (document_id, office_id, action_state, assigned_to_user_id)
           VALUES (?, ?, 'pending', ?)
           ON CONFLICT (document_id, office_id) DO UPDATE SET action_state = 'pending', acted_at_utc = NULL,
             acted_by_user_id = NULL, remarks = NULL, assigned_to_user_id = excluded.assigned_to_user_id`,
        ).run(doc.id, officeId, assigned.get(officeId)!);
        notifyOffice(db, officeId, doc.id, `Document ${doc.doc_code} routed to ${routedNames.get(officeId)}`);
      }
      for (const officeId of information) {
        db.query(
          `INSERT INTO document_recipients (document_id, office_id, action_state, remarks)
           VALUES (?, ?, 'information', 'For information only')
           ON CONFLICT (document_id, office_id) DO UPDATE SET action_state = 'information',
             acted_at_utc = NULL, acted_by_user_id = NULL, remarks = 'For information only'`,
        ).run(doc.id, officeId);
        notifyOffice(
          db,
          officeId,
          doc.id,
          `Document ${doc.doc_code} sent to ${informedNames.get(officeId)} for information`,
        );
      }
      // The recipient names live inside the search text (§7.5), so routing one that was not
      // already on the document has to recompute it. Without this a document routed after
      // registration cannot be found by the office it was routed to (FR-SRCH-01).
      if (recipients.length > 0 || information.length > 0) retagDocument(db, doc.id);
    }

    if (rule.action === "resubmit") {
      // A returned document goes back to the offices that already held it (§4.4.1), but only
      // the ones asked to act. Re-opening an information copy as an action copy would invent an
      // obligation nobody routed, and it would start showing answer buttons on a circular.
      const holders = db
        .query<{ office_id: number }, [number]>(
          "SELECT office_id FROM document_recipients WHERE document_id = ? AND action_state <> 'information'",
        )
        .all(doc.id);
      db.query(
        "UPDATE document_recipients SET action_state = 'pending', acted_at_utc = NULL, acted_by_user_id = NULL, remarks = NULL WHERE document_id = ? AND action_state <> 'information'",
      ).run(doc.id);
      for (const [officeId, userId] of assigned) {
        db.query(
          "UPDATE document_recipients SET assigned_to_user_id = ? WHERE document_id = ? AND office_id = ?",
        ).run(userId, doc.id, officeId);
      }
      for (const h of holders) {
        notifyOffice(db, h.office_id, doc.id, `Document ${doc.doc_code} has been re-routed to you`);
      }
    }

    if (rule.action === "endorse") {
      if (user.office_id != null) {
        db.query(
          `UPDATE document_recipients SET action_state = 'acted', acted_at_utc = ?, acted_by_user_id = ?, remarks = ?
            WHERE document_id = ? AND office_id = ?`,
        ).run(now, user.id, reason || null, doc.id, user.office_id);
      }
      db.query(
        `INSERT INTO document_recipients (document_id, office_id, action_state) VALUES (?, ?, 'pending')
         ON CONFLICT (document_id, office_id) DO UPDATE SET action_state = 'pending', acted_at_utc = NULL,
           acted_by_user_id = NULL, remarks = NULL`,
      ).run(doc.id, endorseTo!);
      retagDocument(db, doc.id);
      notifyOffice(db, endorseTo!, doc.id, `Document ${doc.doc_code} endorsed to ${endorsedName}`);
      notifyOriginator(db, doc.id, "endorsed", `Document ${doc.doc_code} was endorsed to ${endorsedName}`);
    }

    if (rule.action === "return") {
      if (user.office_id != null) {
        db.query(
          `UPDATE document_recipients SET action_state = 'returned', acted_at_utc = ?, acted_by_user_id = ?, remarks = ?
            WHERE document_id = ? AND office_id = ?`,
        ).run(now, user.id, reason, doc.id, user.office_id);
      }
      notifyOriginator(
        db,
        doc.id,
        "returned",
        `Document ${doc.doc_code} was returned: ${reason}`,
      );
    }

    if (rule.action === "approve" || rule.action === "disapprove") {
      // The chain decision closes every office's obligation to act (FR-WF-05, §7.4: the two
      // fields stay separate facts, but a decided document is no longer owed by anyone).
      db.query(
        `UPDATE document_recipients SET action_state = 'acted', acted_at_utc = ?, acted_by_user_id = ?
          WHERE document_id = ? AND action_state = 'pending'`,
      ).run(now, user.id, doc.id);
      notifyOriginator(
        db,
        doc.id,
        rule.action === "approve" ? "approved" : "disapproved",
        rule.action === "approve"
          ? `Document ${doc.doc_code} was approved`
          : `Document ${doc.doc_code} was disapproved: ${reason}`,
      );
    }

    if (rule.action === "release" || rule.action === "close" || rule.action === "archive" || rule.action === "cancel") {
      notifyOriginator(
        db,
        doc.id,
        rule.to,
        `Document ${doc.doc_code} is now ${rule.to}${reason ? `: ${reason}` : ""}`,
      );
    }

    appendAudit(db, {
      ...ctx,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "DOCUMENT_TRANSITION",
      entity: "documents",
      entity_id: doc.id,
      doc_code: doc.doc_code,
      old: { status: doc.status },
      new: { status: rule.to, action: rule.action, remarks: reason || null },
    });

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    if (e instanceof TransitionReject) throw e;
    throw e;
  }

  notifyExternalMilestone(
    db,
    doc.id,
    rule.to,
    rule.action === "disapprove" || rule.action === "cancel" ? reason : undefined,
  );

  return { doc_code: doc.doc_code, from: doc.status, to: rule.to };
}

export type RecipientResponse = "acted" | "noted" | "returned";

/**
 * Record an assigned holder office's response (`acted`, `noted`, or `returned`) without
 * altering the chain-level rules in `policy.ts` (§7.4, FR-WF-05). Returning transitions the
 * document back to `returned` so the Record Officer can revise and re-route it.
 */
export function respondAsRecipient(
  db: Database,
  user: SessionUser,
  code: string,
  input: { response: RecipientResponse; remarks?: string },
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): { doc_code: string; action_state: RecipientResponse; status: Status } {
  const doc = head(db, code, user);
  if (doc.status !== "pending" && doc.status !== "endorsed") {
    throw new TransitionReject(409, `${code} is ${doc.status} and no longer awaits office action.`);
  }
  if (user.office_id == null) {
    throw new TransitionReject(403, "Your account is not assigned to an office.");
  }

  // An action copy belongs to the one officer named on it. The records desk is never nameable,
  // so it is refused here too rather than being allowed to reach the button and fail there.
  const holder = db
    .query<{ action_state: string; assigned_to_user_id: number | null }, [number, number]>(
      "SELECT action_state, assigned_to_user_id FROM document_recipients WHERE document_id = ? AND office_id = ?",
    )
    .get(doc.id, user.office_id);
  if (!holder || holder.action_state !== "pending") {
    throw new TransitionReject(403, "Your office does not owe action on this document.");
  }
  if (holder.assigned_to_user_id != null && holder.assigned_to_user_id !== user.id) {
    const named = db
      .query<{ full_name: string } | null, [number]>("SELECT full_name FROM users WHERE id = ?")
      .get(holder.assigned_to_user_id);
    throw new TransitionReject(
      403,
      `This copy is answered by ${named?.full_name ?? "one named officer"}, not by your account.`,
    );
  }
  if (holder.assigned_to_user_id == null && user.role === "R1") {
    throw new TransitionReject(
      403,
      "The records desk logs and routes documents. The office holding the copy has to answer it.",
    );
  }

  const reason = input.remarks?.trim() ?? "";
  if (input.response === "returned" && reason.length === 0) {
    throw new TransitionReject(422, "Returning requires a written reason (FR-WF-04).");
  }

  const now = new Date().toISOString();
  let nextStatus: Status = doc.status;

  db.exec("BEGIN IMMEDIATE");
  try {
    const recipient = db
      .query<{ id: number; action_state: string }, [number, number]>(
        "SELECT id, action_state FROM document_recipients WHERE document_id = ? AND office_id = ?",
      )
      .get(doc.id, user.office_id);
    if (!recipient || recipient.action_state !== "pending") {
      throw new TransitionReject(403, "Your office does not owe action on this document.");
    }

    db.query(
      `UPDATE document_recipients
          SET action_state = ?, acted_at_utc = ?, acted_by_user_id = ?, remarks = ?
        WHERE id = ?`,
    ).run(input.response, now, user.id, reason || null, recipient.id);

    if (input.response === "returned") {
      nextStatus = "returned";
      const statusId = (
        db.query<{ id: number }, []>("SELECT id FROM document_statuses WHERE code = 'returned'").get()!
      ).id;
      db.query("UPDATE documents SET status_id = ? WHERE id = ?").run(statusId, doc.id);
      db.query(
        `INSERT INTO routing_logs
           (document_id, from_status, to_status, from_office_id, to_office_id, actor_user_id, actor_role, acted_at_utc, remarks)
         VALUES (?, ?, 'returned', ?, NULL, ?, ?, ?, ?)`,
      ).run(doc.id, doc.status, user.office_id, user.id, user.role, now, reason);
      notifyOriginator(db, doc.id, "returned", `Document ${doc.doc_code} was returned: ${reason}`);
      appendAudit(db, {
        ...ctx,
        user_id: user.id,
        role_snapshot: user.role,
        action_type: "DOCUMENT_TRANSITION",
        entity: "documents",
        entity_id: doc.id,
        doc_code: doc.doc_code,
        old: { status: doc.status },
        new: { status: "returned", action: "return", remarks: reason },
      });
    } else {
      const label = input.response === "acted" ? "Acted" : "Noted";
      const logRemarks = reason ? `${label}: ${reason}` : label;
      db.query(
        `INSERT INTO routing_logs
           (document_id, from_status, to_status, from_office_id, to_office_id, actor_user_id, actor_role, acted_at_utc, remarks)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
      ).run(doc.id, doc.status, doc.status, user.office_id, user.id, user.role, now, logRemarks);
      notifyOriginator(
        db,
        doc.id,
        input.response,
        `Document ${doc.doc_code} was marked ${input.response}${reason ? `: ${reason}` : ""}`,
      );
      appendAudit(db, {
        ...ctx,
        user_id: user.id,
        role_snapshot: user.role,
        action_type: "RECIPIENT_RESPONSE",
        entity: "document_recipients",
        entity_id: recipient.id,
        doc_code: doc.doc_code,
        old: { action_state: "pending" },
        new: { action_state: input.response, office_id: user.office_id, remarks: reason || null },
      });
    }

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  return { doc_code: doc.doc_code, action_state: input.response, status: nextStatus };
}

/**
 * Metadata edit by the originating Record Officer while the document is still Logged
 * (FR-DOC-06). Before and after values go to the audit trail.
 */
export function editMetadata(
  db: Database,
  user: SessionUser,
  code: string,
  patch: { title?: string; description?: string; priority?: string; due_date?: string | null; classification?: string },
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): { doc_code: string } {
  const doc = head(db, code, user);
  if (doc.status !== "logged") {
    throw new TransitionReject(409, "Only a Logged document can be edited; it has already been routed (FR-DOC-06).");
  }
  if (doc.registered_by !== user.id) {
    throw new TransitionReject(403, "Only the officer who registered this document may edit it (FR-DOC-06).");
  }

  const before = db.query<Record<string, unknown>, [number]>("SELECT * FROM documents WHERE id = ?").get(doc.id)!;
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    sets.push(`${k} = ?`);
    params.push(v);
  }
  if (sets.length === 0) throw new TransitionReject(400, "Nothing to change.");

  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.query(`UPDATE documents SET ${sets.join(", ")} WHERE id = ?`).run(...params, doc.id);
    appendAudit(db, {
      ...ctx,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "DOCUMENT_EDIT",
      entity: "documents",
      entity_id: doc.id,
      doc_code: doc.doc_code,
      old: before,
      new: { ...patch, edited_at_utc: now },
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { doc_code: doc.doc_code };
}

/**
 * Withdraw, never delete (FR-DOC-07). The code is permanently retired because it may already
 * be printed on a physical label, and the flag is visible only to IT Personnel and the
 * Director, so an ordinary search does not show half the ministry's records as missing.
 */
export function withdrawDocument(
  db: Database,
  user: SessionUser,
  code: string,
  reason: string,
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): { doc_code: string } {
  if (!["R2", "R6"].includes(user.role)) {
    throw new TransitionReject(403, "Only IT Personnel and the Director may withdraw a document (FR-DOC-07).");
  }
  if (reason.trim().length === 0) {
    throw new TransitionReject(422, "A withdrawal reason is required (FR-DOC-07).");
  }
  const doc = head(db, code, user);

  db.exec("BEGIN IMMEDIATE");
  try {
    db.query(
      `UPDATE documents SET is_withdrawn = 1, withdrawn_reason = ?, withdrawn_at_utc = ? WHERE id = ?`,
    ).run(reason.trim(), new Date().toISOString(), doc.id);
    appendAudit(db, {
      ...ctx,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "DOCUMENT_WITHDRAW",
      entity: "documents",
      entity_id: doc.id,
      doc_code: doc.doc_code,
      new: { withdrawn_reason: reason.trim() },
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { doc_code: doc.doc_code };
}
