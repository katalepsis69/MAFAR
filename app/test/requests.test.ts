import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../src/server/app";
import { openDb } from "../src/server/db";
import { createSession } from "../src/server/sessions";
import { resetPublicTrackRateLimit } from "../src/server/requests.api";
import { REQUEST_CODE_GRAMMAR, normalizeRequestCode } from "../src/shared/requests";

const ORIGIN = "http://localhost";

let root: string;
let db: ReturnType<typeof openDb>;
let app: ReturnType<typeof createApp>;

const ids: Record<string, number> = {};

function cookieFor(userId: number): string {
  const { token } = createSession(db, userId, "127.0.0.1", "test-agent");
  return `mafarsid=${token}`;
}

async function reqJson(
  method: string,
  urlPath: string,
  userId: number | null,
  body?: unknown,
) {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (userId != null) headers.cookie = cookieFor(userId);
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await app.request(`${ORIGIN}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> };
}

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), "mafar-req-"));
  process.env.MAFAR_FILES_DIR = path.join(root, "uploads");
  db = openDb(path.join(root, "test.db"));
  app = createApp(db);

  db.query(
    `INSERT INTO offices (id, name, code, level) VALUES
      (1, 'Ministry, Finance Division', 'MIN-FIN', 'ministry'),
      (2, 'MAFAR Shariff Sayk', 'MO-SAYK', 'municipal'),
      (3, 'MAFAR Datu Odin', 'MO-DOS', 'municipal')`,
  ).run();

  const hash = await Bun.password.hash("panel2026", { algorithm: "argon2id" });
  const addUser = (username: string, fullName: string, role: string, officeId: number) =>
    db
      .query<{ id: number }, [string, string, string, string, number]>(
        `INSERT INTO users (username, full_name, password_hash, role, office_id)
         VALUES (?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(username, fullName, hash, role, officeId)!.id;

  ids.ro = addUser("ro", "Rosa Dela Cruz", "R1", 1);
  ids.mo1 = addUser("mo1", "Marisol Bantuas", "R4", 2);
  ids.mo2 = addUser("mo2", "Datu Officer", "R4", 3);
  ids.fin = addUser("fin", "Ferdinand Lim", "R3", 1);
  ids.dir = addUser("dir", "Director Reyes", "R6", 1);
});

afterAll(() => {
  delete process.env.MAFAR_FILES_DIR;
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe("physical intake and public tracking (User -> R4 -> R1 -> MAFAR DMS)", () => {
  test("normalizeRequestCode accepts bare codes and QR URLs and rejects invalid values", () => {
    expect(normalizeRequestCode("req-2026-00001-k9x2")).toBe("REQ-2026-00001-K9X2");
    expect(
      normalizeRequestCode("https://mafar.example.com/#/track?code=req-2026-00001-k9x2"),
    ).toBe("REQ-2026-00001-K9X2");
    expect(normalizeRequestCode("REQ-2026-00001-0000")).toBeNull();
    expect(normalizeRequestCode("MAFAR-LTR-2026-00001")).toBeNull();
  });

  test("only R4 can log physical intake and another municipal office cannot see or mutate it", async () => {
    const denied = await reqJson("POST", "/api/intake", ids.ro, {
      requester_name: "Ali Hassan",
      requester_phone: "09171234567",
      request_kind: "Supplies",
      subject: "Seedling support",
    });
    expect(denied.status).toBe(403);

    const bad = await reqJson("POST", "/api/intake", ids.mo1, {
      requester_name: "A",
      requester_phone: "12",
      requester_email: "not-an-email",
      request_kind: "Supplies",
      subject: "",
    });
    expect(bad.status).toBe(422);

    const created = await reqJson("POST", "/api/intake", ids.mo1, {
      requester_name: "Ali Hassan",
      requester_phone: "09171234567",
      requester_email: "ali@example.com",
      request_kind: "Supplies",
      subject: "Rice seedling allocation",
      details: "Signed request letter and barangay endorsement",
    });
    expect(created.status).toBe(201);
    const req = created.json.request as { req_code: string; status: string; office_id: number };
    expect(req.req_code).toMatch(REQUEST_CODE_GRAMMAR);
    expect(req.status).toBe("r4_review");
    expect(req.office_id).toBe(2);

    // Other municipal office R4 cannot see or forward office 2's request.
    const otherList = await reqJson("GET", "/api/intake", ids.mo2);
    expect(otherList.status).toBe(200);
    expect((otherList.json.requests as { req_code: string }[]).some((r) => r.req_code === req.req_code)).toBe(false);

    const otherForward = await reqJson("POST", `/api/intake/${req.req_code}/forward`, ids.mo2, {});
    expect(otherForward.status).toBe(404);

    // R1 cannot register a request before R4 forwards it.
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        priority: "Usual",
        direction: "incoming",
        title: "Premature registration",
        sender_office_id: 2,
        received_date: "2026-12-06",
        external_request_code: req.req_code,
      }),
    );
    const premature = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: cookieFor(ids.ro), origin: ORIGIN },
      body: fd,
    });
    expect(premature.status).toBe(422);
    expect(db.query("SELECT 1 FROM documents WHERE title = 'Premature registration'").all()).toHaveLength(0);
  });

  test("full lifecycle: R4 forward -> R1 register -> Director approve -> R1 release/close -> sanitized public tracker", async () => {
    const created = await reqJson("POST", "/api/intake", ids.mo1, {
      requester_name: "Sittie Omar",
      requester_phone: "09181112233",
      request_kind: "Documentation",
      subject: "Certified farmer registration record",
      details: "2 physical pages submitted",
    });
    expect(created.status).toBe(201);
    const reqCode = (created.json.request as { req_code: string }).req_code;

    // Claim slip QR endpoint returns a PNG.
    const qrRes = await app.request(`${ORIGIN}/api/intake/${reqCode}/qr`, {
      headers: { cookie: cookieFor(ids.mo1), origin: ORIGIN },
    });
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers.get("content-type")).toBe("image/png");

    // R4 forwards to R1 with an internal note (which must never leak to public tracker).
    const forwarded = await reqJson("POST", `/api/intake/${reqCode}/forward`, ids.mo1, {
      notes: "INTERNAL: verified original ID at desk",
    });
    expect(forwarded.status).toBe(200);
    expect((forwarded.json.request as { status: string }).status).toBe("forwarded_r1");

    // Second forward fails cleanly.
    const repeat = await reqJson("POST", `/api/intake/${reqCode}/forward`, ids.mo1, {});
    expect(repeat.status).toBe(409);

    // R1 received an in-app notification for the forwarded physical request.
    const notifs = await reqJson("GET", "/api/notifications", ids.ro);
    expect(
      (notifs.json.items as { type: string; message: string }[]).some(
        (n) => n.type === "intake_forwarded" && n.message.includes(reqCode),
      ),
    ).toBe(true);

    // R1 registers the forwarded request into official MAFAR tracking and routes to office 1 (fin).
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        priority: "Usual",
        direction: "incoming",
        title: "Certified farmer registration record",
        description: "Physical intake registration",
        sender_office_id: 2,
        recipient_office_ids: [1],
        recipient_assignments: [{ office_id: 1, user_id: ids.fin }],
        received_date: "2026-12-06",
      external_request_code: reqCode,
      }),
    );
    const regRes = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: cookieFor(ids.ro), origin: ORIGIN },
      body: fd,
    });
    expect(regRes.status).toBe(201);
    const docCode = ((await regRes.json()) as { doc_code: string }).doc_code;

    // Public tracker before approval shows In Review and hides internal notes/doc_code/names.
    const midTrack = await reqJson("GET", `/api/public/track/${reqCode}`, null);
    expect(midTrack.status).toBe(200);
    const midView = midTrack.json.request as {
      public_stage: string;
      stage_index: number;
      milestones: { title: string }[];
    };
    expect(midView.public_stage).toBe("in_review");
    expect(midView.stage_index).toBe(2);
    const midJson = JSON.stringify(midTrack.json);
    expect(midJson).not.toContain("INTERNAL: verified original ID");
    expect(midJson).not.toContain(docCode);
    expect(midJson).not.toContain("Marisol Bantuas");
    expect(midJson).not.toContain("Rosa Dela Cruz");

    // Director approves -> R1 releases -> R1 closes.
    expect(
      (await reqJson("POST", `/api/documents/${docCode}/transition`, ids.dir, { action: "approve" })).status,
    ).toBe(200);
    expect(
      (await reqJson("POST", `/api/documents/${docCode}/transition`, ids.ro, { action: "release" })).status,
    ).toBe(200);
    expect(
      (await reqJson("POST", `/api/documents/${docCode}/transition`, ids.ro, { action: "close" })).status,
    ).toBe(200);

    const doneTrack = await reqJson("GET", `/api/public/track/${reqCode}`, null);
    expect(doneTrack.status).toBe(200);
    const doneView = doneTrack.json.request as {
      public_stage: string;
      public_label: string;
      stage_index: number;
      stopped: boolean;
      milestones: { title: string }[];
    };
    expect(doneView.public_stage).toBe("completed");
    expect(doneView.stage_index).toBe(4);
    expect(doneView.stopped).toBe(false);
    expect(doneView.milestones.map((m) => m.title)).toEqual([
      "Received at Municipal Office",
      "Forwarded to Central Records",
      "Registered for Processing",
      "In Review",
      "Approved",
      "Ready for Release / Pickup",
      "Completed",
    ]);
  });

  test("R4 rejection requires reason and surfaces cleanly on public tracker, and lookup is rate-limited", async () => {
    const created = await reqJson("POST", "/api/intake", ids.mo1, {
      requester_name: "Nadia Karim",
      requester_phone: "09195556677",
      request_kind: "Supplies",
      subject: "Fertilizer request",
    });
    const reqCode = (created.json.request as { req_code: string }).req_code;

    const noReason = await reqJson("POST", `/api/intake/${reqCode}/reject`, ids.mo1, { reason: "   " });
    expect(noReason.status).toBe(422);

    const rejected = await reqJson("POST", `/api/intake/${reqCode}/reject`, ids.mo1, {
      reason: "Missing barangay certification signature",
    });
    expect(rejected.status).toBe(200);

    const tracked = await reqJson("GET", `/api/public/track/${reqCode}`, null);
    expect(tracked.status).toBe(200);
    const view = tracked.json.request as { public_stage: string; stopped: boolean; reason: string | null };
    expect(view.public_stage).toBe("rejected");
    expect(view.stopped).toBe(true);
    expect(view.reason).toBe("Missing barangay certification signature");

    // Invalid and nonexistent lookups.
    expect((await reqJson("GET", "/api/public/track/bad", null)).status).toBe(400);
    expect((await reqJson("GET", "/api/public/track/REQ-2026-99999-AAAA", null)).status).toBe(404);

    // Rate limit enforcement (30/min per IP).
    resetPublicTrackRateLimit();
    for (let i = 0; i < 30; i++) {
      const ok = await reqJson("GET", `/api/public/track/${reqCode}`, null);
      expect(ok.status).toBe(200);
    }
    const limited = await reqJson("GET", `/api/public/track/${reqCode}`, null);
    expect(limited.status).toBe(429);
    resetPublicTrackRateLimit();
  });
});
