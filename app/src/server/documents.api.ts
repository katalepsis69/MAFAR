import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireRole, requireSession } from "./guards";
import { readStored, FileReject } from "./files";
import { clientIp, requestOrigin } from "./net";
import { sessionIdOf } from "./sessions";
import { qrPayload, qrPng, labelHtml } from "./qr";
import { slipHtml, slipRows } from "./slip";
import { appendAudit } from "./audit";
import { CODE_GRAMMAR } from "../shared/grammar";
import {
  listDocuments,
  bucketCounts,
  monthlyTrend,
  queueCounts,
  getDocumentByCode,
  canSeeDocument,
  parseRegistration,
  registerDocument,
  addAttachments,
  RejectRequest,
  type ListFilters,
} from "./documents";

function filtersFrom(url: URL): ListFilters {
  const q = url.searchParams;
  const officeRaw = q.get("office_id");
  const officeId = officeRaw ? Number(officeRaw) : undefined;
  return {
    q: q.get("q") ?? undefined,
    tag: q.get("tag") ?? undefined,
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
    status: (q.get("status") as ListFilters["status"]) ?? undefined,
    typeCode: q.get("type") ?? undefined,
    classification: q.get("classification") ?? undefined,
    officeId: officeId && Number.isInteger(officeId) && officeId > 0 ? officeId : undefined,
    priority: (q.get("priority") as ListFilters["priority"]) ?? undefined,
    coa: q.get("coa") === "1",
    officeQueue: q.get("queue") === "1",
    includeWithdrawn: q.get("withdrawn") === "1",
    toMe: q.get("to_me") === "1",
    fromMe: q.get("from_me") === "1",
    statusCode: q.get("status_code") ?? undefined,
    limit: q.get("limit") ? Number(q.get("limit")) : undefined,
    offset: q.get("offset") ? Number(q.get("offset")) : undefined,
  };
}

function manilaTodayUtc(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Everything the document screens call. One module per concern: HTTP lives here, the
 *  scoped queries and the registration transaction live in `documents.ts`. */
export function registerDocumentRoutes(app: Hono<AppEnv>) {
  app.get("/api/documents", requireSession, (c) => {
    const user = c.get("session")!;
    const { rows, limit, offset } = listDocuments(c.get("db"), user, filtersFrom(new URL(c.req.url)));
    return c.json({ documents: rows, limit, offset });
  });

  app.get("/api/dashboard", requireSession, (c) => {
    const user = c.get("session")!;
    const db = c.get("db");
    const queue = listDocuments(db, user, { officeQueue: true, limit: 50 });
    return c.json({
      buckets: bucketCounts(db, user),
      trend: monthlyTrend(db, user),
      queue: queue.rows,
      queueCounts: queueCounts(db, user, manilaTodayUtc()),
    });
  });

  app.get("/api/documents/:code", requireSession, (c) => {
    const user = c.get("session")!;
    const requested = (c.req.param("code") ?? "").toUpperCase();
    const doc = getDocumentByCode(c.get("db"), user, requested);
    // Out of scope and nonexistent answer identically on purpose: a different message
    // would confirm that another office's record exists (FR-AUTH-04).
    if (!doc) {
      // A well-formed code that resolves to nothing is a label this system never issued, or
      // one belonging to another office. FR-QR-05 requires the attempt to be logged.
      if (CODE_GRAMMAR.test(requested)) {
        appendAudit(c.get("db"), {
          session_id: sessionIdOf(c.get("sessionToken")),
          user_id: user.id,
          role_snapshot: user.role,
          action_type: "SCAN_UNREGISTERED",
          entity: "documents",
          doc_code: requested,
          ip: clientIp(c),
          user_agent: c.req.header("user-agent") ?? null,
          success: false,
        });
      }
      return c.json({ error: "no document with that code is visible to you" }, 404);
    }
    return c.json({ document: doc });
  });

  app.post("/api/documents", requireSession, requireRole("R1"), async (c) => {
    const user = c.get("session")!;
    const body = await c.req.parseBody({ all: true }).catch(() => null);
    if (!body) return c.json({ error: "expected a multipart form" }, 400);

    const raw = body.payload;
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(typeof raw === "string" ? raw : "null");
    } catch {
      return c.json({ error: "payload must be JSON" }, 400);
    }

    const rawFiles = body.files;
    const files = (Array.isArray(rawFiles) ? rawFiles : rawFiles ? [rawFiles] : []).filter(
      (f): f is File => f instanceof File,
    );

    try {
      const form = parseRegistration(parsedBody);
      const result = await registerDocument(c.get("db"), user, form, files, {
        // sessionIdOf, never the cookie: the audit trail is append-only and readable by
        // IT Personnel, so a raw token in it would be a usable credential (FR-AUD-01, §6.2).
        session_id: sessionIdOf(c.get("sessionToken")),
        ip: clientIp(c),
        user_agent: c.req.header("user-agent") ?? null,
      });
      return c.json(result, 201);
    } catch (e) {
      if (e instanceof RejectRequest) {
        return c.json({ error: "the form has problems", fields: e.fields }, 422);
      }
      if (e instanceof FileReject) {
        // 413 for the stated size limit, 415 for a file whose bytes are not what it claims.
        return c.json({ error: e.message }, e.kind === "size" ? 413 : 415);
      }
      throw e;
    }
  });

  app.post("/api/documents/:code/attachments", requireSession, requireRole("R1"), async (c) => {
    const user = c.get("session")!;
    const code = (c.req.param("code") ?? "").toUpperCase();
    const body = await c.req.parseBody({ all: true }).catch(() => null);
    if (!body) return c.json({ error: "expected a multipart form" }, 400);
    const rawFiles = body.files;
    const files = (Array.isArray(rawFiles) ? rawFiles : rawFiles ? [rawFiles] : []).filter(
      (f): f is File => f instanceof File,
    );
    try {
      const result = await addAttachments(c.get("db"), user, code, files, {
        session_id: sessionIdOf(c.get("sessionToken")),
        ip: clientIp(c),
        user_agent: c.req.header("user-agent") ?? null,
      });
      return c.json(result, 201);
    } catch (e) {
      if (e instanceof RejectRequest) {
        const first = e.fields[0];
        const status = first?.path === "doc_code" ? 404 : first?.message.includes("Only the Record Officer") ? 403 : 422;
        return c.json({ error: first?.message ?? "could not attach files", fields: e.fields }, status as never);
      }
      if (e instanceof FileReject) {
        return c.json({ error: e.message }, e.kind === "size" ? 413 : 415);
      }
      throw e;
    }
  });

  // QR image for the record screen and the label (FR-QR-01). Encodes the authenticated
  // record URL when the request origin is known, or the bare code otherwise (FR-QR-06).
  app.get("/api/documents/:code/qr.png", requireSession, async (c) => {
    const user = c.get("session")!;
    const code = (c.req.param("code") ?? "").toUpperCase();
    const doc = getDocumentByCode(c.get("db"), user, code);
    if (!doc) return c.json({ error: "no document with that code is visible to you" }, 404);
    const png = await qrPng(qrPayload(code, requestOrigin(c)));
    return new Response(png, {
      headers: { "content-type": "image/png", "cache-control": "private, no-store" },
    });
  });

  // The printable label (FR-QR-04). Stock size is Q-11 and comes from the environment, so
  // the hand-over sets it once the agency's label roll is measured rather than guessing here.
  app.get("/api/documents/:code/label", requireSession, async (c) => {
    const user = c.get("session")!;
    const code = (c.req.param("code") ?? "").toUpperCase();
    const doc = getDocumentByCode(c.get("db"), user, code);
    if (!doc) return c.json({ error: "no document with that code is visible to you" }, 404);
    const png = await qrPng(qrPayload(code, requestOrigin(c)));
    const dataUrl = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
    const html = labelHtml({
      code,
      title: String(doc.title ?? ""),
      type: String(doc.type_code ?? ""),
      qrDataUrl: dataUrl,
      stock: process.env.MAFAR_LABEL_STOCK ?? "50mm 25mm",
    });
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  });

  // The routing slip: the sheet a document physically travels with, built from the rows the
  // workflow already wrote. Read-only like the label, so scanning or printing cannot move a
  // record (FR-QR-06).
  app.get("/api/documents/:code/slip", requireSession, async (c) => {
    const user = c.get("session")!;
    const code = (c.req.param("code") ?? "").toUpperCase();
    const doc = getDocumentByCode(c.get("db"), user, code);
    if (!doc) return c.json({ error: "no document with that code is visible to you" }, 404);
    const { holders, chain } = slipRows(c.get("db"), doc.id);
    let qrDataUrl: string | null = null;
    try {
      const png = await qrPng(qrPayload(code, requestOrigin(c)));
      qrDataUrl = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
    } catch {
      // A slip without the code image still identifies the record by its printed number.
    }
    const html = slipHtml({
      code,
      title: String(doc.title ?? ""),
      type: String(doc.type_name ?? doc.type_code ?? ""),
      classification: String(doc.classification ?? ""),
      priority: String(doc.priority ?? ""),
      sender: doc.sender_name ?? null,
      dateOfLetter: doc.date_of_letter ?? null,
      receivedDate: String(doc.received_date ?? ""),
      dueDate: doc.due_date ?? null,
      registeredByName: String(doc.registered_by_name ?? ""),
      holders,
      chain,
      qrDataUrl,
    });
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  });

  app.get("/api/attachments/:storedName", requireSession, (c) => {
    const db = c.get("db");
    const user = c.get("session")!;
    const storedName = c.req.param("storedName") ?? "";

    const row = db
      .query<{ document_id: number; original_name: string; mime: string; doc_code: string }, [string]>(
        `SELECT a.document_id, a.original_name, a.mime, d.doc_code
           FROM attachments a JOIN documents d ON d.id = a.document_id
          WHERE a.stored_name = ?`,
      )
      .get(storedName);
    if (!row) return c.json({ error: "no such attachment" }, 404);
    if (!canSeeDocument(db, user, row.document_id)) {
      return c.json({ error: "this attachment belongs to a document outside your scope" }, 403);
    }

    const bytes = readStored(db, storedName);
    if (!bytes) return c.json({ error: "the stored file is missing on disk" }, 410);

    appendAudit(db, {
      session_id: sessionIdOf(c.get("sessionToken")),
      user_id: user.id,
      role_snapshot: user.role,
      action_type: "FILE_ACCESS",
      entity: "attachments",
      entity_id: row.document_id,
      doc_code: row.doc_code,
      new: { stored_name: storedName, original_name: row.original_name },
      ip: clientIp(c),
      user_agent: c.req.header("user-agent") ?? null,
    });

    return new Response(bytes, {
      headers: {
        "content-type": row.mime,
        "content-disposition": `inline; filename="${row.original_name.replace(/"/g, "")}"`,
        "cache-control": "private, no-store",
      },
    });
  });
}