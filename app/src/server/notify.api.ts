import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireSession } from "./guards";
import { unreadFor, markRead, runSweep } from "./notify";

/** S-13 and the bell (FR-NOT-06, FR-NOT-07). */
export function registerNotificationRoutes(app: Hono<AppEnv>) {
  // The path must match POLL_ROUTES in app.ts: this request is background, so it never
  // extends the idle deadline. Otherwise a polling dashboard keeps every session alive and
  // FR-AUTH-05 is decorative (acceptance criterion 10).
  app.get("/api/notifications/poll", requireSession, (c) => {
    const user = c.get("session")!;
    const { count, items } = unreadFor(c.get("db"), user.id, 20);
    return c.json({ unread: count, items });
  });

  app.get("/api/notifications", requireSession, (c) => {
    const user = c.get("session")!;
    const all = c.req.query("all") === "1";
    const db = c.get("db");
    if (all) {
      return c.json({
        items: db
          .query<Record<string, string | number | null>, [number, number]>(
            `SELECT n.id, n.message, n.type, n.read_at_utc, n.created_at_utc, d.doc_code
               FROM notifications n LEFT JOIN documents d ON d.id = n.document_id
              WHERE n.user_id = ? ORDER BY n.id DESC LIMIT ?`,
          )
          .all(user.id, 200),
      });
    }
    return c.json(unreadFor(db, user.id, 200));
  });

  app.post("/api/notifications/read", requireSession, async (c) => {
    const user = c.get("session")!;
    const body = await c.req.json().catch(() => ({}));
    const id = body?.id;
    const changed = markRead(c.get("db"), user.id, id === "all" || id == null ? "all" : Number(id));
    return c.json({ marked: changed });
  });

  // Manual sweep run for IT Personnel and the demo, so the sweep is demonstrable on the
  // defence day without waiting for the interval (FR-NOT-07, acceptance criterion 6).
  app.post("/api/notifications/sweep", requireSession, (c) => {
    const user = c.get("session")!;
    if (!["R1", "R2", "R6"].includes(user.role)) {
      return c.json({ error: "only Record Officer, IT Personnel and the Director may run the sweep" }, 403);
    }
    return c.json(runSweep(c.get("db")));
  });
}
