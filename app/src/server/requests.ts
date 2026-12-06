import { randomBytes } from "node:crypto";
import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { SessionUser } from "./sessions";
import { appendAudit } from "./audit";
import { sendBrevoEmail } from "./mail";
import {
  REQUEST_CODE_GRAMMAR,
  REQUEST_CODE_PREFIX,
  REQUEST_KINDS,
  REQUEST_SUFFIX_ALPHABET,
  normalizeRequestCode,
  type RequestKind,
} from "../shared/requests";

export const intakeSchema = z.object({
  requester_name: z.string().trim().min(2, "Enter the requester's full name.").max(150),
  requester_phone: z.string().trim().min(7, "Enter a valid phone number.").max(24),
  requester_email: z
    .string()
    .trim()
    .max(190)
    .optional()
    .default("")
    .refine(
      (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "Enter a valid email address or leave blank.",
    ),
  request_kind: z.enum(REQUEST_KINDS),
  subject: z.string().trim().min(2, "Enter a subject for the request.").max(300),
  details: z.string().trim().max(2000).optional().default(""),
});

export type IntakeInput = z.infer<typeof intakeSchema>;

export class IntakeReject extends Error {
  readonly status: number;
  readonly fields?: { path: string; message: string }[];

  constructor(status: number, message: string, fields?: { path: string; message: string }[]) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export interface IntakeRecord {
  id: number;
  req_code: string;
  office_id: number;
  office_name: string;
  requester_name: string;
  requester_email: string | null;
  requester_phone: string;
  request_kind: RequestKind;
  subject: string;
  details: string;
  status: "r4_review" | "forwarded_r1" | "registered" | "rejected";
  rejection_reason: string | null;
  r4_notes: string | null;
  document_id: number | null;
  doc_code: string | null;
  document_status: string | null;
  created_at_utc: string;
  forwarded_at_utc: string | null;
  rejected_at_utc: string | null;
  registered_at_utc: string | null;
}

export interface PublicMilestone {
  title: string;
  detail: string | null;
  at_utc: string;
}

export interface PublicTrackView {
  req_code: string;
  request_kind: RequestKind;
  subject: string;
  office_name: string;
  created_at_utc: string;
  stage_index: number;
  stopped: boolean;
  public_stage: string;
  public_label: string;
  summary: string;
  reason: string | null;
  milestones: PublicMilestone[];
}

function randomSuffix(length = 4): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += REQUEST_SUFFIX_ALPHABET[bytes[i]! % REQUEST_SUFFIX_ALPHABET.length]!;
  }
  return out;
}

function nextRequestCode(db: Database, year: number): string {
  db.query(
    `INSERT INTO document_sequences (type_code, yr, last_number) VALUES (?, ?, 0)
     ON CONFLICT (type_code, yr) DO NOTHING`,
  ).run(REQUEST_CODE_PREFIX, year);

  const row = db
    .query<{ last_number: number }, [string, number]>(
      `UPDATE document_sequences SET last_number = last_number + 1
       WHERE type_code = ? AND yr = ? RETURNING last_number`,
    )
    .get(REQUEST_CODE_PREFIX, year)!;

  return `${REQUEST_CODE_PREFIX}-${year}-${String(row.last_number).padStart(5, "0")}-${randomSuffix()}`;
}

function trackUrlFor(origin: string | null | undefined, reqCode: string): string | null {
  if (!origin) return null;
  return `${origin.replace(/\/+$/, "")}/#/track?code=${encodeURIComponent(reqCode)}`;
}

function dispatchIntakeMail(
  email: string | null | undefined,
  name: string,
  reqCode: string,
  subject: string,
  heading: string,
  lines: string[],
  origin?: string | null,
): void {
  if (!email) return;
  void sendBrevoEmail({
    toEmail: email,
    toName: name,
    subject,
    heading,
    lines,
    reqCode,
    trackUrl: trackUrlFor(origin, reqCode),
  });
}

/** Log a physical walk-in request at an R4 municipal office and issue a REQ-* code. */
export function createPhysicalIntake(
  db: Database,
  user: SessionUser,
  rawInput: unknown,
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null; origin?: string | null },
): IntakeRecord {
  if (user.office_id == null) {
    throw new IntakeReject(422, "Your account must belong to an office to log a physical request.");
  }

  const parsed = intakeSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new IntakeReject(
      422,
      "Please check the intake form fields.",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  const input = parsed.data;

  const office = db
    .query<{ id: number; name: string }, [number]>(
      "SELECT id, name FROM offices WHERE id = ? AND is_active = 1",
    )
    .get(user.office_id);
  if (!office) {
    throw new IntakeReject(422, "Your assigned office is closed or missing.");
  }

  const now = new Date().toISOString();
  const year = Number(now.slice(0, 4));
  let reqCode = "";
  let id = 0;

  db.exec("BEGIN IMMEDIATE");
  try {
    reqCode = nextRequestCode(db, year);
    id = db
      .query<{ id: number }, (string | number | null)[]>(
        `INSERT INTO external_requests
           (req_code, office_id, requester_name, requester_email, requester_phone,
            request_kind, subject, details, status, created_by, created_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'r4_review', ?, ?)
         RETURNING id`,
      )
      .get(
        reqCode,
        office.id,
        input.requester_name,
        input.requester_email || null,
        input.requester_phone,
        input.request_kind,
        input.subject,
        input.details,
        user.id,
        now,
      )!.id;

    appendAudit(db, {
      session_id: ctx.session_id,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "EXTERNAL_REQUEST_CREATE",
      entity: "external_requests",
      entity_id: id,
      doc_code: reqCode,
      new: {
        office_id: office.id,
        request_kind: input.request_kind,
        subject: input.subject,
      },
      ip: ctx.ip,
      user_agent: ctx.user_agent,
    });

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  dispatchIntakeMail(
    input.requester_email || null,
    input.requester_name,
    reqCode,
    `MAFAR Tracking Code: ${reqCode}`,
    "Physical Request Received",
    [
      `Your ${input.request_kind.toLowerCase()} request "${input.subject}" has been logged at ${office.name}.`,
      "Use the tracking code below to check processing milestones at any time.",
    ],
    ctx.origin,
  );

  return getIntakeRequest(db, user, reqCode)!;
}

const INTAKE_SELECT = `
  SELECT er.id, er.req_code, er.office_id, o.name AS office_name,
         er.requester_name, er.requester_email, er.requester_phone,
         er.request_kind, er.subject, COALESCE(er.details, '') AS details,
         er.status, er.rejection_reason, er.r4_notes,
         er.document_id, d.doc_code, ds.code AS document_status,
         er.created_at_utc, er.forwarded_at_utc, er.rejected_at_utc, er.registered_at_utc
    FROM external_requests er
    JOIN offices o ON o.id = er.office_id
    LEFT JOIN documents d ON d.id = er.document_id
    LEFT JOIN document_statuses ds ON ds.id = d.status_id`;

/** Scoped list of physical intake requests for R4 (own office) or R1/R2/R6 (all). */
export function listIntakeRequests(
  db: Database,
  user: SessionUser,
  status?: string,
): IntakeRecord[] {
  const where: string[] = ["1 = 1"];
  const params: (string | number)[] = [];

  if (user.role === "R4") {
    if (user.office_id == null) return [];
    where.push("er.office_id = ?");
    params.push(user.office_id);
  }
  if (status && ["r4_review", "forwarded_r1", "registered", "rejected"].includes(status)) {
    where.push("er.status = ?");
    params.push(status);
  }

  return db
    .query<IntakeRecord, (string | number)[]>(
      `${INTAKE_SELECT} WHERE ${where.join(" AND ")} ORDER BY er.created_at_utc DESC, er.id DESC LIMIT 200`,
    )
    .all(...params);
}

/** Single scoped intake record for R4 (own office) or R1/R2/R6 (all). */
export function getIntakeRequest(
  db: Database,
  user: SessionUser,
  rawCode: string,
): IntakeRecord | null {
  const code = normalizeRequestCode(rawCode);
  if (!code) return null;

  if (user.role === "R4") {
    if (user.office_id == null) return null;
    return (
      db
        .query<IntakeRecord, [string, number]>(
          `${INTAKE_SELECT} WHERE er.req_code = ? AND er.office_id = ?`,
        )
        .get(code, user.office_id) ?? null
    );
  }
  return db.query<IntakeRecord, [string]>(`${INTAKE_SELECT} WHERE er.req_code = ?`).get(code) ?? null;
}

/** R4 forwards a screened physical request to central R1 and notifies active R1 accounts. */
export function forwardIntakeToR1(
  db: Database,
  user: SessionUser,
  rawCode: string,
  notes: string,
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null; origin?: string | null },
): IntakeRecord {
  const code = normalizeRequestCode(rawCode);
  if (!code) throw new IntakeReject(404, "No physical request matches that code.");

  const row = getIntakeRequest(db, user, code);
  if (!row) throw new IntakeReject(404, "No physical request with that code is in your office.");
  if (row.status !== "r4_review") {
    throw new IntakeReject(409, `Request ${row.req_code} is already ${row.status.replace("_", " ")}.`);
  }

  const now = new Date().toISOString();
  const cleanNotes = notes.trim().slice(0, 1000) || null;

  db.exec("BEGIN IMMEDIATE");
  try {
    const upd = db
      .query(
        `UPDATE external_requests
            SET status = 'forwarded_r1', r4_notes = ?, forwarded_by = ?, forwarded_at_utc = ?
          WHERE id = ? AND status = 'r4_review'`,
      )
      .run(cleanNotes, user.id, now, row.id);
    if (Number(upd.changes) === 0) {
      throw new IntakeReject(409, "This request was updated by another session.");
    }

    db.query(
      `INSERT INTO notifications (user_id, document_id, type, message, created_at_utc)
       SELECT u.id, NULL, 'intake_forwarded', ?, ?
         FROM users u
        WHERE u.role = 'R1' AND u.is_active = 1`,
    ).run(
      `Physical request ${row.req_code} (${row.subject}) forwarded by ${row.office_name} for central registration.`,
      now,
    );

    appendAudit(db, {
      session_id: ctx.session_id,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "EXTERNAL_REQUEST_FORWARD",
      entity: "external_requests",
      entity_id: row.id,
      doc_code: row.req_code,
      old: { status: "r4_review" },
      new: { status: "forwarded_r1", r4_notes: cleanNotes },
      ip: ctx.ip,
      user_agent: ctx.user_agent,
    });

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  dispatchIntakeMail(
    row.requester_email,
    row.requester_name,
    row.req_code,
    `MAFAR Update (${row.req_code}): Forwarded to Central Records`,
    "Forwarded to Central Records",
    [
      `Your ${row.request_kind.toLowerCase()} request "${row.subject}" has passed initial municipal screening at ${row.office_name} and was forwarded to Central Records.`,
    ],
    ctx.origin,
  );

  return getIntakeRequest(db, user, row.req_code)!;
}

/** R4 rejects or returns a physical request with a public-facing reason. */
export function rejectIntakeRequest(
  db: Database,
  user: SessionUser,
  rawCode: string,
  reasonRaw: string,
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null; origin?: string | null },
): IntakeRecord {
  const code = normalizeRequestCode(rawCode);
  if (!code) throw new IntakeReject(404, "No physical request matches that code.");

  const reason = reasonRaw.trim();
  if (!reason) {
    throw new IntakeReject(422, "Enter a reason before returning or rejecting this request.");
  }
  if (reason.length > 500) {
    throw new IntakeReject(422, "The reason must be 500 characters or fewer.");
  }

  const row = getIntakeRequest(db, user, code);
  if (!row) throw new IntakeReject(404, "No physical request with that code is in your office.");
  if (row.status !== "r4_review") {
    throw new IntakeReject(409, `Request ${row.req_code} is already ${row.status.replace("_", " ")}.`);
  }

  const now = new Date().toISOString();

  db.exec("BEGIN IMMEDIATE");
  try {
    const upd = db
      .query(
        `UPDATE external_requests
            SET status = 'rejected', rejection_reason = ?, rejected_by = ?, rejected_at_utc = ?
          WHERE id = ? AND status = 'r4_review'`,
      )
      .run(reason, user.id, now, row.id);
    if (Number(upd.changes) === 0) {
      throw new IntakeReject(409, "This request was updated by another session.");
    }

    appendAudit(db, {
      session_id: ctx.session_id,
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "EXTERNAL_REQUEST_REJECT",
      entity: "external_requests",
      entity_id: row.id,
      doc_code: row.req_code,
      old: { status: "r4_review" },
      new: { status: "rejected", reason },
      ip: ctx.ip,
      user_agent: ctx.user_agent,
    });

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  dispatchIntakeMail(
    row.requester_email,
    row.requester_name,
    row.req_code,
    `MAFAR Update (${row.req_code}): Action Required / Returned`,
    "Physical Request Returned",
    [
      `Your ${row.request_kind.toLowerCase()} request "${row.subject}" was returned by ${row.office_name}.`,
      `Reason: ${reason}`,
    ],
    ctx.origin,
  );

  return getIntakeRequest(db, user, row.req_code)!;
}

/** Called inside registerDocument's BEGIN IMMEDIATE transaction when R1 registers a forwarded request. */
export function linkExternalRequestInTx(
  db: Database,
  reqCodeRaw: string,
  documentId: number,
  docCode: string,
  actor: SessionUser,
  now: string,
  ctx: { session_id: string | null; ip: string | null; user_agent: string | null },
): { req_code: string; requester_email: string | null; requester_name: string; subject: string } | null {
  const code = normalizeRequestCode(reqCodeRaw);
  if (!code) return null;

  const row = db
    .query<{
      id: number;
      req_code: string;
      status: string;
      requester_email: string | null;
      requester_name: string;
      subject: string;
    }, [string]>(
      `SELECT id, req_code, status, requester_email, requester_name, subject
         FROM external_requests WHERE req_code = ?`,
    )
    .get(code);
  if (!row || row.status !== "forwarded_r1") {
    return null;
  }

  const upd = db
    .query(
      `UPDATE external_requests
          SET status = 'registered', document_id = ?, registered_at_utc = ?
        WHERE id = ? AND status = 'forwarded_r1'`,
    )
    .run(documentId, now, row.id);
  if (Number(upd.changes) === 0) return null;

  appendAudit(db, {
    session_id: ctx.session_id,
    user_id: actor.id,
    role_snapshot: actor.role,
    action_type: "EXTERNAL_REQUEST_REGISTER",
    entity: "external_requests",
    entity_id: row.id,
    doc_code: row.req_code,
    old: { status: "forwarded_r1" },
    new: { status: "registered", document_id: documentId, linked_doc_code: docCode },
    ip: ctx.ip,
    user_agent: ctx.user_agent,
  });

  return {
    req_code: row.req_code,
    requester_email: row.requester_email,
    requester_name: row.requester_name,
    subject: row.subject,
  };
}

const PUBLIC_STATUS_MAIL: Record<string, { title: string; line: string }> = {
  logged: {
    title: "Registered at Central Records",
    line: "Your physical request has been registered into central document tracking.",
  },
  pending: {
    title: "In Review",
    line: "Your request has been routed for office action and review.",
  },
  approved: {
    title: "Approved",
    line: "Your request has been approved and is awaiting outgoing release.",
  },
  released: {
    title: "Ready for Release / Pickup",
    line: "Your document or supply release is ready. Please check with the receiving office.",
  },
  closed: {
    title: "Completed",
    line: "Your request has been completed and closed.",
  },
  archived: {
    title: "Completed",
    line: "Your request has been approved and archived.",
  },
  disapproved: {
    title: "Disapproved",
    line: "Your request was disapproved during central review.",
  },
  cancelled: {
    title: "Cancelled",
    line: "Your request was cancelled.",
  },
};

/** Send an optional Brevo milestone email whenever a linked document changes status. */
export function notifyExternalMilestone(
  db: Database,
  documentId: number,
  statusCode: string,
  publicReason?: string,
  origin?: string | null,
): void {
  const meta = PUBLIC_STATUS_MAIL[statusCode];
  if (!meta) return;

  const row = db
    .query<{
      req_code: string;
      requester_email: string | null;
      requester_name: string;
      subject: string;
    }, [number]>(
      `SELECT req_code, requester_email, requester_name, subject
         FROM external_requests WHERE document_id = ?`,
    )
    .get(documentId);
  if (!row?.requester_email) return;

  const lines = [`Request: "${row.subject}"`, meta.line];
  if (publicReason) lines.push(`Reason: ${publicReason}`);

  dispatchIntakeMail(
    row.requester_email,
    row.requester_name,
    row.req_code,
    `MAFAR Update (${row.req_code}): ${meta.title}`,
    meta.title,
    lines,
    origin,
  );
}

function pushMilestone(list: PublicMilestone[], title: string, detail: string | null, at_utc: string) {
  const prev = list.at(-1);
  if (prev && prev.title === title && prev.detail === detail) return;
  list.push({ title, detail, at_utc });
}

/**
 * Sanitized public status projection for /#/track.
 * Never exposes internal officer names, internal remarks, doc_code, or internal files.
 */
export function getPublicTrack(db: Database, rawCode: string): PublicTrackView | "invalid" | null {
  const code = normalizeRequestCode(rawCode);
  if (!code || !REQUEST_CODE_GRAMMAR.test(code)) return "invalid";

  const row = db
    .query<{
      req_code: string;
      request_kind: RequestKind;
      subject: string;
      office_name: string;
      status: "r4_review" | "forwarded_r1" | "registered" | "rejected";
      rejection_reason: string | null;
      document_id: number | null;
      created_at_utc: string;
      forwarded_at_utc: string | null;
      rejected_at_utc: string | null;
      registered_at_utc: string | null;
      doc_status: string | null;
      is_withdrawn: number | null;
      withdrawn_at_utc: string | null;
    }, [string]>(
      `SELECT er.req_code, er.request_kind, er.subject, o.name AS office_name,
              er.status, er.rejection_reason, er.document_id,
              er.created_at_utc, er.forwarded_at_utc, er.rejected_at_utc, er.registered_at_utc,
              ds.code AS doc_status, d.is_withdrawn, d.withdrawn_at_utc
         FROM external_requests er
         JOIN offices o ON o.id = er.office_id
         LEFT JOIN documents d ON d.id = er.document_id
         LEFT JOIN document_statuses ds ON ds.id = d.status_id
        WHERE er.req_code = ?`,
    )
    .get(code);
  if (!row) return null;

  const milestones: PublicMilestone[] = [
    {
      title: "Received at Municipal Office",
      detail: row.office_name,
      at_utc: row.created_at_utc,
    },
  ];

  if (row.forwarded_at_utc) {
    pushMilestone(milestones, "Forwarded to Central Records", "Pending central intake", row.forwarded_at_utc);
  }
  if (row.rejected_at_utc) {
    pushMilestone(milestones, "Returned by Municipal Office", row.rejection_reason, row.rejected_at_utc);
  }
  if (row.registered_at_utc) {
    pushMilestone(milestones, "Registered for Processing", "Entered official document tracking", row.registered_at_utc);
  }

  let terminalReason: string | null = row.rejection_reason;

  if (row.document_id != null) {
    const logs = db
      .query<{ to_status: string; acted_at_utc: string; remarks: string | null }, [number]>(
        `SELECT to_status, acted_at_utc, remarks
           FROM routing_logs
          WHERE document_id = ?
          ORDER BY acted_at_utc ASC, id ASC`,
      )
      .all(row.document_id);

    for (const log of logs) {
      switch (log.to_status) {
        case "pending":
          pushMilestone(milestones, "In Review", "Routed to reviewing office", log.acted_at_utc);
          break;
        case "endorsed":
          pushMilestone(milestones, "Endorsed for Approval", "Elevated for final decision", log.acted_at_utc);
          break;
        case "returned":
          pushMilestone(milestones, "Returned for Correction", "Under revision between offices", log.acted_at_utc);
          break;
        case "approved":
          pushMilestone(milestones, "Approved", "Awaiting outgoing release", log.acted_at_utc);
          break;
        case "disapproved":
          terminalReason = log.remarks ?? terminalReason;
          pushMilestone(milestones, "Disapproved", log.remarks, log.acted_at_utc);
          break;
        case "cancelled":
          terminalReason = log.remarks ?? terminalReason;
          pushMilestone(milestones, "Cancelled", log.remarks, log.acted_at_utc);
          break;
        case "released":
          pushMilestone(milestones, "Ready for Release / Pickup", "Released by Central Records", log.acted_at_utc);
          break;
        case "closed":
          pushMilestone(milestones, "Completed", "Processing closed", log.acted_at_utc);
          break;
        case "archived":
          pushMilestone(milestones, "Completed", "Approved and archived", log.acted_at_utc);
          break;
      }
    }

    if (row.is_withdrawn === 1 && row.withdrawn_at_utc) {
      pushMilestone(milestones, "Withdrawn", "Removed from active processing", row.withdrawn_at_utc);
    }
  }

  if (row.status === "r4_review") {
    return {
      req_code: row.req_code,
      request_kind: row.request_kind,
      subject: row.subject,
      office_name: row.office_name,
      created_at_utc: row.created_at_utc,
      stage_index: 0,
      stopped: false,
      public_stage: "received_r4",
      public_label: "At Municipal Office",
      summary: `Physical request received by ${row.office_name} and currently undergoing initial review.`,
      reason: null,
      milestones,
    };
  }

  if (row.status === "rejected") {
    return {
      req_code: row.req_code,
      request_kind: row.request_kind,
      subject: row.subject,
      office_name: row.office_name,
      created_at_utc: row.created_at_utc,
      stage_index: 0,
      stopped: true,
      public_stage: "rejected",
      public_label: "Returned",
      summary: `Returned by ${row.office_name}.`,
      reason: row.rejection_reason,
      milestones,
    };
  }

  if (row.status === "forwarded_r1") {
    return {
      req_code: row.req_code,
      request_kind: row.request_kind,
      subject: row.subject,
      office_name: row.office_name,
      created_at_utc: row.created_at_utc,
      stage_index: 1,
      stopped: false,
      public_stage: "forwarded_r1",
      public_label: "Forwarded to Central",
      summary: "Screened by the municipal office and forwarded to Central Records for registration.",
      reason: null,
      milestones,
    };
  }

  if (row.is_withdrawn === 1) {
    return {
      req_code: row.req_code,
      request_kind: row.request_kind,
      subject: row.subject,
      office_name: row.office_name,
      created_at_utc: row.created_at_utc,
      stage_index: 2,
      stopped: true,
      public_stage: "cancelled",
      public_label: "Withdrawn",
      summary: "This request was withdrawn from processing.",
      reason: null,
      milestones,
    };
  }

  switch (row.doc_status) {
    case "logged":
    case "pending":
    case "endorsed":
    case "returned":
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 2,
        stopped: false,
        public_stage: "in_review",
        public_label: row.doc_status === "endorsed" ? "For Final Approval" : "In Review",
        summary: "Registered at Central Records and currently undergoing review and approval.",
        reason: null,
        milestones,
      };
    case "approved":
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 3,
        stopped: false,
        public_stage: "approved",
        public_label: "Approved",
        summary: "Approved by the Ministry and awaiting outgoing release.",
        reason: null,
        milestones,
      };
    case "released":
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 3,
        stopped: false,
        public_stage: "ready_for_release",
        public_label: "Ready for Release",
        summary: "Released by Central Records and ready for pickup or final closing.",
        reason: null,
        milestones,
      };
    case "closed":
    case "archived":
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 4,
        stopped: false,
        public_stage: "completed",
        public_label: "Completed",
        summary: "Processing is complete.",
        reason: null,
        milestones,
      };
    case "disapproved":
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 2,
        stopped: true,
        public_stage: "disapproved",
        public_label: "Disapproved",
        summary: "Disapproved during review.",
        reason: terminalReason,
        milestones,
      };
    case "cancelled":
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 2,
        stopped: true,
        public_stage: "cancelled",
        public_label: "Cancelled",
        summary: "This request was cancelled.",
        reason: terminalReason,
        milestones,
      };
    default:
      return {
        req_code: row.req_code,
        request_kind: row.request_kind,
        subject: row.subject,
        office_name: row.office_name,
        created_at_utc: row.created_at_utc,
        stage_index: 2,
        stopped: false,
        public_stage: "in_review",
        public_label: "Processing",
        summary: "Registered at Central Records.",
        reason: null,
        milestones,
      };
  }
}
