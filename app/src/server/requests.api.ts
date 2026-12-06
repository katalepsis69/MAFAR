import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireRole, requireSession } from "./guards";
import { clientIp, requestOrigin } from "./net";
import { qrPng } from "./qr";
import { sessionIdOf } from "./sessions";
import {
  IntakeReject,
  createPhysicalIntake,
  forwardIntakeToR1,
  getIntakeRequest,
  getPublicTrack,
  listIntakeRequests,
  rejectIntakeRequest,
} from "./requests";

const PUBLIC_TRACK_WINDOW_MS = 60_000;
const PUBLIC_TRACK_MAX = 30;
const trackHits = new Map<string, number[]>();

export function resetPublicTrackRateLimit(): void {
  trackHits.clear();
}

function allowPublicTrack(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - PUBLIC_TRACK_WINDOW_MS;
  const recent = (trackHits.get(ip) ?? []).filter((t) => t > cutoff);
  if (recent.length >= PUBLIC_TRACK_MAX) {
    trackHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  trackHits.set(ip, recent);
  return true;
}

/** Walk-in physical intake (R4 -> R1) and public milestone tracker (/api/public/track). */
export function registerRequestRoutes(app: Hono<AppEnv>) {
  app.get("/api/public/track/:code", (c) => {
    const ip = clientIp(c) ?? "unknown";
    if (!allowPublicTrack(ip)) {
      return c.json({ error: "Too many lookup attempts. Wait a minute and try again." }, 429);
    }
    const result = getPublicTrack(c.get("db"), c.req.param("code") ?? "");
    if (result === "invalid") {
      return c.json(
        { error: "Enter a valid tracking code (for example, REQ-2026-00001-K9X2)." },
        400,
      );
    }
    if (!result) {
      return c.json({ error: "No request was found with that tracking code." }, 404);
    }
    return c.json({ request: result });
  });

  app.get("/api/intake", requireSession, requireRole("R1", "R2", "R4", "R6"), (c) => {
    const status = c.req.query("status");
    const items = listIntakeRequests(c.get("db"), c.get("session")!, status);
    return c.json({ requests: items });
  });

  app.get("/api/intake/:code", requireSession, requireRole("R1", "R2", "R4", "R6"), (c) => {
    const item = getIntakeRequest(c.get("db"), c.get("session")!, c.req.param("code") ?? "");
    if (!item) return c.json({ error: "No physical request with that code is visible to you." }, 404);
    return c.json({ request: item });
  });

  app.get("/api/intake/:code/qr", requireSession, requireRole("R1", "R2", "R4", "R6"), async (c) => {
    const item = getIntakeRequest(c.get("db"), c.get("session")!, c.req.param("code") ?? "");
    if (!item) return c.json({ error: "No physical request with that code is visible to you." }, 404);
    const origin = requestOrigin(c);
    const payload = origin
      ? `${origin.replace(/\/+$/, "")}/#/track?code=${encodeURIComponent(item.req_code)}`
      : item.req_code;
    const png = await qrPng(payload);
    return new Response(new Uint8Array(png), {
      headers: {
        "content-type": "image/png",
        "cache-control": "private, max-age=3600",
      },
    });
  });

  app.post("/api/intake", requireSession, requireRole("R4"), async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body) return c.json({ error: "expected a JSON body" }, 400);
    try {
      const created = createPhysicalIntake(c.get("db"), c.get("session")!, body, {
        session_id: sessionIdOf(c.get("sessionToken")),
        ip: clientIp(c),
        user_agent: c.req.header("user-agent") ?? null,
        origin: requestOrigin(c),
      });
      return c.json({ request: created }, 201);
    } catch (e) {
      if (e instanceof IntakeReject) {
        return c.json({ error: e.message, fields: e.fields }, e.status as never);
      }
      throw e;
    }
  });

  app.post("/api/intake/:code/forward", requireSession, requireRole("R4"), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    try {
      const updated = forwardIntakeToR1(
        c.get("db"),
        c.get("session")!,
        c.req.param("code") ?? "",
        typeof body?.notes === "string" ? body.notes : "",
        {
          session_id: sessionIdOf(c.get("sessionToken")),
          ip: clientIp(c),
          user_agent: c.req.header("user-agent") ?? null,
          origin: requestOrigin(c),
        },
      );
      return c.json({ request: updated });
    } catch (e) {
      if (e instanceof IntakeReject) {
        return c.json({ error: e.message, fields: e.fields }, e.status as never);
      }
      throw e;
    }
  });

  app.post("/api/intake/:code/reject", requireSession, requireRole("R4"), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    try {
      const updated = rejectIntakeRequest(
        c.get("db"),
        c.get("session")!,
        c.req.param("code") ?? "",
        typeof body?.reason === "string" ? body.reason : "",
        {
          session_id: sessionIdOf(c.get("sessionToken")),
          ip: clientIp(c),
          user_agent: c.req.header("user-agent") ?? null,
          origin: requestOrigin(c),
        },
      );
      return c.json({ request: updated });
    } catch (e) {
      if (e instanceof IntakeReject) {
        return c.json({ error: e.message, fields: e.fields }, e.status as never);
      }
      throw e;
    }
  });
}
