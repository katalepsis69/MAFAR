import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireSession } from "./guards";
import { clientIp } from "./net";
import { sessionIdOf } from "./sessions";
import { allowedActions } from "./policy";
import { buildScope, metadataSchema, WITHDRAWN_VISIBLE_ROLES } from "./documents";
import { applyTransition, editMetadata, respondAsRecipient, withdrawDocument, TransitionReject } from "./workflow";

/** Workflow actions on one document (FR-WF-01 to 07, UC-02, FR-DOC-06, FR-DOC-07). */
export function registerWorkflowRoutes(app: Hono<AppEnv>) {
  app.post("/api/documents/:code/transition", requireSession, async (c) => {
    const user = c.get("session")!;
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body.action !== "string") {
      return c.json({ error: "action is required" }, 400);
    }
    try {
      const result = applyTransition(
        c.get("db"),
        user,
        (c.req.param("code") ?? "").toUpperCase(),
        {
          action: body.action as never,
          remarks: typeof body.remarks === "string" ? body.remarks : undefined,
          recipient_office_ids: Array.isArray(body.recipient_office_ids)
            ? body.recipient_office_ids.map(Number)
            : undefined,
          recipient_assignments: Array.isArray(body.recipient_assignments)
            ? body.recipient_assignments
                .map((a: { office_id?: unknown; user_id?: unknown }) => ({
                  office_id: Number(a?.office_id),
                  user_id: Number(a?.user_id),
                }))
                .filter((a: { office_id: number; user_id: number }) => Number.isInteger(a.office_id) && Number.isInteger(a.user_id))
            : undefined,
          information_office_ids: Array.isArray(body.information_office_ids)
            ? body.information_office_ids.map(Number)
            : undefined,
          endorse_to_office_id:
            typeof body.endorse_to_office_id === "number" ? body.endorse_to_office_id : undefined,
        },
        {
          session_id: sessionIdOf(c.get("sessionToken")),
          ip: clientIp(c),
          user_agent: c.req.header("user-agent") ?? null,
        },
      );
      return c.json(result);
    } catch (e) {
      if (e instanceof TransitionReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.post("/api/documents/:code/respond", requireSession, async (c) => {
    const user = c.get("session")!;
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      (body.response !== "acted" && body.response !== "noted" && body.response !== "returned")
    ) {
      return c.json({ error: "response must be acted, noted, or returned" }, 400);
    }
    try {
      const result = respondAsRecipient(
        c.get("db"),
        user,
        (c.req.param("code") ?? "").toUpperCase(),
        {
          response: body.response,
          remarks: typeof body.remarks === "string" ? body.remarks : undefined,
        },
        {
          session_id: sessionIdOf(c.get("sessionToken")),
          ip: clientIp(c),
          user_agent: c.req.header("user-agent") ?? null,
        },
      );
      return c.json(result);
    } catch (e) {
      if (e instanceof TransitionReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  // What this user may do to this document, so the UI renders real buttons rather than a
  // guess the server would reject anyway (FR-WF-03, §7.7).
  app.get("/api/documents/:code/actions", requireSession, (c) => {
    const user = c.get("session")!;
    const scope = buildScope(user);
    const withdrawnClause = WITHDRAWN_VISIBLE_ROLES.has(user.role) ? "1 = 1" : "d.is_withdrawn = 0";
    const row = c
      .get("db")
      .query<{ status: string; is_withdrawn: number }, (string | number)[]>(
        `SELECT ds.code AS status, d.is_withdrawn
           FROM documents d JOIN document_statuses ds ON ds.id = d.status_id
          WHERE d.doc_code = ? AND ${withdrawnClause} AND ${scope.clause}`,
      )
      .get((c.req.param("code") ?? "").toUpperCase(), ...scope.params);
    if (!row) return c.json({ error: "no document with that code is visible to you" }, 404);
    const rules = row.is_withdrawn ? [] : allowedActions(user.role, row.status as never);
    return c.json({
      status: row.status,
      actions: rules.map((r) => ({
        action: r.action,
        label: r.label,
        to: r.to,
        requires: r.requires,
      })),
    });
  });

  app.patch("/api/documents/:code", requireSession, async (c) => {
    const user = c.get("session")!;
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    // Validated here rather than trusted onward: every field below reaches an UPDATE, and an
    // out-of-range priority or classification would hit the column CHECK and surface as a 500
    // (FR-DOC-06). Unknown keys are dropped, so a stray field cannot name a column.
    const parsed = metadataSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "the form has problems",
          fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
        422,
      );
    }
    try {
      const result = editMetadata(c.get("db"), user, (c.req.param("code") ?? "").toUpperCase(), parsed.data, {
        session_id: sessionIdOf(c.get("sessionToken")),
        ip: clientIp(c),
        user_agent: c.req.header("user-agent") ?? null,
      });
      return c.json(result);
    } catch (e) {
      if (e instanceof TransitionReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.post("/api/documents/:code/withdraw", requireSession, async (c) => {
    const user = c.get("session")!;
    const body = await c.req.json().catch(() => ({}));
    try {
      const result = withdrawDocument(
        c.get("db"),
        user,
        (c.req.param("code") ?? "").toUpperCase(),
        typeof body?.reason === "string" ? body.reason : "",
        {
          session_id: sessionIdOf(c.get("sessionToken")),
          ip: clientIp(c),
          user_agent: c.req.header("user-agent") ?? null,
        },
      );
      return c.json(result);
    } catch (e) {
      if (e instanceof TransitionReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });
}