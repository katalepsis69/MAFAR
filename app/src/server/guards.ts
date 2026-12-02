import type { Context, Next } from "hono";
import type { AppEnv } from "./env";

/**
 * Session and role guards (FR-AUTH-03). A page is enforced here, on the server, so
 * hiding a button is never the control.
 */
export async function requireSession(c: Context<AppEnv>, next: Next) {
  if (!c.get("session")) {
    return c.json({ error: "unauthenticated" }, 401);
  }
  await next();
}

/** Allow only the listed roles. Everything else gets a rejection, not a hidden page. */
export function requireRole(...roles: string[]) {
  const allowed = new Set(roles);
  return async (c: Context<AppEnv>, next: Next) => {
    const session = c.get("session");
    if (!session) return c.json({ error: "unauthenticated" }, 401);
    if (!allowed.has(session.role)) {
      return c.json({ error: "your role cannot do this" }, 403);
    }
    await next();
  };
}