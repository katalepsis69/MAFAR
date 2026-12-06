import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { serveStatic } from "hono/bun";
import type { Database } from "bun:sqlite";
import type { AppEnv } from "./env";
import { registerDocumentRoutes } from "./documents.api";
import { registerWorkflowRoutes } from "./workflow.api";
import { registerNotificationRoutes } from "./notify.api";
import { registerReportRoutes } from "./reports.api";
import { registerAdminRoutes } from "./admin.api";
import { registerRequestRoutes } from "./requests.api";
import { ROLES } from "./admin";
import { formatFullName } from "../shared/names";
import { appendAudit } from "./audit";
import { clientIp } from "./net";
import { parseUtc } from "./time";
import {
  createSession,
  destroySession,
  sessionIdOf,
  touchSession,
  validateSession,
} from "./sessions";

const SESSION_COOKIE = "mafarsid";

// FR-OPS-03: Secure is emitted only when the operator declares TLS is terminated in front of the
// process (MAFAR_COOKIE_SECURE=1). Read per request, not at import, so it matches how the other
// MAFAR_* switches are read. Off means a session cookie survives plain http, which is what the
// dev server and a LAN defense need.
const secureFlag = () => (process.env.MAFAR_COOKIE_SECURE === "1" ? "; Secure" : "");

// Routes that are background, not user-initiated (FR-AUTH-06): they must not
// extend the idle deadline or a polling dashboard keeps every session alive.
const POLL_ROUTES = ["/api/notifications/poll"];

export function createApp(db: Database) {
  const app = new Hono<AppEnv>();

  app.use("*", secureHeaders());
  // CSRF: hono ships it; §6.2 requires a token check on all state-changing
  // requests. hono/csrf checks Origin against Host for unsafe methods.
  app.use("*", csrf());

  app.use("*", async (c, next) => {
    c.set("db", db);
    const token = c.req.header("cookie")?.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`))?.[1];
    c.set("sessionToken", token);
    const session = validateSession(db, token);
    c.set("session", session);

    // Idle expiry is decided here, from sessions.last_activity_at_utc (FR-AUTH-05), so no
    // route needs to rewrite the cookie to keep a session alive. That is also why the
    // cookie carries no Expires: a browser-side deadline would cut an active 15-minute
    // session short, and a per-request refresh would let the notification poll keep a
    // session open forever (FR-AUTH-06). Polls therefore only skip the touch, nothing else.
    if (session && !POLL_ROUTES.includes(c.req.path) && !c.req.path.startsWith("/assets/")) {
      touchSession(db, token);
    }

    await next();
  });

  app.get("/api/health", (c) => c.json({ ok: true }));

  app.post("/api/auth/login", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body.username !== "string" ||
      typeof body.password !== "string"
    ) {
      return c.json({ error: "username and password required" }, 400);
    }
    const user = db
      .query<{ id: number; username: string; password_hash: string; is_active: number; is_locked_until: string | null; failed_attempts: number; role: string }, [string]>(
        "SELECT id, username, password_hash, is_active, is_locked_until, failed_attempts, role FROM users WHERE username = ?",
      )
      .get(body.username);

    // FR-AUD-01 and FR-AUD-03: every authentication attempt is recorded, accepted or not,
    // with the client address and the user agent. The password itself never is (§6.2).
    const authAudit = (action: string, ok: boolean, userId: number | null, role: string | null, sessionId: string | null) =>
      appendAudit(db, {
        session_id: sessionId,
        user_id: userId,
        role_snapshot: role,
        action_type: action,
        entity: "users",
        entity_id: userId,
        ip: clientIp(c),
        user_agent: c.req.header("user-agent") ?? null,
        success: ok,
      });

    if (!user) {
      // Recorded against no user id, because the name given does not exist.
      authAudit("LOGIN", false, null, null, null);
      return c.json({ error: "invalid credentials" }, 401);
    }
    const now = Date.now();
    if (user.is_locked_until && parseUtc(user.is_locked_until) > now) {
      authAudit("LOGIN_LOCKED_OUT", false, user.id, user.role, null);
      return c.json({ error: "account locked, try later" }, 423);
    }
    if (!user.is_active) {
      authAudit("LOGIN_DEACTIVATED", false, user.id, user.role, null);
      return c.json({ error: "account deactivated" }, 403);
    }

    const ok = await Bun.password.verify(body.password, user.password_hash);
    if (!ok) {
      const attempts = user.failed_attempts + 1;
      const lockUntil =
        attempts >= 5 ? new Date(now + 15 * 60 * 1000).toISOString() : null;
      db.query(
        `UPDATE users SET failed_attempts = ?, is_locked_until = ? WHERE id = ?`,
      ).run(attempts, lockUntil, user.id);
      authAudit("LOGIN", false, user.id, user.role, null);
      return c.json({ error: "invalid credentials" }, 401);
    }

    db.query(`UPDATE users SET failed_attempts = 0, is_locked_until = NULL WHERE id = ?`).run(user.id);

    const { token } = createSession(
      db,
      user.id,
      clientIp(c),
      c.req.header("user-agent") ?? null,
    );
    // Session cookie, no Expires: the server decides idleness (FR-AUTH-05), the browser does
    // not. SameSite=Strict and HttpOnly are the §6.2 requirements and are always on. Secure is
    // emitted only when the operator declares that TLS is terminated in front (FR-OPS-03);
    // setting it blindly would drop every session on the plain-http dev and LAN origins this
    // project is run on, which is why Q-14 has to be answered before it goes on.
    c.header(
      "set-cookie",
      `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict${secureFlag()}`,
    );
    authAudit("LOGIN", true, user.id, user.role, sessionIdOf(token));
    return c.json({ ok: true });
  });

  app.post("/api/auth/logout", (c) => {
    const session = c.get("session");
    appendAudit(db, {
      session_id: sessionIdOf(c.get("sessionToken")),
      user_id: session?.id ?? null,
      role_snapshot: session?.role ?? null,
      action_type: "LOGOUT",
      entity: "users",
      entity_id: session?.id ?? null,
      ip: clientIp(c),
      user_agent: c.req.header("user-agent") ?? null,
    });
    destroySession(db, c.get("sessionToken"));
    c.header("set-cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict${secureFlag()}; Max-Age=0`);
    return c.json({ ok: true });
  });

  app.get("/api/auth/me", (c) => {
    const session = c.get("session");
    if (!session) return c.json({ error: "unauthenticated" }, 401);
    return c.json(session);
  });

  // Self-service sign-up (Q-15). Users pick their role and open office on creation;
  // defaults to R4 when omitted so programmatic callers without a role stay Municipal Officer.
  // IT Personnel can still adjust role and office afterwards under FR-ADM-01.
  app.get("/api/auth/offices", (c) =>
    c.json(
      db
        .query("SELECT id, name, code, level FROM offices WHERE is_active = 1 ORDER BY level, name")
        .all(),
    ),
  );

  app.post("/api/auth/signup", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body.username !== "string" ||
      typeof body.full_name !== "string" ||
      typeof body.password !== "string" ||
      typeof body.office_id !== "number"
    ) {
      return c.json({ error: "username, full name, password and office are all required" }, 400);
    }
    const username = body.username.trim();
    const fullName = formatFullName(body.full_name);
    const role = typeof body.role === "string" ? body.role.trim() : "R4";
    if (!username || !fullName) {
      return c.json({ error: "Username and full name are both required." }, 422);
    }
    if (!ROLES.includes(role as (typeof ROLES)[number])) {
      return c.json({ error: "Pick a valid role from the list." }, 422);
    }
    if (body.password.length < 10) {
      // Same minimum the admin-created path enforces, so a self-made account is not a
      // weaker door than an assigned one (§6.2).
      return c.json({ error: "The password must be at least 10 characters." }, 422);
    }
    const office = db
      .query<{ id: number }, [number]>("SELECT id FROM offices WHERE id = ? AND is_active = 1")
      .get(body.office_id);
    if (!office) {
      return c.json({ error: "Pick an open office from the directory (FR-DOC-04)." }, 422);
    }

    const hash = await Bun.password.hash(body.password, { algorithm: "argon2id" });
    let id = 0;
    try {
      id = (
        db
          .query<{ id: number }, [string, string, string, string, number]>(
            `INSERT INTO users (username, full_name, password_hash, role, office_id)
             VALUES (?, ?, ?, ?, ?) RETURNING id`,
          )
          .get(username, fullName, hash, role, body.office_id)!
      ).id;
    } catch (e) {
      if (String(e).includes("UNIQUE")) {
        return c.json({ error: `The username "${username}" is taken.` }, 409);
      }
      throw e;
    }

    appendAudit(db, {
      session_id: null,
      user_id: id,
      role_snapshot: role,
      action_type: "ACCOUNT_SIGNUP",
      entity: "users",
      entity_id: id,
      new: { username, role, office_id: body.office_id },
      ip: clientIp(c),
      user_agent: c.req.header("user-agent") ?? null,
      success: true,
    });
    return c.json({ ok: true, id, username, role }, 201);
  });

  registerDocumentRoutes(app);
  registerWorkflowRoutes(app);
  registerNotificationRoutes(app);
  registerReportRoutes(app);
  registerAdminRoutes(app);
  registerRequestRoutes(app);

  // §2.1: production is one process serving both the API and the SPA. Off by default
  // because the dev flow serves the shell from Vite and only proxies /api, and an empty
  // or stale dist must not answer for the app. MAFAR_DIST_DIR moves the built output
  // (tests point it at a temp directory); it defaults to ./dist beside package.json.
  if (process.env.MAFAR_SERVE_DIST === "1") {
    const distRoot = process.env.MAFAR_DIST_DIR ?? "dist";
    // The API keeps a JSON 404: without this, an unknown /api/* path would fall
    // through to the shell below and answer HTML.
    app.all("/api/*", (c) => c.json({ error: "not found" }, 404));
    // Built files, served as they are; a miss falls through to the next handler.
    app.get("*", serveStatic({ root: distRoot }));
    // Vite emits hashed asset names, so every remaining miss is a client route (an S-xx
    // deep link): the shell answers anything the file system does not hold.
    app.get("*", serveStatic({ root: distRoot, rewriteRequestPath: () => "/index.html" }));
  }

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
