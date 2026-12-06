import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { SessionUser } from "./sessions";
import { nextSequence } from "./codes";
import { looksLikeCodeStart } from "../shared/grammar";
import { appendAudit } from "./audit";
import { storeFiles, disposeFiles, type StoredFile } from "./files";
import { notifyOffice } from "./notify";
import { linkExternalRequestInTx, notifyExternalMilestone } from "./requests";

// A withdrawn document stays visible only to IT Personnel and the Director (FR-DOC-07).
export const WITHDRAWN_VISIBLE_ROLES = new Set(["R2", "R6"]);

// Scope rule [A1]: these three roles see everything; every other role sees only
// documents addressed to, raised by, or acted on by their own office. One predicate,
// one place (SRS §7.6). R3 sits on the scoped side pending Q-15, because least
// privilege is the branch that cannot leak records while the rule is unconfirmed.
const GLOBAL_ROLES = new Set(["R1", "R2", "R6"]);

export const registrationSchema = z
  .object({
    type_code: z.string().min(1).max(4),
    classification: z.enum(["Public", "Confidential", "Restricted", "For Official Use Only"]),
    priority: z.enum(["Usual", "Urgent", "For Reply"]).default("Usual"),
    direction: z.enum(["incoming", "outgoing"]),
    title: z.string().trim().min(1).max(500),
    description: z.string().trim().max(4000).default(""),
    sender_office_id: z.coerce.number().int().positive(),
    recipient_office_ids: z.array(z.coerce.number().int().positive()).default([]),
    // One officer named on every action copy (§4.4.1). An office is where the paper lives; the
    // named officer is the one person who may answer it.
    recipient_assignments: z
      .array(
        z.object({
          office_id: z.coerce.number().int().positive(),
          user_id: z.coerce.number().int().positive(),
        }),
      )
      .default([]),
    // A copy sent so an office knows the document exists, with no answer owed (§4.4.1).
    information_office_ids: z.array(z.coerce.number().int().positive()).default([]),
    date_of_letter: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    received_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    external_request_code: z.string().trim().max(40).nullish(),
  })
  // FR-DOC-03: records offices produce this typo constantly, so the message names both
  // fields instead of reporting an invalid date.
  .refine((f) => !f.date_of_letter || f.received_date >= f.date_of_letter, {
    message:
      "received_date cannot be earlier than date_of_letter. Check both dates: the letter cannot arrive before it was signed.",
    path: ["received_date"],
  });

export type Registration = z.infer<typeof registrationSchema>;

// FR-DOC-06: the metadata a Record Officer may change before routing. The enums are the same
// column CHECKs the registration form is held to, because editMetadata writes whatever it is
// given straight into an UPDATE and an out-of-range value would reach the constraint and surface
// as a 500, the same class of defect the office-id refusal closed in v1.4.
export const metadataSchema = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["Usual", "Urgent", "For Reply"]).optional(),
  classification: z.enum(["Public", "Confidential", "Restricted", "For Official Use Only"]).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export class RejectRequest extends Error {
  readonly fields: { path: string; message: string }[];

  constructor(fields: { path: string; message: string }[]) {
    super("validation failed");
    this.fields = fields;
  }
}

/**
 * Check the officer named on each action copy, and return office to officer.
 *
 * One function because registering a document and routing it later are two doors to the same
 * state, and a rule enforced at only one of them is a rule that can be walked around by using
 * the other. The roles are R3 and R4 and nothing else: the records desk must not answer what it
 * routed, and the Provincial Head and the Director are the two steps that come after an answer,
 * so naming them here would let one signature appear twice on one document.
 */
export function resolveAssignments(
  db: Database,
  officeIds: number[],
  assignments: { office_id: number; user_id: number }[],
): Map<number, number> {
  const map = new Map<number, number>();
  // A declaration rather than an arrow const, because TypeScript only narrows the caller's
  // types through a never-returning function it can see the return type of at the call site.
  function fail(path: string, message: string): never {
    throw new RejectRequest([{ path, message }]);
  }

  for (const a of assignments) {
    if (!officeIds.includes(a.office_id)) {
      fail(
        "recipient_assignments",
        "An officer is named for an office that is not on the recipient list. Send the copy first, then name who in it answers.",
      );
    }
    if (map.has(a.office_id)) {
      fail(
        "recipient_assignments",
        "That office already has an officer named. An action copy goes to one person, not a list.",
      );
    }
    const officer = db
      .query<{ full_name: string; role: string; office_id: number | null }, [number]>(
        "SELECT full_name, role, office_id FROM users WHERE id = ? AND is_active = 1",
      )
      .get(a.user_id);
    if (!officer) {
      fail("recipient_assignments", "The officer named is not an active account.");
    }
    if (officer.office_id !== a.office_id) {
      fail(
        "recipient_assignments",
        `${officer.full_name} belongs to a different office, so they cannot answer a copy held by this one.`,
      );
    }
    if (officer.role !== "R3" && officer.role !== "R4") {
      fail(
        "recipient_assignments",
        `${officer.full_name} is a ${officer.role}, and only an Admin-Finance Officer or a Municipal Officer answers a copy. The records desk routes it, the Provincial Head endorses it, the Director decides it.`,
      );
    }
    map.set(a.office_id, a.user_id);
  }

  for (const officeId of officeIds) {
    if (!map.has(officeId)) {
      fail(
        "recipient_assignments",
        "Every office asked to act needs one officer named who will answer it. Offices with no Admin-Finance or Municipal Officer cannot be sent an action copy.",
      );
    }
  }

  return map;
}

interface ResolvedRefs {
  typeId: number;
  typePrefix: string;
  statusLoggedId: number;
  statusPendingId: number;
  senderName: string;
  recipients: { id: number; name: string }[];
  information: { id: number; name: string }[];
  assigned: Map<number, number>;
}

function resolveRefs(db: Database, f: Registration): ResolvedRefs {
  const type = db
    .query<{ id: number; prefix: string; is_active: number }, [string]>(
      "SELECT id, prefix, is_active FROM document_types WHERE type_code = ?",
    )
    .get(f.type_code);
  if (!type || !type.is_active) {
    throw new RejectRequest([
      {
        path: "type_code",
        message: `"${f.type_code}" is not a document type in use. Pick one from the list.`,
      },
    ]);
  }

  const sender = db
    .query<{ name: string }, [number]>("SELECT name FROM offices WHERE id = ? AND is_active = 1")
    .get(f.sender_office_id);
  if (!sender) {
    throw new RejectRequest([
      {
        path: "sender_office_id",
        message:
          "Sender must be an open office from the directory, not free text and not a closed office (FR-DOC-04).",
      },
    ]);
  }

  const activeOffices = (ids: number[], path: string) => {
    const unique = [...new Set(ids)];
    if (!unique.length) return [] as { id: number; name: string }[];
    const placeholders = unique.map(() => "?").join(",");
    const rows = db
      .query<{ id: number; name: string }, number[]>(
        `SELECT id, name FROM offices WHERE id IN (${placeholders}) AND is_active = 1`,
      )
      .all(...unique);
    if (rows.length !== unique.length) {
      throw new RejectRequest([
        {
          path,
          message: "Every recipient must be an active office in the directory (FR-DOC-04).",
        },
      ]);
    }
    return rows;
  };

  const recipients = activeOffices(f.recipient_office_ids, "recipient_office_ids");
  const information = activeOffices(f.information_office_ids, "information_office_ids");
  const assigned = resolveAssignments(db, recipients.map((r) => r.id), f.recipient_assignments);

  const idOf = (code: string) =>
    db.query<{ id: number }, [string]>("SELECT id FROM document_statuses WHERE code = ?").get(code)!.id;

  return {
    typeId: type.id,
    typePrefix: type.prefix,
    statusLoggedId: idOf("logged"),
    statusPendingId: idOf("pending"),
    senderName: sender.name,
    recipients,
    information,
    assigned,
  };
}

/**
 * The SET clause of the `tags_text` recompute (§7.5), kept as one fragment because two
 * different statements need it. Sender and recipient names live in this column so a keyword
 * search finds "Provincial Office" without a join.
 */
const TAGS_TEXT_SET = `tags_text = trim(
    COALESCE(documents.date_of_letter, '') || ' ' ||
    COALESCE((SELECT o.name FROM offices o WHERE o.id = documents.sender_office_id), '') || ' ' ||
    COALESCE((SELECT group_concat(ro.name, ' ') FROM document_recipients dr
                JOIN offices ro ON ro.id = dr.office_id
               WHERE dr.document_id = documents.id), '') || ' ' ||
    COALESCE((SELECT group_concat(tg.name, ' ') FROM document_tags dt
                JOIN tags tg ON tg.id = dt.tag_id
               WHERE dt.document_id = documents.id), ''))`;

/**
 * Recompute `documents.tags_text` for one document (§7.5). Called by every write that changes
 * the sender, the recipient set or the tag list: registration, route, endorse and office
 * rename. Skipping it throws nothing, which is the danger.
 *
 * `documents_fts` is an external-content index, so its triggers republish whatever is already
 * in `tags_text` and can never repair a stale value on their own. That is the same trap that
 * made the first office-rename fix useless, and it is why the repair belongs here rather than
 * in a rebuild.
 */
export function retagDocument(db: Database, docId: number) {
  db.query(`UPDATE documents SET ${TAGS_TEXT_SET} WHERE id = ?`).run(docId);
}

/**
 * Every document that mentions one office, by sender or by recipient. Used when an office is
 * renamed, because the name is denormalised into those rows' search text (§7.5).
 */
export function retagDocumentsOfOffice(db: Database, officeId: number) {
  db.query(
    `UPDATE documents SET ${TAGS_TEXT_SET}
      WHERE sender_office_id = ?
         OR id IN (SELECT document_id FROM document_recipients WHERE office_id = ?)`,
  ).run(officeId, officeId);
}

/**
 * Register one document (FR-DOC-01 to 05, UC-01).
 *
 * Order is the design: validate, write the files, then open one IMMEDIATE transaction for
 * the sequence, the row, the tags, the attachment rows, the recipients, the routing log,
 * the notifications and the audit row. If the transaction throws, the files just written
 * are deleted, so there is no staging folder and no orphan sweep (FR-DOC-05, §6.3).
 */
export async function registerDocument(
  db: Database,
  user: SessionUser,
  form: Registration,
  files: File[],
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): Promise<{ doc_code: string; id: number; status: string; attachments: StoredFile[] }> {
  const refs = resolveRefs(db, form);
  const written = await storeFiles(db, files);
  const now = new Date().toISOString();
  const year = Number(form.received_date.slice(0, 4));

  let docCode = "";
  let docId = 0;
  let linkedExternal = false;

  db.exec("BEGIN IMMEDIATE");
  try {
    docCode = nextSequence(db, refs.typePrefix, year);

    // §4.4.1: recipients present means the same save also routes it, so the row is born
    // Pending with recipient rows, routing log and notifications. Without recipients it
    // stays Logged for the Record Officer to route later. An information copy counts as
    // routing: a circular the office is merely told about has left the registry desk.
    const routed = refs.recipients.length + refs.information.length > 0;

    const inserted = db
      .query<{ id: number }, (string | number | null)[]>(
        `INSERT INTO documents
           (doc_code, title, description, tags_text, classification, document_type_id, status_id,
            priority, direction, sender_office_id, date_of_letter, received_date, due_date,
            registered_by, created_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get(
        docCode,
        form.title,
        form.description,
        // Written empty and recomputed below by retagDocument, so one SQL expression owns
        // what goes into the search text rather than a TypeScript copy of it.
        "",
        form.classification,
        refs.typeId,
        routed ? refs.statusPendingId : refs.statusLoggedId,
        form.priority,
        form.direction,
        form.sender_office_id,
        form.date_of_letter ?? null,
        form.received_date,
        form.due_date ?? null,
        user.id,
        now,
      )!;
    docId = inserted.id;

    if (form.external_request_code) {
      const linked = linkExternalRequestInTx(
        db,
        form.external_request_code,
        docId,
        docCode,
        user,
        now,
        ctx,
      );
      if (!linked) {
        throw new RejectRequest([
          {
            path: "external_request_code",
            message: "Only forwarded physical requests waiting on central intake can be registered.",
          },
        ]);
      }
      linkedExternal = true;
    }

    for (const label of form.tags) {
      db.query(`INSERT INTO tags (name) VALUES (?) ON CONFLICT (name) DO NOTHING`).run(label);
      const tag = db.query<{ id: number }, [string]>("SELECT id FROM tags WHERE name = ?").get(label)!;
      db.query(
        `INSERT INTO document_tags (document_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING`,
      ).run(docId, tag.id);
    }

    for (const f of written) {
      db.query(
        `INSERT INTO attachments (document_id, stored_name, original_name, mime, bytes, uploaded_by, created_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(docId, f.stored_name, f.original_name, f.mime, f.bytes, user.id, now);
    }

    // One list, because the two kinds differ only in what the receiving office owes. An office
    // named in both lists is an action copy: the higher obligation wins.
    const distributed = [
      ...refs.recipients.map((r) => ({ ...r, forInformation: false })),
      ...refs.information
        .filter((r) => !refs.recipients.some((a) => a.id === r.id))
        .map((r) => ({ ...r, forInformation: true })),
    ];

    for (const r of distributed) {
      const remarks = r.forInformation ? "For information only" : null;
      db.query(
        `INSERT INTO document_recipients (document_id, office_id, action_state, assigned_to_user_id)
         VALUES (?, ?, ?, ?)`,
      ).run(docId, r.id, r.forInformation ? "information" : "pending", r.forInformation ? null : refs.assigned.get(r.id)!);

      db.query(
        `INSERT INTO routing_logs
           (document_id, from_status, to_status, from_office_id, to_office_id, actor_user_id, actor_role, acted_at_utc, remarks)
         VALUES (?, 'logged', 'pending', ?, ?, ?, ?, ?, ?)`,
      ).run(docId, form.sender_office_id, r.id, user.id, user.role, now, remarks);

      // FR-NOT-01: every active user of the holder office, not one addressee, per [A9].
      notifyOffice(
        db,
        r.id,
        docId,
        r.forInformation
          ? `Document ${docCode} sent to ${r.name} for information`
          : `Document ${docCode} routed to ${r.name}`,
      );

      // The same save both creates and routes, so the route needs its own transition audit
      // row. Criterion 7 promises the audit trail matches the routing log exactly, and a
      // routing_logs row with no audit partner would break that promise on the first demo.
      appendAudit(db, {
        ...ctx,
        user_id: user.id,
        role_snapshot: user.role,
        action_type: "DOCUMENT_TRANSITION",
        entity: "documents",
        entity_id: docId,
        doc_code: docCode,
        old: { status: "logged" },
        new: { status: "pending", action: "route", to_office: r.id, remarks },
      });
    }

    // §7.5 one more time: the denormalised text is written after the recipient and tag rows
    // exist, so a document registered to an office is findable by that office's name.
    retagDocument(db, docId);

    appendAudit(db, {
      ...ctx,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "DOCUMENT_CREATE",
      entity: "documents",
      entity_id: docId,
      doc_code: docCode,
      new: { ...form, attachments: written.map((w) => w.stored_name) },
    });

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    disposeFiles(db, written);
    throw e;
  }

  const finalStatus = refs.recipients.length || refs.information.length ? "pending" : "logged";
  if (linkedExternal) {
    notifyExternalMilestone(db, docId, finalStatus);
  }

  return {
    doc_code: docCode,
    id: docId,
    status: finalStatus,
    attachments: written,
  };
}

export interface ListFilters {
  q?: string;
  tag?: string;
  from?: string;
  to?: string;
  status?: "pending" | "approved" | "disapproved";
  typeCode?: string;
  classification?: string;
  officeId?: number;
  coa?: boolean;
  priority?: "Usual" | "Urgent" | "For Reply";
  officeQueue?: boolean;
  /** S-06 Incoming: addressed to my office, acted on or not (01-screen-flow.md §5). */
  toMe?: boolean;
  /** S-07 Outgoing: raised by my office. */
  fromMe?: boolean;
  /** A specific status code, for the Released tab on S-02. */
  statusCode?: string;
  /** R2 and R6 only: include withdrawn records instead of hiding them (FR-DOC-07). */
  includeWithdrawn?: boolean;
  limit?: number;
  offset?: number;
}

export interface DocumentRow {
  id: number;
  doc_code: string;
  title: string;
  priority: string;
  received_date: string;
  due_date: string | null;
  status: string;
  rollup_bucket: string;
  type_code: string;
  is_coa: number;
  sender: string | null;
  is_withdrawn: number;
}

/**
 * The [A1] scope predicate, in one place, returned as a clause plus its parameters.
 * Every read of the documents table starts from this, which is what makes a forgotten
 * filter fail a test rather than leak another office's records (§7.6).
 */
export function buildScope(user: SessionUser): { clause: string; params: (string | number)[] } {
  if (GLOBAL_ROLES.has(user.role)) return { clause: "1 = 1", params: [] };
  if (user.office_id == null) {
    // No office, no scope: this role sees nothing rather than everything.
    return { clause: "0", params: [] };
  }
  return {
    clause: `(d.sender_office_id = ?
              OR EXISTS (SELECT 1 FROM document_recipients dr
                          WHERE dr.document_id = d.id AND dr.office_id = ?)
              OR EXISTS (SELECT 1 FROM document_recipients dq
                          WHERE dq.document_id = d.id AND dq.office_id = ?
                            AND dq.action_state <> 'pending'))`,
    params: [user.office_id, user.office_id, user.office_id],
  };
}

/**
 * THE document query (FR-AUTH-04, §7.6). Nothing else in the codebase composes one, so
 * there is exactly one place the [A1] predicate could be forgotten, and it is not
 * optional: role and office come from the session, never from the caller's filters.
 */
export function listDocuments(
  db: Database,
  user: SessionUser,
  f: ListFilters = {},
): { rows: DocumentRow[]; limit: number; offset: number } {
  const scope = buildScope(user);
  const showWithdrawn = f.includeWithdrawn === true && WITHDRAWN_VISIBLE_ROLES.has(user.role);
  const where: string[] = [showWithdrawn ? "1 = 1" : "d.is_withdrawn = 0", scope.clause];
  const params: (string | number)[] = [...scope.params];

  // A word goes to FTS5; a full code goes to the unique index (FR-QR-05, FR-SRCH-01).
  const term = f.q?.trim() ?? "";
  const asCode = looksLikeCodeStart(term);
  const useFts = term.length > 0 && !asCode;
  if (term) {
    if (asCode) {
      where.push("d.doc_code LIKE ?");
      params.push(`%${term.toUpperCase()}%`);
    } else {
      const tokens = term
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => `"${w.replace(/"/g, '""')}"`);
      if (tokens.length > 0) {
        where.push("documents_fts MATCH ?");
        params.push(tokens.join(" "));
      }
    }
  }

  if (f.tag) {
    where.push(
      `EXISTS (SELECT 1 FROM document_tags dtg JOIN tags t ON t.id = dtg.tag_id
                WHERE dtg.document_id = d.id AND t.name = ?)`,
    );
    params.push(f.tag);
  }
  if (f.from) {
    where.push("d.received_date >= ?");
    params.push(f.from);
  }
  if (f.to) {
    where.push("d.received_date <= ?");
    params.push(f.to);
  }
  if (f.status) {
    where.push("ds.rollup_bucket = ?");
    params.push(f.status);
  }
  if (f.typeCode) {
    where.push("dt.type_code = ?");
    params.push(f.typeCode);
  }
  if (f.classification) {
    where.push("d.classification = ?");
    params.push(f.classification);
  }
  if (f.officeId && Number.isInteger(f.officeId) && f.officeId > 0) {
    where.push(
      `(d.sender_office_id = ? OR EXISTS (SELECT 1 FROM document_recipients dro
                                           WHERE dro.document_id = d.id AND dro.office_id = ?))`,
    );
    params.push(f.officeId, f.officeId);
  }
  if (f.priority) {
    where.push("d.priority = ?");
    params.push(f.priority);
  }
  if (f.coa) {
    where.push("dt.is_coa = 1");
  }
  if (f.statusCode) {
    where.push("ds.code = ?");
    params.push(f.statusCode);
  }
  // S-06 and S-07 are addressed-to and raised-by views, not the document's own direction
  // field: a memo the ministry sends to a municipal office is that office's Incoming
  // (01-screen-flow.md §5).
  if (f.toMe && user.office_id != null) {
    where.push("EXISTS (SELECT 1 FROM document_recipients dtm WHERE dtm.document_id = d.id AND dtm.office_id = ?)");
    params.push(user.office_id);
  }
  if (f.fromMe && user.office_id != null) {
    where.push("d.sender_office_id = ?");
    params.push(user.office_id);
  }
  if (f.officeQueue && user.office_id != null) {
    where.push(
      `EXISTS (SELECT 1 FROM document_recipients dq2
                WHERE dq2.document_id = d.id AND dq2.office_id = ?
                  AND dq2.action_state = 'pending')`,
    );
    params.push(user.office_id);
  }

  const from = useFts
    ? "documents_fts JOIN documents d ON d.id = documents_fts.rowid"
    : "documents d";
  // Garbage in the query string must not reach SQLite: a NaN binding errors into a 500 and a
  // negative limit means "no limit" in SQLite, lifting the page cap entirely (FR-SRCH-03).
  const requested = Number.isFinite(f.limit) ? Number(f.limit) : 50;
  const limit = Math.min(Math.max(requested, 1), 200);
  const offset = Math.max(0, Number.isFinite(f.offset) ? Number(f.offset) : 0);
  const orderBy = f.officeQueue
    ? "CASE WHEN d.due_date IS NULL THEN 1 ELSE 0 END, d.due_date ASC, d.received_date DESC, d.id DESC"
    : "d.received_date DESC, d.id DESC";

  const rows = db
    .query<DocumentRow, (string | number)[]>(
      `SELECT d.id, d.doc_code, d.title, d.priority, d.received_date, d.due_date,
              ds.code AS status, ds.rollup_bucket, dt.type_code, dt.is_coa,
              o.name AS sender, d.is_withdrawn
         FROM ${from}
         JOIN document_statuses ds ON ds.id = d.status_id
         JOIN document_types dt ON dt.id = d.document_type_id
         LEFT JOIN offices o ON o.id = d.sender_office_id
        WHERE ${where.join(" AND ")}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset);

  return { rows, limit, offset };
}

/**
 * Real counts per rollup bucket for the dashboard (MR-3, FR-RPT-03), aggregated in SQL
 * under the same scope predicate. A count is never derived from a truncated page of
 * results, because a figure the panel can see must be the true one (R-17, FR-RPT-06).
 */
export function bucketCounts(db: Database, user: SessionUser): Record<string, number> {
  const scope = buildScope(user);
  const rows = db
    .query<{ rollup_bucket: string; n: number }, (string | number)[]>(
      `SELECT ds.rollup_bucket AS rollup_bucket, COUNT(*) AS n
         FROM documents d
         JOIN document_statuses ds ON ds.id = d.status_id
        WHERE d.is_withdrawn = 0 AND ${scope.clause}
        GROUP BY ds.rollup_bucket`,
    )
    .all(...scope.params);

  const counts: Record<string, number> = { pending: 0, approved: 0, disapproved: 0 };
  for (const r of rows) counts[r.rollup_bucket] = r.n;
  return counts;
}

export interface DocumentFields {
  id: number;
  doc_code: string;
  title: string;
  description: string | null;
  classification: string;
  priority: string;
  direction: string;
  received_date: string;
  date_of_letter: string | null;
  due_date: string | null;
  status: string;
  rollup_bucket: string;
  type_code: string;
  type_name: string;
  is_coa: number;
  sender_office_id: number | null;
  sender_name: string | null;
  registered_by: number;
  registered_by_name: string;
  created_at_utc: string;
  is_withdrawn: number;
  withdrawn_reason: string | null;
  withdrawn_at_utc: string | null;
}

export type DocumentDetail = DocumentFields & {
  recipients: {
    office_id: number;
    office: string;
    action_state: string;
    remarks: string | null;
    acted_at_utc: string | null;
    acted_by: string | null;
    assigned_to_user_id: number | null;
    assigned_name: string | null;
    assigned_role: string | null;
    can_answer: { name: string | null; role: string }[];
  }[];
  history: {
    from_status: string | null;
    to_status: string;
    acted_at_utc: string;
    actor: string;
    actor_role: string;
    from_office: string | null;
    to_office: string | null;
    remarks: string | null;
  }[];
  attachments: { stored_name: string; original_name: string; mime: string; bytes: number }[];
  tags: string[];
};

/**
 * One document by code, under the scope predicate. Returns null when out of scope too, so a
 * stranger cannot tell "not yours" from "does not exist" (FR-AUTH-04, criterion 3).
 *
 * A withdrawn document is visible only to IT Personnel and the Director (FR-DOC-07), which
 * is why the flag is a role test here rather than a filter the caller passes in.
 */
export function getDocumentByCode(
  db: Database,
  user: SessionUser,
  code: string,
): DocumentDetail | null {
  const scope = buildScope(user);
  const doc = db
    .query<DocumentFields, (string | number)[]>(
      `SELECT d.id, d.doc_code, d.title, d.description, d.classification, d.priority, d.direction,
              d.received_date, d.date_of_letter, d.due_date, d.sender_office_id, d.registered_by,
              d.created_at_utc, d.is_withdrawn, d.withdrawn_reason, d.withdrawn_at_utc,
              ds.code AS status, ds.rollup_bucket, dt.type_code, dt.name AS type_name, dt.is_coa,
              u.full_name AS registered_by_name, o.name AS sender_name
         FROM documents d
         JOIN document_statuses ds ON ds.id = d.status_id
         JOIN document_types dt ON dt.id = d.document_type_id
         JOIN users u ON u.id = d.registered_by
         LEFT JOIN offices o ON o.id = d.sender_office_id
        WHERE d.doc_code = ? AND ${scope.clause}`,
    )
    .get(code, ...scope.params);

  if (!doc) return null;
  if (doc.is_withdrawn === 1 && !WITHDRAWN_VISIBLE_ROLES.has(user.role)) return null;

  const id = doc.id;
  const holders = db
    .query<
      {
        office_id: number;
        office: string;
        action_state: string;
        remarks: string | null;
        acted_at_utc: string | null;
        assigned_to_user_id: number | null;
        assigned_name: string | null;
        assigned_role: string | null;
        acted_by: string | null;
      },
      [number]
    >(
      `SELECT dr.office_id, o.name AS office, dr.action_state, dr.remarks, dr.acted_at_utc,
              dr.assigned_to_user_id, au.full_name AS assigned_name, au.role AS assigned_role,
              u.full_name AS acted_by
         FROM document_recipients dr
         JOIN offices o ON o.id = dr.office_id
         LEFT JOIN users au ON au.id = dr.assigned_to_user_id
         LEFT JOIN users u ON u.id = dr.acted_by_user_id
        WHERE dr.document_id = ? ORDER BY o.name`,
    )
    .all(id);

  // Only copies written before the named-officer rule carry no assignee, and those keep the
  // older office-level obligation. A name is offered for the viewer's own office only: another
  // office's staff list is not this screen's business, so those are described by role instead.
  const legacy = db
    .query<{ office_id: number; name: string; role: string }, [number]>(
      `SELECT dr.office_id, us.full_name AS name, us.role
         FROM document_recipients dr
         JOIN documents d ON d.id = dr.document_id
         JOIN document_statuses ds ON ds.id = d.status_id
         JOIN users us ON us.office_id = dr.office_id AND us.is_active = 1
        WHERE dr.document_id = ? AND dr.action_state = 'pending' AND dr.assigned_to_user_id IS NULL
          AND ds.code IN ('pending','endorsed') AND us.role <> 'R1'
        ORDER BY us.id`,
    )
    .all(id);

  const recipients = holders.map((h) => ({
    ...h,
    // Only while the copy is still owed. Once it is answered the name belongs on the acted line,
    // not here, or the screen reads as though somebody still has to act.
    can_answer:
      h.action_state !== "pending"
        ? []
        : h.assigned_to_user_id != null
          ? [{ name: h.assigned_name, role: h.assigned_role ?? "" }]
          : legacy
              .filter((a) => a.office_id === h.office_id)
              .map((a) => ({ name: a.office_id === user.office_id ? a.name : null, role: a.role })),
  }));
  const history = db
    .query<DocumentDetail["history"][number], [number]>(
      `SELECT r.from_status, r.to_status, r.acted_at_utc, u.full_name AS actor, r.actor_role,
              fo.name AS from_office, to_o.name AS to_office, r.remarks
         FROM routing_logs r
         JOIN users u ON u.id = r.actor_user_id
         LEFT JOIN offices fo ON fo.id = r.from_office_id
         LEFT JOIN offices to_o ON to_o.id = r.to_office_id
        WHERE r.document_id = ? ORDER BY r.acted_at_utc, r.id`,
    )
    .all(id);
  const attachments = db
    .query<{ stored_name: string; original_name: string; mime: string; bytes: number }, [number]>(
      `SELECT stored_name, original_name, mime, bytes FROM attachments WHERE document_id = ? ORDER BY id`,
    )
    .all(id);
  const tags = db
    .query<{ name: string }, [number]>(
      `SELECT t.name FROM document_tags dt JOIN tags t ON t.id = dt.tag_id WHERE dt.document_id = ? ORDER BY t.name`,
    )
    .all(id)
    .map((t) => t.name);

  return { ...doc, recipients, history, attachments, tags };
}

/** Does this session see this document? Attachment downloads authorise through here. */
export function canSeeDocument(db: Database, user: SessionUser, documentId: number): boolean {
  const scope = buildScope(user);
  const withdrawnClause = WITHDRAWN_VISIBLE_ROLES.has(user.role) ? "1 = 1" : "d.is_withdrawn = 0";
  const row = db
    .query<{ n: number }, (string | number)[]>(
      `SELECT COUNT(*) AS n FROM documents d WHERE d.id = ? AND ${withdrawnClause} AND ${scope.clause}`,
    )
    .get(documentId, ...scope.params);
  return (row?.n ?? 0) > 0;
}

/** Exact SQL counts for the dashboard's office queue and overdue KPIs (never truncated at 50). */
export function queueCounts(
  db: Database,
  user: SessionUser,
  todayManila: string,
): { waiting: number; overdue: number } {
  if (user.office_id == null) return { waiting: 0, overdue: 0 };
  const scope = buildScope(user);
  const row = db
    .query<{ waiting: number; overdue: number }, (string | number)[]>(
      `SELECT COUNT(*) AS waiting,
              COALESCE(SUM(CASE WHEN d.due_date IS NOT NULL AND d.due_date < ? AND ds.rollup_bucket = 'pending' THEN 1 ELSE 0 END), 0) AS overdue
         FROM documents d
         JOIN document_statuses ds ON ds.id = d.status_id
        WHERE d.is_withdrawn = 0
          AND ${scope.clause}
          AND EXISTS (
            SELECT 1 FROM document_recipients dq
             WHERE dq.document_id = d.id AND dq.office_id = ? AND dq.action_state = 'pending'
          )`,
    )
    .get(todayManila, ...scope.params, user.office_id);
  return row ?? { waiting: 0, overdue: 0 };
}

/** Attach additional scans to a Logged or Returned document registered by the caller. */
export async function addAttachments(
  db: Database,
  user: SessionUser,
  code: string,
  files: File[],
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): Promise<{ attachments: StoredFile[] }> {
  const doc = db
    .query<{ id: number; doc_code: string; status: string; registered_by: number; is_withdrawn: number }, [string]>(
      `SELECT d.id, d.doc_code, ds.code AS status, d.registered_by, d.is_withdrawn
         FROM documents d JOIN document_statuses ds ON ds.id = d.status_id
        WHERE d.doc_code = ?`,
    )
    .get(code);
  if (!doc || (doc.is_withdrawn === 1 && !WITHDRAWN_VISIBLE_ROLES.has(user.role))) {
    throw new RejectRequest([{ path: "doc_code", message: "No document with that code is visible to you." }]);
  }
  if (doc.is_withdrawn === 1 || !["logged", "returned"].includes(doc.status)) {
    throw new RejectRequest([
      { path: "files", message: "Attachments can only be added while the document is Logged or Returned." },
    ]);
  }
  if (doc.registered_by !== user.id) {
    throw new RejectRequest([
      { path: "files", message: "Only the Record Officer who registered this document may attach files to it." },
    ]);
  }
  if (files.length === 0) {
    throw new RejectRequest([{ path: "files", message: "Choose at least one PDF, JPG, or PNG file." }]);
  }

  const written = await storeFiles(db, files);
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const f of written) {
      db.query(
        `INSERT INTO attachments (document_id, stored_name, original_name, mime, bytes, uploaded_by, created_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(doc.id, f.stored_name, f.original_name, f.mime, f.bytes, user.id, now);
    }
    appendAudit(db, {
      ...ctx,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "ATTACHMENT_ADD",
      entity: "attachments",
      entity_id: doc.id,
      doc_code: doc.doc_code,
      new: { attachments: written.map((w) => w.stored_name) },
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    disposeFiles(db, written);
    throw e;
  }
  return { attachments: written };
}

/**
 * Monthly volume by rollup bucket for the dashboard trend (MR-3, FR-RPT-02), aggregated in
 * SQL under the same scope predicate. Months with no documents come back as zero, filled
 * here rather than by the caller, so the chart never invents a gap's meaning.
 */
export function monthlyTrend(db: Database, user: SessionUser, months = 12) {
  const scope = buildScope(user);
  const rows = db
    .query<{ month: string; bucket: string; n: number }, (string | number)[]>(
      `SELECT substr(d.received_date, 1, 7) AS month, ds.rollup_bucket AS bucket, COUNT(*) AS n
         FROM documents d
         JOIN document_statuses ds ON ds.id = d.status_id
        WHERE d.is_withdrawn = 0 AND ${scope.clause}
        GROUP BY month, bucket`,
    )
    .all(...scope.params);

  const labels: string[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    labels.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }

  const byMonth = new Map<string, { approved: number; pending: number; disapproved: number }>();
  for (const label of labels) {
    byMonth.set(label, { approved: 0, pending: 0, disapproved: 0 });
  }
  for (const r of rows) {
    const row = byMonth.get(r.month);
    if (row && r.bucket in row) row[r.bucket as keyof typeof row] = r.n;
  }

  return labels.map((label) => ({
    month: new Date(`${label}-01T00:00:00Z`).toLocaleString("en", {
      month: "short",
      timeZone: "UTC",
    }),
    ...byMonth.get(label)!,
  }));
}

/** Parse and validate a registration body, returning field-level errors (FR-DOC-03). */
export function parseRegistration(body: unknown): Registration {
  const parsed = registrationSchema.safeParse(body);
  if (!parsed.success) {
    throw new RejectRequest(
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}
