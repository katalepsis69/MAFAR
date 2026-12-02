import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireSession, requireRole } from "./guards";
import { clientIp } from "./net";
import {
  listAccounts,
  createAccount,
  setAccountActive,
  updateAccount,
  changeOwnPassword,
  referenceData,
  createType,
  setType,
  saveOffice,
  queryAudit,
  snapshot,
  listSnapshots,
  dbFingerprint,
  AdminReject,
} from "./admin";

/** S-10 User Management, S-11 Maintenance, S-12 My Account (FR-ADM-01 to 04, FR-AUTH-08). */
export function registerAdminRoutes(app: Hono<AppEnv>) {
  const it = requireRole("R2");

  app.get("/api/accounts", requireSession, it, (c) => c.json({ accounts: listAccounts(c.get("db")) }));

  app.post("/api/accounts", requireSession, it, async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    try {
      const r = await createAccount(
        c.get("db"),
        c.get("session")!,
        {
          username: String(body.username ?? ""),
          full_name: String(body.full_name ?? ""),
          role: String(body.role ?? ""),
          office_id: Number(body.office_id),
          password: String(body.password ?? ""),
        },
        { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
      );
      return c.json(r, 201);
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.post("/api/accounts/:id/active", requireSession, it, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    try {
      return c.json(
        setAccountActive(
          c.get("db"),
          c.get("session")!,
          Number(c.req.param("id")),
          Boolean(body?.is_active),
          { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
        ),
      );
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.patch("/api/accounts/:id", requireSession, it, async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    try {
      return c.json(
        updateAccount(
          c.get("db"),
          c.get("session")!,
          Number(c.req.param("id")),
          {
            role: typeof body.role === "string" ? body.role : undefined,
            office_id: typeof body.office_id === "number" ? body.office_id : undefined,
            unlock: body.unlock === true,
          },
          { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
        ),
      );
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  // Any signed-in user, their own password only (FR-AUTH-08).
  app.post("/api/account/password", requireSession, async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    try {
      const r = await changeOwnPassword(
        c.get("db"),
        c.get("session")!,
        String(body.current ?? ""),
        String(body.next ?? ""),
        { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
      );
      return c.json(r);
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.get("/api/reference", requireSession, (c) => c.json(referenceData(c.get("db"))));

  app.post("/api/reference/types", requireSession, it, async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    try {
      return c.json(
        createType(
          c.get("db"),
          c.get("session")!,
          {
            name: String(body.name ?? ""),
            prefix: String(body.prefix ?? ""),
            is_coa: Boolean(body.is_coa),
          },
          { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
        ),
        201,
      );
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.patch("/api/reference/types/:id", requireSession, it, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    try {
      return c.json(
        setType(
          c.get("db"),
          c.get("session")!,
          Number(c.req.param("id")),
          {
            name: typeof body?.name === "string" ? body.name : undefined,
            is_coa: body?.is_coa === undefined ? undefined : Boolean(body.is_coa),
            is_active: body?.is_active === undefined ? undefined : Boolean(body.is_active),
          },
          { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
        ),
      );
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  // FR-ADM-02: the office directory behind every sender and recipient picker (FR-DOC-04).
  app.post("/api/reference/offices", requireSession, it, async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    try {
      return c.json(
        saveOffice(
          c.get("db"),
          c.get("session")!,
          typeof body.id === "number" ? body.id : null,
          {
            name: String(body.name ?? ""),
            code: String(body.code ?? ""),
            level: String(body.level ?? ""),
            is_active: body.is_active === undefined ? undefined : Boolean(body.is_active),
          },
          { ip: clientIp(c), user_agent: c.req.header("user-agent") ?? null, token: c.get("sessionToken") },
        ),
        typeof body.id === "number" ? 200 : 201,
      );
    } catch (e) {
      if (e instanceof AdminReject) return c.json({ error: e.message }, e.status as never);
      throw e;
    }
  });

  app.get("/api/audit", requireSession, requireRole("R2", "R6"), (c) => {
    const q = c.req.query();
    return c.json({
      rows: queryAudit(c.get("db"), {
        doc_code: q.doc_code,
        user_id: q.user_id ? Number(q.user_id) : undefined,
        action: q.action,
        from: q.from,
        to: q.to,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    });
  });

  app.get("/api/system", requireSession, requireRole("R2"), (c) =>
    c.json({
      ...dbFingerprint(c.get("db")),
      backups: listSnapshots(),
      files_dir: process.env.MAFAR_FILES_DIR ?? "data/uploads",
      trust_proxy: process.env.MAFAR_TRUST_PROXY === "1",
    }),
  );

  app.post("/api/system/snapshot", requireSession, requireRole("R2"), (c) => {
    const r = snapshot(c.get("db"), c.get("session")!, {
      ip: clientIp(c),
      user_agent: c.req.header("user-agent") ?? null,
      token: c.get("sessionToken"),
    });
    if (!r.ok) return c.json({ error: r.message }, r.code as never);
    return c.json(r);
  });
}