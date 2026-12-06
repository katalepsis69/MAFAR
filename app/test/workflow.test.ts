import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../src/server/app";
import { openDb } from "../src/server/db";
import { runSweep } from "../src/server/notify";
import { qrPayload } from "../src/server/qr";

let root: string;
let db: ReturnType<typeof openDb>;
let app: ReturnType<typeof createApp>;

const ORIGIN = "http://localhost";

async function signIn(username: string, password = "panel2026"): Promise<string> {
  const res = await app.request(`${ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ username, password }),
  });
  const sc = res.headers.getSetCookie()[0] ?? "";
  return sc.split(";")[0];
}

async function call(
  cookie: string,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: any; text: string }> {
  const res = await app.request(`${ORIGIN}${url}`, {
    method,
    headers: {
      cookie,
      origin: ORIGIN,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* html or png */
  }
  return { status: res.status, json, text };
}

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), "mafar-wf-"));
  process.env.MAFAR_FILES_DIR = path.join(root, "uploads");
  db = openDb(path.join(root, "test.db"));
  app = createApp(db);

  db.query(
    `INSERT INTO offices (id, name, code, level) VALUES
     (1,'Provincial Office, Maguindanao del Norte','PO-MDN','provincial'),
     (2,'MAFAR Shariff Sayk','MO-SAYK','municipal'),
     (3,'Ministry, Finance Division','MIN-FIN','ministry')`,
  ).run();

  const hash = await Bun.password.hash("panel2026", { algorithm: "argon2id" });
  const add = (u: string, role: string, office: number) =>
    db.query(
      `INSERT INTO users (username, full_name, password_hash, role, office_id) VALUES (?,?,?,?,?)`,
    ).run(u, u, hash, role, office);
  add("ro", "R1", 1);
  add("prov", "R5", 1);
  add("dir", "R6", 3);
  add("mo", "R4", 2);
  add("it", "R2", 3);
  // An action copy has to name the officer who answers it, and only an Admin-Finance or a
  // Municipal Officer is nameable, so every office these tests route to needs one.
  add("fin", "R3", 1);
  add("fin3", "R3", 3);
});

/** The one nameable officer in each of these offices, as the route step requires. */
function named(officeIds: number[]): { office_id: number; user_id: number }[] {
  return officeIds.map((office_id) => ({
    office_id,
    user_id: db
      .query<{ id: number }, [number]>(
        `SELECT id FROM users WHERE office_id = ? AND role IN ('R3','R4') AND is_active = 1 ORDER BY id`,
      )
      .get(office_id)!.id,
  }));
}

afterAll(() => {
  db.close();
  delete process.env.MAFAR_FILES_DIR;
  delete process.env.MAFAR_BACKUP_DIR;
  rmSync(root, { recursive: true, force: true });
});

async function newDocument(title: string, due = "2026-10-20"): Promise<string> {
  const cookie = await signIn("ro");
  const fd = new FormData();
  fd.set(
    "payload",
    JSON.stringify({
      type_code: "END",
      classification: "Public",
      direction: "incoming",
      title,
      sender_office_id: 1,
      recipient_office_ids: [2],
      recipient_assignments: named([2]),
      received_date: "2026-10-05",
      due_date: due,
    }),
  );
  const res = await app.request(`${ORIGIN}/api/documents`, {
    method: "POST",
    headers: { cookie, origin: ORIGIN },
    body: fd,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { doc_code: string }).doc_code;
}

describe("transition matrix (FR-WF-01 to 04, §4.4.1, criterion 4)", () => {
  test("the record officer's route step is refused once the document is already Pending", async () => {
    const code = await newDocument("Already routed");
    const cookie = await signIn("ro");
    const r = await call(cookie, "POST", `/api/documents/${code}/transition`, { action: "route" });
    expect(r.status).toBe(403);
    expect(r.json.error).toMatch(/R1 cannot route a document that is pending/);
  });

  test("a Provincial Head cannot approve, and the Director cannot endorse", async () => {
    const code = await newDocument("Role walls");
    const prov = await signIn("prov");
    const dir = await signIn("dir");
    expect((await call(prov, "POST", `/api/documents/${code}/transition`, { action: "approve" })).status).toBe(403);
    expect((await call(dir, "POST", `/api/documents/${code}/transition`, { action: "endorse", endorse_to_office_id: 3 })).status).toBe(403);
  });

  test("disapproval without a reason is refused, and with one it is written everywhere", async () => {
    const code = await newDocument("Needs a reason");
    const dir = await signIn("dir");

    const bare = await call(dir, "POST", `/api/documents/${code}/transition`, { action: "disapprove" });
    expect(bare.status).toBe(422);
    expect(bare.json.error).toMatch(/reason/i);
    expect(db.query("SELECT 1 FROM routing_logs WHERE to_status = 'disapproved'").all()).toHaveLength(0);

    const ok = await call(dir, "POST", `/api/documents/${code}/transition`, {
      action: "disapprove",
      remarks: "Missing the certified budget breakdown",
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ from: "pending", to: "disapproved" });

    const doc = db
      .query<{ bucket: string; logs: number; owed: number }, [string]>(
        `SELECT ds.rollup_bucket AS bucket,
                (SELECT COUNT(*) FROM routing_logs r WHERE r.document_id = d.id) AS logs,
                (SELECT COUNT(*) FROM document_recipients dr WHERE dr.document_id = d.id AND dr.action_state='pending') AS owed
           FROM documents d JOIN document_statuses ds ON ds.id = d.status_id WHERE d.doc_code = ?`,
      )
      .get(code)!;
    expect(doc.bucket).toBe("disapproved");
    expect(doc.logs).toBeGreaterThanOrEqual(2);
    // §7.4: the chain decision closes the obligation, but the two fields stay separate facts.
    expect(doc.owed).toBe(0);
    expect(
      db.query("SELECT 1 FROM notifications WHERE type = 'disapproved'").all().length,
    ).toBeGreaterThan(0);
  });

  test("endorse then approve follows the two-step path and notifies the endorsed office", async () => {
    const code = await newDocument("Endorsement path");
    const prov = await signIn("prov");
    const endorsed = await call(prov, "POST", `/api/documents/${code}/transition`, {
      action: "endorse",
      endorse_to_office_id: 3,
      remarks: "Provincial recommendation attached",
    });
    expect(endorsed.status).toBe(200);
    expect(endorsed.json.to).toBe("endorsed");

    const dir = await signIn("dir");
    const approved = await call(dir, "POST", `/api/documents/${code}/transition`, { action: "approve" });
    expect(approved.status).toBe(200);
    expect(approved.json).toMatchObject({ from: "endorsed", to: "approved" });

    // Endorsing to a ministry office created a holder record there and told its users.
    expect(
      db.query<{ n: number }, [string]>(
        `SELECT COUNT(*) n FROM document_recipients dr JOIN documents d ON d.id = dr.document_id
          WHERE d.doc_code = ? AND dr.office_id = 3`,
      ).get(code)!.n,
    ).toBe(1);

    const detail = await call(dir, "GET", `/api/documents/${code}`);
    expect(detail.status).toBe(200);
    expect(detail.json.document.history).toMatchObject([
      {
        from_status: "logged",
        to_status: "pending",
        actor_role: "R1",
        from_office: "Provincial Office, Maguindanao del Norte",
        to_office: "MAFAR Shariff Sayk",
      },
      {
        from_status: "pending",
        to_status: "endorsed",
        actor_role: "R5",
        from_office: "Provincial Office, Maguindanao del Norte",
        to_office: "Ministry, Finance Division",
      },
      {
        from_status: "endorsed",
        to_status: "approved",
        actor_role: "R6",
      },
    ]);
  });

  test("return then re-route clears stale remarks, then release, close and archive are each legal only in order", async () => {
    const code = await newDocument("Full lifecycle");
    const prov = await signIn("prov");
    const dir = await signIn("dir");
    const ro = await signIn("ro");

    expect((await call(prov, "POST", `/api/documents/${code}/transition`, { action: "return", remarks: "Resubmit with the signer" })).status).toBe(200);
    expect((await call(ro, "POST", `/api/documents/${code}/transition`, { action: "resubmit" })).status).toBe(200);
    // Re-routing clears prior return remarks on recipient rows so they don't show beside "owes action".
    const recAfterResubmit = await call(ro, "GET", `/api/documents/${code}`);
    expect(recAfterResubmit.json.document.recipients[0].remarks).toBeNull();
    // Approved does not exist yet, so release must be refused before approval (FR-WF-03).
    expect((await call(ro, "POST", `/api/documents/${code}/transition`, { action: "release" })).status).toBe(403);
    expect((await call(dir, "POST", `/api/documents/${code}/transition`, { action: "approve" })).status).toBe(200);
    expect((await call(ro, "POST", `/api/documents/${code}/transition`, { action: "release" })).status).toBe(200);
    expect((await call(ro, "POST", `/api/documents/${code}/transition`, { action: "close" })).status).toBe(200);
    // Closed is terminal: nothing in the matrix leaves it.
    expect((await call(ro, "POST", `/api/documents/${code}/transition`, { action: "archive" })).status).toBe(403);
  });

  test("the audit trail reproduces the routing history exactly (criterion 7)", async () => {
    const code = await newDocument("History parity");
    const dir = await signIn("dir");
    await call(dir, "POST", `/api/documents/${code}/transition`, { action: "approve" });

    const logs = db
      .query<{ to_status: string }, [string]>(
        "SELECT to_status FROM routing_logs r JOIN documents d ON d.id = r.document_id WHERE d.doc_code = ? ORDER BY r.id",
      )
      .all(code);
    const audits = db
      .query<{ new_json: string }, [string]>(
        "SELECT new_json FROM audit_trail WHERE doc_code = ? AND action_type = 'DOCUMENT_TRANSITION' ORDER BY id",
      )
      .all(code);
    expect(audits.length).toBe(logs.length);
    expect(audits.map((a) => JSON.parse(a.new_json).status)).toEqual(logs.map((l) => l.to_status));
  });
});

describe("actions offered to the UI (FR-WF-03, §7.7)", () => {
  test("each role sees only the buttons it may actually press", async () => {
    const code = await newDocument("Button truth");
    const dir = await signIn("dir");
    const mo = await signIn("mo");
    const r = await call(dir, "GET", `/api/documents/${code}/actions`);
    expect(r.json.status).toBe("pending");
    expect(r.json.actions.map((a: { action: string }) => a.action)).toEqual(["approve", "disapprove", "return"]);
    const disallowed = await call(mo, "GET", `/api/documents/${code}/actions`);
    expect(disallowed.json.actions).toEqual([]);
  });

  test("actions and transitions respect office scope and withdrawn visibility", async () => {
    const ro = await signIn("ro");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title: "Ministry-only action scope test",
        sender_office_id: 3,
        recipient_office_ids: [3],
        recipient_assignments: named([3]),
        received_date: "2026-10-08",
      }),
    );
    const reg = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: ro, origin: ORIGIN },
      body: fd,
    });
    expect(reg.status).toBe(201);
    const { doc_code: code } = (await reg.json()) as { doc_code: string };

    // Office 1 (prov) has no link to office 3; /actions and /transition must answer 404 identically to GET.
    const prov = await signIn("prov");
    const acts = await call(prov, "GET", `/api/documents/${code}/actions`);
    expect(acts.status).toBe(404);
    expect(acts.json.error).toMatch(/visible to you/);
    const trans = await call(prov, "POST", `/api/documents/${code}/transition`, {
      action: "return",
      remarks: "Should be blocked",
    });
    expect(trans.status).toBe(404);
  });
});

describe("assigned office responses and extended workflow paths (FR-WF-05, §7.4)", () => {
  test("assigned recipient office can mark acted, noted, or return with reason, and endorsed can be returned", async () => {
    const code = await newDocument("Assigned office response");
    const mo = await signIn("mo");
    const prov = await signIn("prov");
    const dir = await signIn("dir");
    const ro = await signIn("ro");

    // Assigned office (office 2 -> mo) records completion; document remains pending for chain approval.
    const acted = await call(mo, "POST", `/api/documents/${code}/respond`, {
      response: "acted",
      remarks: "Field verification completed",
    });
    expect(acted.status).toBe(200);
    expect(acted.json).toMatchObject({ doc_code: code, action_state: "acted", status: "pending" });

    // Second response by same office is refused because it no longer owes action.
    const repeat = await call(mo, "POST", `/api/documents/${code}/respond`, { response: "noted" });
    expect(repeat.status).toBe(403);

    // Non-assigned office (dir at office 3) cannot respond as recipient before being assigned.
    const outsider = await call(dir, "POST", `/api/documents/${code}/respond`, { response: "acted" });
    expect(outsider.status).toBe(403);

    // Endorse to office 3, then return from endorsed (both R6 return and recipient return work).
    const endorsed = await call(prov, "POST", `/api/documents/${code}/transition`, {
      action: "endorse",
      endorse_to_office_id: 3,
    });
    expect(endorsed.status).toBe(200);

    // Recipient at office 3 returning without a reason is refused (422).
    const badReturn = await call(dir, "POST", `/api/documents/${code}/respond`, { response: "returned" });
    expect(badReturn.status).toBe(422);

    // Recipient at office 3 returns with reason -> moves document status to returned so R1 can re-route or cancel.
    const returned = await call(dir, "POST", `/api/documents/${code}/respond`, {
      response: "returned",
      remarks: "Attach signed endorsement sheet",
    });
    expect(returned.status).toBe(200);
    expect(returned.json).toMatchObject({ doc_code: code, action_state: "returned", status: "returned" });

    const cancelled = await call(ro, "POST", `/api/documents/${code}/transition`, {
      action: "cancel",
      remarks: "Withdrawn by requesting unit",
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.json).toMatchObject({ from: "returned", to: "cancelled" });
  });

  test("R6 can return an endorsed document directly", async () => {
    const code = await newDocument("Endorsed return");
    const prov = await signIn("prov");
    const dir = await signIn("dir");
    expect(
      (await call(prov, "POST", `/api/documents/${code}/transition`, { action: "endorse", endorse_to_office_id: 3 }))
        .status,
    ).toBe(200);
    const ret = await call(dir, "POST", `/api/documents/${code}/transition`, {
      action: "return",
      remarks: "Need revised attachments",
    });
    expect(ret.status).toBe(200);
    expect(ret.json).toMatchObject({ from: "endorsed", to: "returned" });
  });
});

describe("action copies and information copies (FR-WF-01, FR-WF-05)", () => {
  async function newSplitDocument(title: string): Promise<string> {
    const cookie = await signIn("ro");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title,
        sender_office_id: 1,
        recipient_office_ids: [2],
        information_office_ids: [3],
        recipient_assignments: named([2]),
        received_date: "2026-10-05",
      }),
    );
    const res = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
      body: fd,
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { doc_code: string }).doc_code;
  }

  const stateOf = (code: string, officeId: number) =>
    db
      .query<{ action_state: string }, [string, number]>(
        `SELECT dr.action_state FROM document_recipients dr JOIN documents d ON d.id = dr.document_id
          WHERE d.doc_code = ? AND dr.office_id = ?`,
      )
      .get(code, officeId)?.action_state;

  test("an information copy tells the office and owes nothing, while the action copy still does", async () => {
    const code = await newSplitDocument("Circular with one action office");

    expect(stateOf(code, 2)).toBe("pending");
    expect(stateOf(code, 3)).toBe("information");

    const told = db
      .query<{ m: string }, [string]>(
        `SELECT n.message m FROM notifications n JOIN documents d ON d.id = n.document_id
          WHERE d.doc_code = ? AND n.type = 'routed'`,
      )
      .all(code)
      .map((r) => r.m);
    expect(told.some((m) => m.includes("for information"))).toBe(true);

    // The ministry office can open the record but has no answer to give for a circular.
    const dir = await signIn("dir");
    expect((await call(dir, "GET", `/api/documents/${code}`)).status).toBe(200);
    const respond = await call(dir, "POST", `/api/documents/${code}/respond`, { response: "acted" });
    expect(respond.status).toBe(403);
    // The queue is the screen that says "this desk still has work", so an information copy must
    // never raise it. Nothing filters it out by hand: it simply is not 'pending'.
    const queue = await call(dir, "GET", "/api/documents?queue=1&limit=300");
    expect(queue.json.documents.some((d: { doc_code: string }) => d.doc_code === code)).toBe(false);

    // The office that was asked to act still is.
    const mo = await signIn("mo");
    expect((await call(mo, "POST", `/api/documents/${code}/respond`, { response: "acted" })).status).toBe(200);
  });

  test("re-routing a returned document leaves an information copy a circular", async () => {
    const code = await newSplitDocument("Returned then re-routed");
    const mo = await signIn("mo");
    const ro = await signIn("ro");
    expect(
      (await call(mo, "POST", `/api/documents/${code}/respond`, { response: "returned", remarks: "Wrong addressee" }))
        .status,
    ).toBe(200);
    expect((await call(ro, "POST", `/api/documents/${code}/transition`, { action: "resubmit" })).status).toBe(200);
    expect(stateOf(code, 2)).toBe("pending");
    expect(stateOf(code, 3)).toBe("information");
  });

  test("only the officer named on an action copy can answer it", async () => {
    const cookie = await signIn("ro");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "MEM",
        classification: "Public",
        direction: "incoming",
        title: "Routed to the registrant's own office",
        sender_office_id: 1,
        recipient_office_ids: [1],
        recipient_assignments: named([1]),
        received_date: "2026-10-05",
      }),
    );
    const res = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
      body: fd,
    });
    expect(res.status).toBe(201);
    const { doc_code: code } = (await res.json()) as { doc_code: string };

    // Office 1 holds a Record Officer, a Provincial Head and an Admin-Finance Officer. The copy
    // was named to the last one, so the other two are refused even though they sit in the office
    // that holds it. This is the crowd the old office-level rule allowed.
    const ro = await call(cookie, "POST", `/api/documents/${code}/respond`, { response: "acted" });
    expect(ro.status).toBe(403);
    expect(ro.json.error).toMatch(/answered by fin/);

    const prov = await signIn("prov");
    const wrongDesk = await call(prov, "POST", `/api/documents/${code}/respond`, { response: "acted" });
    expect(wrongDesk.status).toBe(403);

    // Refused means unwritten: the named officer still owes the answer.
    expect(stateOf(code, 1)).toBe("pending");
    expect(
      db.query(
        "SELECT 1 FROM audit_trail WHERE doc_code = ? AND action_type = 'RECIPIENT_RESPONSE'",
      ).all(code),
    ).toHaveLength(0);

    const fin = await signIn("fin");
    expect((await call(fin, "POST", `/api/documents/${code}/respond`, { response: "acted" })).status).toBe(200);
    expect(stateOf(code, 1)).toBe("acted");
  });

  test("an office with no nameable officer cannot be sent an action copy", async () => {
    const it = await signIn("it");
    const office = await call(it, "POST", "/api/reference/offices", {
      name: "Planning Unit",
      code: "PLN",
      level: "ministry",
    });
    expect(office.status).toBe(201);
    const unitId = office.json.id as number;

    // Every office asked to act needs one name on it, and this office has no Admin-Finance or
    // Municipal Officer to give, so the only honest answer is a refusal that says why.
    const ro = await signIn("ro");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "MEM",
        classification: "Public",
        direction: "incoming",
        title: "Sent to an office with nobody to answer it",
        sender_office_id: 1,
        recipient_office_ids: [unitId],
        recipient_assignments: [],
        received_date: "2026-10-05",
      }),
    );
    const refused = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: ro, origin: ORIGIN },
      body: fd,
    });
    expect(refused.status).toBe(422);
    const fields = ((await refused.json()) as { fields: { path: string }[] }).fields;
    expect(fields.map((f) => f.path)).toContain("recipient_assignments");
    expect(
      db
        .query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM documents WHERE title = ?")
        .get("Sent to an office with nobody to answer it")!.n,
    ).toBe(0);

    // Borrowing an officer from another office is the other way this could be fudged, and it is
    // refused for the same reason: they do not hold the copy.
    const fd2 = new FormData();
    fd2.set(
      "payload",
      JSON.stringify({
        type_code: "MEM",
        classification: "Public",
        direction: "incoming",
        title: "Borrowed officer",
        sender_office_id: 1,
        recipient_office_ids: [unitId],
        recipient_assignments: [{ office_id: unitId, user_id: 6 }],
        received_date: "2026-10-05",
      }),
    );
    const borrowed = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: ro, origin: ORIGIN },
      body: fd2,
    });
    expect(borrowed.status).toBe(422);
    expect(((await borrowed.json()) as { fields: { message: string }[] }).fields[0].message).toMatch(
      /different office/,
    );
  });

  test("the routing slip carries the copies and the chain, escapes the subject, and writes nothing", async () => {
    const code = await newSplitDocument("<b>Subject</b> that must not render");
    const dir = await signIn("dir");
    const r = await call(dir, "GET", `/api/documents/${code}/slip`);
    expect(r.status).toBe(200);
    expect(r.text).toContain(code);
    expect(r.text).toContain("For information");
    expect(r.text).toContain("Ministry, Finance Division");
    expect(r.text).toContain("Routed");
    expect(r.text).toContain("&lt;b&gt;Subject&lt;/b&gt;");
    expect(r.text).not.toContain("<b>Subject</b>");
    expect(r.text.trim().endsWith("</html>")).toBe(true);
    expect((r.text.match(/<body/g) ?? []).length).toBe(1);

    // A slip is a way of opening a record, not an action on it (FR-QR-06).
    const counts = () =>
      db
        .query<{ logs: number; audit: number; notes: number }, [string]>(
          `SELECT (SELECT COUNT(*) FROM routing_logs r WHERE r.document_id = d.id) AS logs,
                  (SELECT COUNT(*) FROM audit_trail a WHERE a.doc_code = d.doc_code) AS audit,
                  (SELECT COUNT(*) FROM notifications n WHERE n.document_id = d.id) AS notes
             FROM documents d WHERE d.doc_code = ?`,
        )
        .get(code)!;
    const before = counts();
    await call(dir, "GET", `/api/documents/${code}/slip`);
    expect(counts()).toEqual(before);

    // Withdrawn records stay hidden behind the same door as the record itself (FR-DOC-07).
    expect((await call(dir, "POST", `/api/documents/${code}/withdraw`, { reason: "Duplicate" })).status).toBe(200);
    const mo = await signIn("mo");
    expect((await call(mo, "GET", `/api/documents/${code}/slip`)).status).toBe(404);
  });

  test("the route step records every desk it reached, including the ones merely told", async () => {
    const cookie = await signIn("ro");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "TRM",
        classification: "Public",
        direction: "incoming",
        title: "Logged first, distributed afterwards",
        sender_office_id: 1,
        recipient_office_ids: [],
        received_date: "2026-10-05",
      }),
    );
    const res = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
      body: fd,
    });
    expect(res.status).toBe(201);
    const { doc_code: code } = (await res.json()) as { doc_code: string };

    const r = await call(cookie, "POST", `/api/documents/${code}/transition`, {
      action: "route",
      recipient_office_ids: [2],
      recipient_assignments: named([2]),
      information_office_ids: [3],
    });
    expect(r.status).toBe(200);

    const log = db
      .query<{ remarks: string | null }, [string]>(
        `SELECT r.remarks FROM routing_logs r JOIN documents d ON d.id = r.document_id
          WHERE d.doc_code = ? AND r.to_status = 'pending' ORDER BY r.id DESC LIMIT 1`,
      )
      .get(code)!;
    expect(log.remarks).toContain("MAFAR Shariff Sayk");
    expect(log.remarks).toContain("Ministry, Finance Division for information");
  });

  test("the record names the one officer whose turn it is", async () => {
    const code = await newDocument("Whose turn is it");
    const mo = await signIn("mo");
    const held = (await call(mo, "GET", `/api/documents/${code}`)).json.document.recipients.find(
      (r: { office: string }) => r.office === "MAFAR Shariff Sayk",
    );
    // One name, not the office roster. The copy was named to the Municipal Officer, so that is
    // the only entry, and it is the only account the server will accept an answer from.
    expect(held.can_answer).toEqual([{ name: "mo", role: "R4" }]);
    expect((await call(mo, "POST", `/api/documents/${code}/respond`, { response: "acted" })).status).toBe(200);

    const after = (await call(mo, "GET", `/api/documents/${code}`)).json.document.recipients.find(
      (r: { office: string }) => r.office === "MAFAR Shariff Sayk",
    );
    expect(after.can_answer).toEqual([]);
    expect(after.acted_by).toBe("mo");
    expect(after.acted_at_utc).not.toBeNull();
  });

  test("an officer who answered a copy cannot also endorse or decide it", async () => {
    // Naming a role that can decide is already refused, so the only way both halves land on one
    // person is a promotion after the assignment. That is the door this closes.
    const moId = db.query<{ id: number }, []>("SELECT id FROM users WHERE username = 'mo'").get()!.id;
    const it = await signIn("it");
    const setRole = (role: string) => call(it, "PATCH", `/api/accounts/${moId}`, { role });

    const decideCode = await newDocument("Answered then made director");
    const mo = await signIn("mo");
    expect((await call(mo, "POST", `/api/documents/${decideCode}/respond`, { response: "acted" })).status).toBe(200);
    expect((await setRole("R6")).status).toBe(200);
    const decide = await call(mo, "POST", `/api/documents/${decideCode}/transition`, { action: "approve" });
    expect(decide.status).toBe(403);
    expect(decide.json.error).toMatch(/answered this document/i);

    // Same door, the other half: promoted to the role that endorses.
    expect((await setRole("R4")).status).toBe(200);
    const endorseCode = await newDocument("Answered then made provincial head");
    expect((await call(mo, "POST", `/api/documents/${endorseCode}/respond`, { response: "acted" })).status).toBe(200);
    expect((await setRole("R5")).status).toBe(200);
    const endorse = await call(mo, "POST", `/api/documents/${endorseCode}/transition`, {
      action: "endorse",
      endorse_to_office_id: 1,
    });
    expect(endorse.status).toBe(403);
    expect(endorse.json.error).toMatch(/answered this document/i);

    // Put the account back, so the rest of the suite sees the office it expects.
    expect((await setRole("R4")).status).toBe(200);
  });
});

describe("overdue alerts (FR-NOT-02, FR-NOT-07, criterion 6)", () => {
  test("a document past its due date alerts the holder office, and running twice does not duplicate", async () => {
    const pastDue = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const code = await newDocument("Overdue thing", pastDue);
    const dir = await signIn("dir");
    const first = await call(dir, "POST", "/api/notifications/sweep", {});
    expect(first.status).toBe(200);
    // Other tests' documents share this database, so the count is a floor rather than exact.
    expect(first.json.notified).toBeGreaterThanOrEqual(1);
    expect(first.json.overdue).toBeGreaterThanOrEqual(1);

    const rows = db
      .query<{ n: number; office: string }, [string]>(
        `SELECT COUNT(*) n, o.name office FROM notifications nn
           JOIN documents d ON d.id = nn.document_id
           JOIN users u ON u.id = nn.user_id
           JOIN offices o ON o.id = u.office_id
          WHERE d.doc_code = ? AND nn.type = 'overdue' GROUP BY o.id`,
      )
      .all(code);
    expect(rows).toHaveLength(1);
    expect(rows[0].office).toBe("MAFAR Shariff Sayk");
    expect(rows[0].n).toBe(1);

    // Idempotent within the same Manila day: a second tick cannot spam the office.
    const second = await call(dir, "POST", "/api/notifications/sweep", {});
    expect(second.json.notified).toBe(0);
    const rows2 = db
      .query<{ n: number }, [string]>(
        `SELECT COUNT(*) n FROM notifications nn JOIN documents d ON d.id = nn.document_id
          WHERE d.doc_code = ? AND nn.type IN ('overdue','due_soon')`,
      )
      .all(code);
    expect(rows2[0].n).toBe(1);
  });

  test("a sweep on a document already approved stays quiet", async () => {
    const pastDue = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const code = await newDocument("Decided already", pastDue);
    const dir = await signIn("dir");
    await call(dir, "POST", `/api/documents/${code}/transition`, { action: "approve" });
    const r = await call(dir, "POST", "/api/notifications/sweep", {});
    expect(r.json.notified).toBe(0);
  });

  test("the sweep's day guard holds in the hours when Manila is a day ahead of UTC (FR-NOT-07)", async () => {
    // The guard bounds "already alerted today" by Manila midnight expressed in UTC. Between
    // Manila 00:00 and 08:00 the UTC date is still yesterday, and the previous guard compared
    // a UTC date string with the Manila date, never matched in those hours, and re-alerted
    // the office on every tick. The sweep here runs at a synthetic Manila 01:00, so the
    // boundary is exercised whatever time of day the suite itself runs at.
    const pastDue = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const code = await newDocument("Boundary overdue", pastDue);
    const manilaToday = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const brokenHour = new Date(`${manilaToday}T01:00:00+08:00`);

    runSweep(db, brokenHour);
    const countOf = () =>
      (
        db
          .query<{ n: number }, [string]>(
            `SELECT COUNT(*) n FROM notifications nn JOIN documents d ON d.id = nn.document_id
              WHERE d.doc_code = ? AND nn.type IN ('overdue','due_soon')`,
          )
          .get(code) ?? { n: 0 }
      ).n;
    expect(countOf()).toBe(1);

    // Five minutes later, still inside the window: the same office must not be re-alerted.
    runSweep(db, new Date(brokenHour.getTime() + 5 * 60 * 1000));
    expect(countOf()).toBe(1);
  });
});

describe("notification poll must not extend the session (FR-AUTH-06, criterion 10)", () => {
  test("the poll route leaves last_activity alone, so an idle tab still expires at 15 minutes", async () => {
    const cookie = await signIn("ro");
    const stale = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    db.query("UPDATE sessions SET last_activity_at_utc = ?").run(stale);

    const poll = await call(cookie, "GET", "/api/notifications/poll");
    // The session is already past the window, so the poll is refused and the row is gone.
    expect(poll.status).toBe(401);

    const fresh = await signIn("ro");
    db.query("UPDATE sessions SET last_activity_at_utc = ?").run(
      new Date(Date.now() - 14 * 60 * 1000).toISOString(),
    );
    const ok = await call(fresh, "GET", "/api/notifications/poll");
    expect(ok.status).toBe(200);
    const after = db.query<{ t: string }, []>("SELECT last_activity_at_utc t FROM sessions LIMIT 1").get()!;
    expect(Date.parse(after.t)).toBeLessThan(Date.now() - 13 * 60 * 1000);
  });
});

describe("reports honour office scope (FR-AUTH-04, FR-RPT-04)", () => {
  test("an incoming log is scoped, and a ministry role sees the same rows the list shows", async () => {
    await newDocument("Scoped report");
    const mo = await signIn("mo");

    // A document raised by the ministry and addressed only to the provincial office is
    // outside the municipal officer's [A1] scope. The report must not contain it.
    const ro = await signIn("ro");
    const dir = await signIn("dir");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title: "Ministry order for provincial use only",
        sender_office_id: 3,
        recipient_office_ids: [1],
        recipient_assignments: named([1]),
        received_date: "2026-10-07",
      }),
    );
    expect((await app.request(`${ORIGIN}/api/documents`, { method: "POST", headers: { cookie: ro, origin: ORIGIN }, body: fd })).status).toBe(201);

    const scoped = await call(mo, "GET", "/api/reports/incoming");
    const global = await call(dir, "GET", "/api/reports/incoming");
    expect(global.json.rows.some((r: { title: string }) => r.title.includes("provincial use only"))).toBe(true);
    expect(scoped.json.rows.some((r: { title: string }) => r.title.includes("provincial use only"))).toBe(false);

    // The same scope rule the list applies, so a report cannot be a wider door (criterion 3).
    const scopedList = await call(mo, "GET", "/api/documents?limit=200");
    expect(scoped.json.rows.length).toBe(scopedList.json.documents.length);
  });

  test("the breakdown panels follow the same period and scope as the table (FR-RPT-02)", async () => {
    const dir = await signIn("dir");
    const all = await call(dir, "GET", "/api/reports");
    expect(all.status).toBe(200);
    const months = all.json.byMonth as { ym: string; n: number }[];
    expect(months.length).toBeGreaterThan(0);
    // The month panel groups the same rows the list shows, so it cannot invent volume.
    const listed = (await call(dir, "GET", "/api/documents?limit=500")).json.documents.length;
    expect(months.reduce((a, m) => a + m.n, 0)).toBeLessThanOrEqual(listed);

    // A period that contains nothing returns nothing, rather than the whole corpus as it did
    // before the filter reached the panels.
    const narrow = await call(dir, "GET", "/api/reports?from=1999-01-01&to=1999-12-31");
    expect(narrow.json.byMonth).toEqual([]);
    expect(narrow.json.byType.every((t: { n: number }) => t.n === 0)).toBe(true);
    expect(narrow.json.byOffice.every((o: { n: number }) => o.n === 0)).toBe(true);
    // The rollup chart on the same page is computed over the same period, so the printed page
    // cannot carry two answers to one question.
    expect(narrow.json.buckets).toEqual({ pending: 0, approved: 0, disapproved: 0 });
    expect(all.json.buckets.pending + all.json.buckets.approved + all.json.buckets.disapproved)
      .toBeGreaterThan(0);

    // [A1] applies to a count as well as to a row: the municipal officer's view of the ministry
    // office must be smaller than the Director's, because the ministry-only document raised by
    // that office is outside the municipal scope.
    const mo = await signIn("mo");
    const mine = await call(mo, "GET", "/api/reports");
    const ministry = (rows: { office: string; n: number }[]) =>
      rows.find((o) => o.office === "Ministry, Finance Division")?.n ?? 0;
    expect(ministry(mine.json.byOffice)).toBeLessThan(ministry(all.json.byOffice));
  });

  test("the workload report counts nothing outside the caller's scope (FR-AUTH-04)", async () => {
    // One document raised by the ministry and addressed only to the provincial office. The
    // municipal officer has no claim on it, so it must not raise that office's counts for them.
    const ro = await signIn("ro");
    const dir = await signIn("dir");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title: "Workload outside the municipal scope",
        sender_office_id: 3,
        recipient_office_ids: [1],
        recipient_assignments: named([1]),
        received_date: "2026-10-08",
      }),
    );
    expect((await app.request(`${ORIGIN}/api/documents`, { method: "POST", headers: { cookie: ro, origin: ORIGIN }, body: fd })).status).toBe(201);

    const PROVINCIAL = "Provincial Office, Maguindanao del Norte";
    const counts = async (cookie: string) => {
      const r = await call(cookie, "GET", "/api/reports/workload");
      expect(r.status).toBe(200);
      const row = r.json.rows.find((o: { office: string }) => o.office === PROVINCIAL);
      return [row.documents_held as number, row.still_owed as number] as const;
    };
    const mo = await signIn("mo");
    const [mineHeld, mineOwed] = await counts(mo);
    const [allHeld, allOwed] = await counts(dir);
    // Until the scope predicate reached the documents join both figures were the agency-wide
    // truth, so a Municipal Officer could read another office's queue volume off S-09 (crit. 3).
    expect(allHeld).toBeGreaterThan(mineHeld);
    expect(allOwed).toBeGreaterThan(mineOwed);
  });

  test("CSV export quotes a field that would otherwise be a formula (FR-RPT-05)", async () => {
    const ro = await signIn("ro");
    const cookie = await signIn("dir");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title: "=HYLINK(\"boom\")",
        sender_office_id: 3,
        received_date: "2026-10-06",
      }),
    );
    const res = await app.request(`${ORIGIN}/api/documents`, { method: "POST", headers: { cookie: ro, origin: ORIGIN }, body: fd });
    expect(res.status).toBe(201);

    const csv = await call(cookie, "GET", "/api/reports/incoming?format=csv");
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("'=HYLINK");
    expect(csv.text.split("\r\n")[0]).toContain("doc_code");

    const xls = await call(cookie, "GET", "/api/reports/incoming?format=excel");
    expect(xls.status).toBe(200);
    expect(xls.text).toContain("<Workbook");
    expect(xls.text).toContain("&apos;=HYLINK");
  });
});

describe("metadata edit while Logged (FR-DOC-06)", () => {
  // No recipients, so registration leaves the document in Logged and the edit window is open.
  async function newLoggedDocument(title: string): Promise<string> {
    const cookie = await signIn("ro");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "MEM",
        classification: "Public",
        direction: "incoming",
        title,
        sender_office_id: 1,
        recipient_office_ids: [],
        received_date: "2026-10-05",
      }),
    );
    const res = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
      body: fd,
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { doc_code: string }).doc_code;
  }

  test("the originating officer edits it, the audit row holds both values, and search follows", async () => {
    const code = await newLoggedDocument("Before the edit");
    const ro = await signIn("ro");
    const r = await call(ro, "PATCH", `/api/documents/${code}`, {
      title: "After the edit",
      priority: "Urgent",
      due_date: "2026-11-01",
    });
    expect(r.status).toBe(200);
    expect(
      db.query<{ title: string; priority: string; due_date: string }, [string]>(
        "SELECT title, priority, due_date FROM documents WHERE doc_code = ?",
      ).get(code),
    ).toMatchObject({ title: "After the edit", priority: "Urgent", due_date: "2026-11-01" });

    const audit = db.query<{ old_json: string; new_json: string }, [string]>(
      "SELECT old_json, new_json FROM audit_trail WHERE doc_code = ? AND action_type = 'DOCUMENT_EDIT'",
    ).get(code)!;
    expect(JSON.parse(audit.old_json).title).toBe("Before the edit");
    expect(JSON.parse(audit.new_json).title).toBe("After the edit");

    // The title change must reach the FTS index, which is why editMetadata fires the UPDATE
    // trigger at all (§7.5). A record that stops being findable under its own subject is silent.
    const found = await call(ro, "GET", `/api/documents?limit=200&q=${encodeURIComponent("After the edit")}`);
    expect(found.json.documents.some((d: { doc_code: string }) => d.doc_code === code)).toBe(true);
  });

  test("an edit is refused once routed, by a stranger, and with a value the column would reject", async () => {
    const routed = await newDocument("Already routed for editing");
    const ro = await signIn("ro");
    const late = await call(ro, "PATCH", `/api/documents/${routed}`, { title: "Too late" });
    expect(late.status).toBe(409);
    expect(late.json.error).toMatch(/Logged/);

    const code = await newLoggedDocument("Not yours to fix");
    const dir = await signIn("dir");
    expect((await call(dir, "PATCH", `/api/documents/${code}`, { title: "Someone else" })).status).toBe(403);

    // The class of defect the office-id refusal closed in v1.4: an out-of-range value written
    // straight into an UPDATE reaches the column CHECK and answers 500 instead of naming the field.
    const bad = await call(ro, "PATCH", `/api/documents/${code}`, { priority: "Whenever" });
    expect(bad.status).toBe(422);
    expect(bad.json.fields.map((f: { path: string }) => f.path)).toContain("priority");
    expect((await call(ro, "PATCH", `/api/documents/${code}`, { title: "   " })).status).toBe(422);
    expect((await call(ro, "PATCH", `/api/documents/${code}`, { status_id: 6 })).status).toBe(400);
    expect(
      db.query<{ title: string; priority: string; status_id: number }, [string]>(
        "SELECT title, priority, status_id FROM documents WHERE doc_code = ?",
      ).get(code),
    ).toMatchObject({ title: "Not yours to fix", status_id: 1 });
  });

  test("clearing a due date is written rather than ignored", async () => {
    const code = await newLoggedDocument("Due date cleared");
    const ro = await signIn("ro");
    expect((await call(ro, "PATCH", `/api/documents/${code}`, { due_date: null })).status).toBe(200);
    expect(
      db.query<{ d: string | null }, [string]>("SELECT due_date AS d FROM documents WHERE doc_code = ?").get(code)!.d,
    ).toBeNull();
  });
});

describe("administration (FR-ADM-01 to 04)", () => {
  test("IT creates an account, and the new account can sign in", async () => {
    const it = await signIn("it");
    const created = await call(it, "POST", "/api/accounts", {
      username: "newro",
      full_name: "New Record Officer",
      role: "R1",
      office_id: 1,
      password: "a-long-enough-pass",
    });
    expect(created.status).toBe(201);
    expect((await signIn("newro", "a-long-enough-pass")).length).toBeGreaterThan(10);

    const weak = await call(it, "POST", "/api/accounts", {
      username: "weak",
      full_name: "Weak",
      role: "R1",
      office_id: 1,
      password: "short",
    });
    expect(weak.status).toBe(422);

    const dup = await call(it, "POST", "/api/accounts", {
      username: "newro",
      full_name: "DUP",
      role: "R1",
      office_id: 1,
      password: "a-long-enough-pass",
    });
    expect(dup.status).toBe(409);
  });

  test("only IT reaches the account list, and nobody edits an audit row", async () => {
    const ro = await signIn("ro");
    expect((await call(ro, "GET", "/api/accounts")).status).toBe(403);
    const it = await signIn("it");
    expect((await call(it, "GET", "/api/accounts")).status).toBe(200);
    // There is no route that could mutate an audit row (FR-AUD-02).
    expect((await call(it, "PATCH", "/api/audit/1", { action_type: "REWRITTEN" })).status).toBe(404);
    expect((await call(it, "DELETE", "/api/audit/1")).status).toBe(404);

    // The read half of FR-ADM-03: IT filters the trail, a role with no business there is refused
    // by the server rather than by a hidden menu item (FR-AUTH-03), and no token is ever in a row.
    const trail = await call(it, "GET", "/api/audit?action=LOGIN&limit=5");
    expect(trail.status).toBe(200);
    expect(trail.json.rows.length).toBeGreaterThan(0);
    expect(trail.json.rows.every((r: { action_type: string }) => r.action_type === "LOGIN")).toBe(true);
    expect(trail.json.rows.length).toBeLessThanOrEqual(5);
    expect((await call(ro, "GET", "/api/audit")).status).toBe(403);
    expect((await call(it, "GET", "/api/audit?doc_code=MAFAR-END-1900-00001")).json.rows).toEqual([]);

    // The trail is displayed in Manila wall-clock, so a date filter must bound the Manila
    // day: in the hours when Manila is ahead of UTC a UTC-date boundary excludes the rows
    // the screen shows as "today". Compute the Manila date the way the screen does; this
    // must hold at any hour, which is exactly when the bare-string comparison used to fail.
    const manilaToday = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const sameDay = await call(it, "GET", `/api/audit?action=LOGIN&from=${manilaToday}&to=${manilaToday}`);
    expect(sameDay.status).toBe(200);
    expect(sameDay.json.rows.length).toBeGreaterThan(0);
    expect(sameDay.json.rows.every((r: { action_type: string }) => r.action_type === "LOGIN")).toBe(true);
  });

  test("IT deactivates and restores an account through the endpoint (FR-ADM-01, criterion 11)", async () => {
    const it = await signIn("it");
    const created = await call(it, "POST", "/api/accounts", {
      username: "offmo",
      full_name: "Off Duty",
      role: "R4",
      office_id: 2,
      password: "a-long-enough-pass",
    });
    expect(created.status).toBe(201);
    const id = created.json.id as number;

    const victim = await signIn("offmo", "a-long-enough-pass");
    expect((await call(victim, "GET", "/api/auth/me")).status).toBe(200);

    // Not IT, not the target's own office: the server refuses (FR-AUTH-03).
    const mo = await signIn("mo");
    expect((await call(mo, "POST", `/api/accounts/${id}/active`, { is_active: false })).status).toBe(403);

    expect((await call(it, "POST", `/api/accounts/${id}/active`, { is_active: false })).status).toBe(200);
    // The session is destroyed with the account and the next request is refused, so this is not
    // a wait for the cookie to lapse (FR-AUTH-05).
    expect((await call(victim, "GET", "/api/auth/me")).status).toBe(401);
    expect((await call(victim, "GET", "/api/documents")).status).toBe(401);

    expect((await call(it, "POST", `/api/accounts/${id}/active`, { is_active: true })).status).toBe(200);
    // Restored, but the dead session stays dead: a fresh sign-in is required.
    expect((await call(victim, "GET", "/api/auth/me")).status).toBe(401);
    const fresh = await signIn("offmo", "a-long-enough-pass");
    const me = await call(fresh, "GET", "/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.json.office).toBe("MAFAR Shariff Sayk");

    const badName = await call(fresh, "PATCH", "/api/account/profile", { full_name: "   " });
    expect(badName.status).toBe(422);

    const updated = await call(fresh, "PATCH", "/api/account/profile", { full_name: "Updated Officer" });
    expect(updated.status).toBe(200);
    expect(updated.json.full_name).toBe("Updated Officer");
    expect((await call(fresh, "GET", "/api/auth/me")).json.full_name).toBe("Updated Officer");

    // Avatar upload: rejects non-image bytes, accepts valid PNG, serves it, and removes it.
    const badFd = new FormData();
    badFd.set("avatar", new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "doc.pdf", { type: "application/pdf" }));
    const badAvatar = await app.request(`${ORIGIN}/api/account/avatar`, {
      method: "POST",
      headers: { cookie: fresh, origin: ORIGIN },
      body: badFd,
    });
    expect(badAvatar.status).toBe(422);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const okFd = new FormData();
    okFd.set("avatar", new File([pngBytes], "me.png", { type: "image/png" }));
    const okAvatar = await app.request(`${ORIGIN}/api/account/avatar`, {
      method: "POST",
      headers: { cookie: fresh, origin: ORIGIN },
      body: okFd,
    });
    expect(okAvatar.status).toBe(200);
    const { avatar_url } = (await okAvatar.json()) as { avatar_url: string };
    expect(avatar_url).toMatch(/^\/api\/avatars\/[a-f0-9]{32}\.png$/);
    expect((await call(fresh, "GET", "/api/auth/me")).json.avatar_url).toBe(avatar_url);
    expect((await call(fresh, "GET", avatar_url)).status).toBe(200);

    // Second sign-in creates another session; summary counts both and revoke-others signs out the other.
    const second = await signIn("offmo", "a-long-enough-pass");
    const sum = await call(fresh, "GET", "/api/account/summary");
    expect(sum.status).toBe(200);
    expect(sum.json.active_sessions).toBe(2);
    expect(sum.json.recent_activity.length).toBeGreaterThan(0);

    const revoked = await call(fresh, "POST", "/api/account/sessions/revoke-others", {});
    expect(revoked.status).toBe(200);
    expect(revoked.json.revoked).toBe(1);
    expect((await call(second, "GET", "/api/auth/me")).status).toBe(401);
    expect((await call(fresh, "GET", "/api/auth/me")).status).toBe(200);

    expect((await call(fresh, "DELETE", "/api/account/avatar")).status).toBe(200);
    expect((await call(fresh, "GET", "/api/auth/me")).json.avatar_url).toBeNull();

    const actions = db
      .query<{ a: string }, [number]>(
        "SELECT action_type AS a FROM audit_trail WHERE entity = 'users' AND entity_id = ? ORDER BY id",
      )
      .all(id);
    expect(actions.map((r) => r.a)).toContain("ACCOUNT_DEACTIVATE");
    expect(actions.map((r) => r.a)).toContain("ACCOUNT_REACTIVATE");
  });

  test("a snapshot with no configured destination says so instead of writing beside the database (FR-OPS-02)", async () => {
    const it = await signIn("it");
    delete process.env.MAFAR_BACKUP_DIR;
    const r = await call(it, "POST", "/api/system/snapshot", {});
    expect(r.status).toBe(503);
    expect(r.json.error).toMatch(/different volume/);

    process.env.MAFAR_BACKUP_DIR = path.join(root, "backups");
    const ok = await call(it, "POST", "/api/system/snapshot", {});
    expect(ok.status).toBe(200);
    expect(ok.json.bytes).toBeGreaterThan(0);
    const check = new (await import("bun:sqlite")).Database(ok.json.file, { readonly: true });
    expect((check.query("SELECT COUNT(*) n FROM users").get() as { n: number }).n).toBeGreaterThan(0);
    check.close();
  });

  test("audit offset pagination, document type creation, closed office edit, account patch, and disk metrics", async () => {
    const it = await signIn("it");

    const page1 = await call(it, "GET", "/api/audit?limit=2&offset=0");
    const page2 = await call(it, "GET", "/api/audit?limit=2&offset=2");
    expect(page1.json.rows).toHaveLength(2);
    expect(page2.json.rows.length).toBeGreaterThan(0);
    expect(page2.json.rows[0].id).toBeLessThan(page1.json.rows[1].id);

    const newType = await call(it, "POST", "/api/reference/types", {
      name: "Special Order",
      prefix: "so",
      is_coa: false,
    });
    expect(newType.status).toBe(201);
    expect(newType.json.prefix).toBe("SO");

    const renType = await call(it, "PATCH", `/api/reference/types/${newType.json.id}`, {
      name: "Special Order (Updated)",
    });
    expect(renType.status).toBe(200);
    expect(renType.json.name).toBe("Special Order (Updated)");

    // Editing a closed office without is_active keeps it closed.
    const clb = await call(it, "POST", "/api/reference/offices", {
      name: "Closed Branch",
      code: "CLB",
      level: "municipal",
    });
    expect(clb.status).toBe(201);
    await call(it, "POST", "/api/reference/offices", {
      id: clb.json.id,
      name: "Closed Branch",
      code: "CLB",
      level: "municipal",
      is_active: false,
    });
    const editedClosed = await call(it, "POST", "/api/reference/offices", {
      id: clb.json.id,
      name: "Closed Branch Renamed",
      code: "CLB",
      level: "municipal",
    });
    expect(editedClosed.status).toBe(200);
    expect(editedClosed.json.is_active).toBe(0);

    // Account role/office reassignment and unlock.
    const acct = await call(it, "POST", "/api/accounts", {
      username: "reassigned",
      full_name: "Reassigned Officer",
      role: "R4",
      office_id: 2,
      password: "long enough pw",
    });
    expect(acct.status).toBe(201);
    db.query("UPDATE users SET is_locked_until = '2099-01-01T00:00:00Z', failed_attempts = 5 WHERE id = ?").run(
      acct.json.id,
    );
    const upd = await call(it, "PATCH", `/api/accounts/${acct.json.id}`, {
      role: "R5",
      office_id: 1,
      unlock: true,
    });
    expect(upd.status).toBe(200);
    expect(upd.json.role).toBe("R5");
    expect(upd.json.office_id).toBe(1);
    expect(upd.json.is_locked_until).toBeNull();

    // System endpoint surfaces disk metrics (FR-OPS-01).
    const sys = await call(it, "GET", "/api/system");
    expect(sys.status).toBe(200);
    expect(sys.json.disk).not.toBeNull();
    expect(sys.json.disk.total_bytes).toBeGreaterThan(0);
  });
});

describe("QR and withdrawal (FR-QR-01, FR-QR-06, FR-DOC-07)", () => {
  test("the QR endpoint serves a PNG and qrPayload encodes record URLs when an origin is resolved", async () => {
    const code = await newDocument("QR target");
    const dir = await signIn("dir");
    const res = await call(dir, "GET", `/api/documents/${code}/qr.png`);
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await (await app.request(`${ORIGIN}/api/documents/${code}/qr.png`, { headers: { cookie: await signIn("dir") } })).arrayBuffer());
    expect([...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("")).toBe("89504e470d0a1a0a");

    // qrPayload builds the authenticated hash route with ?preview=1 when an origin exists.
    expect(qrPayload(code, "https://dms.mafar.test/")).toBe(`https://dms.mafar.test/#/documents/${code}?preview=1`);
    expect(qrPayload(code, null)).toBe(code);

    // X-Forwarded-Host / Proto are honoured only when MAFAR_TRUST_PROXY=1, never from untrusted callers.
    const prevTrust = process.env.MAFAR_TRUST_PROXY;
    const prevPub = process.env.MAFAR_PUBLIC_URL;
    try {
      delete process.env.MAFAR_PUBLIC_URL;
      process.env.MAFAR_TRUST_PROXY = "0";
      const untrusted = await app.request(`${ORIGIN}/api/documents/${code}/qr.png`, {
        headers: { cookie: dir, "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" },
      });
      expect(untrusted.status).toBe(200);

      process.env.MAFAR_PUBLIC_URL = "https://public.mafar.test";
      const configured = await app.request(`${ORIGIN}/api/documents/${code}/qr.png`, {
        headers: { cookie: dir },
      });
      expect(configured.status).toBe(200);
    } finally {
      if (prevTrust === undefined) delete process.env.MAFAR_TRUST_PROXY;
      else process.env.MAFAR_TRUST_PROXY = prevTrust;
      if (prevPub === undefined) delete process.env.MAFAR_PUBLIC_URL;
      else process.env.MAFAR_PUBLIC_URL = prevPub;
    }

    const label = await call(dir, "GET", `/api/documents/${code}/label`);
    expect(label.text).toContain(code);
    // Label CSS must emit valid single-dimension width and height (not "width: 50 25mm").
    expect(label.text).toContain("width: 50mm; height: 25mm;");
    // The print button belongs inside the document, and the label page must close properly,
    // or the browser silently repairs it into a layout nobody test-printed.
    expect(label.text.indexOf("<body>")).toBeLessThan(label.text.indexOf('class="bar"'));
    expect(label.text.trim().endsWith("</html>")).toBe(true);
    expect((label.text.match(/<body/g) ?? []).length).toBe(1);
    // The 50x25mm sticker prints the human-readable code, not raw URL text beside the QR.
    expect(label.text).not.toContain("http://localhost");
  });

  test("reading a record through the scan path changes nothing at all (FR-QR-06, criterion 5)", async () => {
    const code = await newDocument("Scan must not mutate");
    const mo = await signIn("mo");

    const state = () =>
      db
        .query<{ status: string; logs: number; audit: number; notes: number }, [string]>(
          `SELECT ds.code AS status,
                  (SELECT COUNT(*) FROM routing_logs rl WHERE rl.document_id = d.id) AS logs,
                  (SELECT COUNT(*) FROM audit_trail a WHERE a.doc_code = d.doc_code) AS audit,
                  (SELECT COUNT(*) FROM notifications n WHERE n.document_id = d.id) AS notes
             FROM documents d JOIN document_statuses ds ON ds.id = d.status_id
            WHERE d.doc_code = ?`,
        )
        .get(code)!;
    const before = state();

    for (const url of [
      `/api/documents/${code}`,
      `/api/documents/${code}/actions`,
      `/api/documents/${code}/qr.png`,
      `/api/documents/${code}/label`,
      `/api/documents/${code}/slip`,
    ]) {
      const r = await call(mo, "GET", url);
      expect(r.status).toBe(200);
    }

    // A label is a way of opening a record, not an action on it. If any of these four routes
    // ever writes, the panel's "scan something and nothing happens" demo fails silently.
    expect(state()).toEqual(before);
  });

  test("withdrawal needs a reason, is IT or Director only, and hides the record from others", async () => {
    const code = await newDocument("To withdraw");
    const ro = await signIn("ro");
    const mo = await signIn("mo");
    const dir = await signIn("dir");

    expect((await call(ro, "POST", `/api/documents/${code}/withdraw`, { reason: "duplicate" })).status).toBe(403);
    expect((await call(dir, "POST", `/api/documents/${code}/withdraw`, { reason: "  " })).status).toBe(422);
    expect((await call(dir, "POST", `/api/documents/${code}/withdraw`, { reason: "Duplicate of END-00041" })).status).toBe(200);

    // Hidden from ordinary roles, including from their own lists, actions, and attachments.
    expect((await call(mo, "GET", `/api/documents/${code}`)).status).toBe(404);
    expect((await call(mo, "GET", `/api/documents/${code}/actions`)).status).toBe(404);
    expect((await call(ro, "GET", "/api/documents?withdrawn=1")).json.documents.some((d: { doc_code: string }) => d.doc_code === code)).toBe(false);

    // Attachments on a withdrawn document are refused for ordinary roles.
    const wdDocId = db.query<{ id: number }, [string]>("SELECT id FROM documents WHERE doc_code = ?").get(code)!.id;
    db.query(
      `INSERT INTO attachments (document_id, stored_name, original_name, mime, bytes, uploaded_by, created_at_utc)
       VALUES (?, '0123456789abcdef0123456789abcdef.png', 'hidden.png', 'image/png', 16, 1, '2026-10-10T00:00:00Z')`,
    ).run(wdDocId);
    expect((await call(mo, "GET", "/api/attachments/0123456789abcdef0123456789abcdef.png")).status).toBe(403);
    // Visible to the Director, and only to them when asked for.
    const list = await call(dir, "GET", "/api/documents?withdrawn=1");
    expect(list.json.documents.some((d: { doc_code: string; is_withdrawn: number }) => d.doc_code === code && d.is_withdrawn === 1)).toBe(true);
    // The code is never reused, even withdrawn (FR-DOC-07).
    const next = await newDocument("After withdrawal");
    expect(next).not.toBe(code);
  });
});
