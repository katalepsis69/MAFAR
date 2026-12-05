import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../src/server/app";
import { openDb } from "../src/server/db";
import { CODE_GRAMMAR } from "../src/shared/grammar";
import { sessionIdOf } from "../src/server/sessions";

let root: string;
let db: ReturnType<typeof openDb>;
let app: ReturnType<typeof createApp>;

const ORIGIN = "http://localhost";

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), "mafar-audit-"));
  process.env.MAFAR_FILES_DIR = path.join(root, "uploads");
  db = openDb(path.join(root, "test.db"));
  app = createApp(db);

  db.query(`INSERT INTO offices (id, name, code, level) VALUES (1, 'Ministry', 'MIN', 'ministry')`).run();
  const hash = await Bun.password.hash("correct horse", { algorithm: "argon2id" });
  db.query(
    `INSERT INTO users (username, full_name, password_hash, role, office_id) VALUES ('ro','R O',?,'R1',1)`,
  ).run(hash);
  // A second office and an IT account: office maintenance is R2's screen, and the rename test
  // needs a recipient office that is not the sender's.
  db.query(`INSERT INTO offices (id, name, code, level) VALUES (2, 'Province of Cotabato', 'PRO-COT', 'provincial')`).run();
  db.query(
    `INSERT INTO users (username, full_name, password_hash, role, office_id) VALUES ('it','I T',?,'R2',1)`,
  ).run(hash);
  // An action copy has to name the officer who answers it, and only an Admin-Finance or a
  // Municipal Officer is nameable, so the office these tests route to needs one.
  db.query(
    `INSERT INTO users (username, full_name, password_hash, role, office_id) VALUES ('fin','F In',?,'R3',1)`,
  ).run(hash);
});

afterAll(() => {
  db.close();
  delete process.env.MAFAR_FILES_DIR;
  rmSync(root, { recursive: true, force: true });
});

async function attempt(username: string, password: string, headers: Record<string, string> = {}) {
  const res = await app.request(`${ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify({ username, password }),
  });
  return {
    status: res.status,
    cookie: (res.headers.getSetCookie()[0] ?? "").split(";")[0].replace("mafarsid=", ""),
  };
}

const audits = (action: string) =>
  db.query<Record<string, string | number | null>, [string]>(
    "SELECT * FROM audit_trail WHERE action_type = ? ORDER BY id",
  ).all(action);

describe("authentication audit trail (FR-AUD-01, FR-AUD-03, FR-AUTH-07)", () => {
  test("a successful login writes one row, and a wrong password writes one with success 0", async () => {
    const before = audits("LOGIN").length;
    await attempt("ro", "wrong password");
    await attempt("ro", "correct horse");
    const rows = audits("LOGIN");
    expect(rows.length).toBe(before + 2);
    expect(rows.at(-2)!.success).toBe(0);
    expect(rows.at(-1)!.success).toBe(1);
    expect(rows.at(-1)!.role_snapshot).toBe("R1");
  });

  test("an unknown username is still recorded, against no user", async () => {
    await attempt("ghost", "whatever");
    const row = audits("LOGIN").at(-1)!;
    expect(row.success).toBe(0);
    expect(row.user_id).toBeNull();
  });

  test("five wrong passwords lock the account and the lockout is its own audit event", async () => {
    db.query(`UPDATE users SET failed_attempts = 4, is_locked_until = NULL WHERE username = 'ro'`).run();
    const locked = await attempt("ro", "wrong again");
    expect(locked.status).toBe(401);
    expect(db.query<{ is_locked_until: string }, []>("SELECT is_locked_until FROM users WHERE username = 'ro'").get()!.is_locked_until).not.toBeNull();

    const after = await attempt("ro", "correct horse");
    expect(after.status).toBe(423);
    expect(audits("LOGIN_LOCKED_OUT").length).toBe(1);
    db.query(`UPDATE users SET failed_attempts = 0, is_locked_until = NULL WHERE username = 'ro'`).run();
  });

  test("a logout writes its row", async () => {
    const { cookie } = await attempt("ro", "correct horse");
    await app.request(`${ORIGIN}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: `mafarsid=${cookie}`, origin: ORIGIN },
    });
    expect(audits("LOGOUT").length).toBe(1);
  });
});

describe("the audit trail holds no credential (§6.2)", () => {
  test("session_id is the sessions.id hash and never the cookie token", async () => {
    const { cookie } = await attempt("ro", "correct horse");
    expect(cookie.length).toBeGreaterThan(20);

    const row = audits("LOGIN").at(-1)!;
    expect(row.session_id).not.toContain(cookie);
    expect(String(row.session_id)).toHaveLength(64);
    const stored = db
      .query<{ id: string }, [string]>("SELECT id FROM sessions WHERE id = ?")
      .get(String(row.session_id));
    expect(stored).not.toBeNull();
  });
});

describe("client address (FR-OPS-03)", () => {
  test("X-Forwarded-For is ignored unless a proxy is declared, so it cannot be spoofed into the trail", async () => {
    const spoofed = await attempt("ro", "correct horse", { "x-forwarded-for": "66.66.66.66" });
    expect(spoofed.status).toBe(200);
    expect(audits("LOGIN").at(-1)!.ip).not.toBe("66.66.66.66");

    process.env.MAFAR_TRUST_PROXY = "1";
    await attempt("ro", "correct horse", { "x-forwarded-for": "66.66.66.66" });
    expect(audits("LOGIN").at(-1)!.ip).toBe("66.66.66.66");
    delete process.env.MAFAR_TRUST_PROXY;
  });
});

describe("session cookie attributes (FR-OPS-03, §6.2)", () => {
  const login = async () =>
    (
      await app.request(`${ORIGIN}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ username: "ro", password: "correct horse" }),
      })
    ).headers.getSetCookie()[0] ?? "";

  test("HttpOnly and SameSite are always on; Secure appears only when TLS is declared", async () => {
    const off = await login();
    expect(off).toContain("HttpOnly");
    expect(off).toContain("SameSite=Strict");
    expect(off).not.toContain("Secure");

    // The switch is read per request, so the operator can turn it on once Q-14 is answered
    // without a rebuild. Before this the comment claimed Secure was added when TLS was known
    // and no branch ever added it, while the row was marked test-verified.
    process.env.MAFAR_COOKIE_SECURE = "1";
    const on = await login();
    expect(on).toContain("SameSite=Strict");
    expect(on).toContain("; Secure");
    delete process.env.MAFAR_COOKIE_SECURE;

    expect((await login())).not.toContain("Secure");
  });
});

describe("idle expiry (FR-AUTH-05, acceptance criterion 10)", () => {
  test("a session idle past 15 minutes is rejected and destroyed", async () => {
    const { cookie } = await attempt("ro", "correct horse");
    expect(
      (await app.request(`${ORIGIN}/api/auth/me`, { headers: { cookie: `mafarsid=${cookie}` } })).status,
    ).toBe(200);

    db.query(`UPDATE sessions SET last_activity_at_utc = ?`).run(
      new Date(Date.now() - 16 * 60 * 1000).toISOString(),
    );

    const stale = await app.request(`${ORIGIN}/api/auth/me`, {
      headers: { cookie: `mafarsid=${cookie}` },
    });
    expect(stale.status).toBe(401);
    // An expired session is destroyed rather than left to accumulate (other tests keep live
    // sessions, so the check is on this row only).
    const gone = db
      .query<{ id: string }, [string]>("SELECT id FROM sessions WHERE id = ?")
      .get(sessionIdOf(cookie)!);
    expect(gone).toBeNull();
  });
});

describe("deactivation mid-session (FR-AUTH-05, FR-ADM-01, acceptance criterion 11)", () => {
  test("disabling a user blocks their next request rather than waiting for the cookie to lapse", async () => {
    const { cookie } = await attempt("ro", "correct horse");
    expect(
      (await app.request(`${ORIGIN}/api/auth/me`, { headers: { cookie: `mafarsid=${cookie}` } })).status,
    ).toBe(200);

    db.query(`UPDATE users SET is_active = 0 WHERE username = 'ro'`).run();
    const after = await app.request(`${ORIGIN}/api/documents`, {
      headers: { cookie: `mafarsid=${cookie}`, origin: ORIGIN },
    });
    expect(after.status).toBe(401);

    db.query(`UPDATE users SET is_active = 1 WHERE username = 'ro'`).run();
  });
});

describe("the code grammar has one source (§7.3)", () => {
  test("every code the server generates satisfies CODE_GRAMMAR", async () => {
    const { cookie } = await attempt("ro", "correct horse");
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "MEM",
        classification: "Public",
        direction: "incoming",
        title: "Grammar probe",
        sender_office_id: 1,
        received_date: "2026-10-05",
      }),
    );
    const res = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: `mafarsid=${cookie}`, origin: ORIGIN },
      body: fd,
    });
    expect(res.status).toBe(201);
    const { doc_code } = (await res.json()) as { doc_code: string };
    expect(CODE_GRAMMAR.test(doc_code)).toBe(true);
  });
});

describe("office maintenance and the search index (FR-ADM-02, §7.5)", () => {
  test("renaming an office repairs the denormalised text a keyword search reads", async () => {
    const it = await attempt("it", "correct horse");
    const ro = await attempt("ro", "correct horse");
    expect(it.status).toBe(200);

    const created = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "MAFAR Old Name", code: "OLD", level: "municipal" }),
    });
    expect(created.status).toBe(201);
    const office = (await created.json()) as { id: number; name: string };

    // The office the rename test routes to was created a moment ago, so it has nobody in it.
    const officer = db
      .query<{ id: number }, [number]>(
        `INSERT INTO users (username, full_name, password_hash, role, office_id)
         VALUES ('old1','Old Name Officer','not a real hash','R4',?) RETURNING id`,
      )
      .get(office.id)!.id;

    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title: "Search index probe",
        sender_office_id: 1,
        recipient_office_ids: [office.id],
        recipient_assignments: [{ office_id: office.id, user_id: officer }],
        received_date: "2026-10-08",
      }),
    );
    const reg = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: `mafarsid=${ro.cookie}`, origin: ORIGIN },
      body: fd,
    });
    expect(reg.status).toBe(201);

    const find = async (term: string) => {
      const r = await app.request(`${ORIGIN}/api/documents?q=${encodeURIComponent(term)}`, {
        headers: { cookie: `mafarsid=${ro.cookie}`, origin: ORIGIN },
      });
      return ((await r.json()) as { documents: unknown[] }).documents.length;
    };

    expect(await find("Old")).toBe(1);

    const renamed = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ id: office.id, name: "MAFAR New Name", code: "OLD", level: "municipal" }),
    });
    expect(renamed.status).toBe(200);

    // §7.5: names are denormalised into tags_text, so a rename without a rebuild would leave
    // the old term matching and the new term finding nothing.
    expect(await find("New")).toBe(1);
    expect(await find("Old")).toBe(0);

    const dupe = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "Duplicate code", code: "OLD", level: "municipal" }),
    });
    expect(dupe.status).toBe(409);

    const refused = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${ro.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "Nope", code: "NOPE", level: "municipal" }),
    });
    expect(refused.status).toBe(403);
  });

  test("routing to an unknown or closed office is refused with a message, not a 500 (FR-DOC-04, FR-WF-07)", async () => {
    const it = await attempt("it", "correct horse");
    const ro = await attempt("ro", "correct horse");

    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "incoming",
        title: "Closed office routing probe",
        sender_office_id: 1,
        recipient_office_ids: [],
        received_date: "2026-10-09",
      }),
    );
    const reg = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: `mafarsid=${ro.cookie}`, origin: ORIGIN },
      body: fd,
    });
    expect(reg.status).toBe(201);
    const { doc_code, status } = (await reg.json()) as { doc_code: string; status: string };
    // No recipients on the save, so §4.4.1 leaves it Logged and the route action is still open.
    expect(status).toBe("logged");

    const madeOffice = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "Cotabato City Information Office", code: "CCIO", level: "municipal" }),
    });
    expect(madeOffice.status).toBe(201);
    const { id: officeId } = (await madeOffice.json()) as { id: number };

    const route = async (ids: number[], assignments: { office_id: number; user_id: number }[] = []) => {
      const res = await app.request(`${ORIGIN}/api/documents/${doc_code}/transition`, {
        method: "POST",
        headers: { cookie: `mafarsid=${ro.cookie}`, "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ action: "route", recipient_office_ids: ids, recipient_assignments: assignments }),
      });
      return { status: res.status, error: String(((await res.json()) as { error?: string }).error ?? "") };
    };

    // An id with no row behind it used to reach the foreign key inside the transaction, so the
    // client got a 500 and the record was left half-explained.
    const ghost = await route([999999]);
    expect(ghost.status).toBe(422);
    expect(ghost.error).toContain("open office");
    // A refusal writes nothing, so the document is still Logged and still routed nowhere.
    expect(
      db.query<{ n: number }, [string]>(
        "SELECT COUNT(*) AS n FROM document_recipients WHERE document_id = (SELECT id FROM documents WHERE doc_code = ?)",
      ).get(doc_code)!.n,
    ).toBe(0);

    const close = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        id: officeId,
        name: "Cotabato City Information Office",
        code: "CCIO",
        level: "municipal",
        is_active: false,
      }),
    });
    expect(close.status).toBe(200);
    expect(((await close.json()) as { is_active: number }).is_active).toBe(0);

    const shut = await route([officeId]);
    expect(shut.status).toBe(422);
    expect(shut.error).toContain("open office");

    // A closed office cannot originate a new document either, but stays readable on the ones it
    // already holds (FR-DOC-04, FR-AUTH-04).
    const asSender = new FormData();
    asSender.set(
      "payload",
      JSON.stringify({
        type_code: "LTR",
        classification: "Public",
        direction: "outgoing",
        title: "Closed office as sender",
        sender_office_id: officeId,
        recipient_office_ids: [1],
        recipient_assignments: [
          {
            office_id: 1,
            user_id: db.query<{ id: number }, []>("SELECT id FROM users WHERE username = 'fin'").get()!.id,
          },
        ],
        received_date: "2026-10-09",
      }),
    );
    const sent = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { cookie: `mafarsid=${ro.cookie}`, origin: ORIGIN },
      body: asSender,
    });
    expect(sent.status).toBe(422);
    expect(
      ((await sent.json()) as { fields: { path: string; message: string }[] }).fields.find(
        (f) => f.path === "sender_office_id",
      )?.message,
    ).toContain("closed office");

    // The account picker hides a closed office and the endpoint refuses it too, so the client
    // filter is not the only thing standing between IT and an account with no office to hold.
    const acct = await app.request(`${ORIGIN}/api/accounts`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        username: "shut", full_name: "Shut Office Account", role: "R4", office_id: officeId, password: "long enough pw",
      }),
    });
    expect(acct.status).toBe(422);
    expect(((await acct.json()) as { error: string }).error).toContain("open office");

    const reopen = await app.request(`${ORIGIN}/api/reference/offices`, {
      method: "POST",
      headers: { cookie: `mafarsid=${it.cookie}`, "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        id: officeId,
        name: "Cotabato City Information Office",
        code: "CCIO",
        level: "municipal",
        is_active: true,
      }),
    });
    expect(reopen.status).toBe(200);

    // The reopened office has nobody in it, and an action copy cannot go to a desk with no
    // officer to name, so the test puts one there first.
    const ccioOfficer = db
      .query<{ id: number }, [number]>(
        `INSERT INTO users (username, full_name, password_hash, role, office_id)
         VALUES ('ccio1','CCIO Officer','not a real hash','R4',?) RETURNING id`,
      )
      .get(officeId)!.id;
    const ok = await route([officeId], [{ office_id: officeId, user_id: ccioOfficer }]);
    expect(ok.status).toBe(200);
    expect(ok.error).toBe("");
    const held = db
      .query<{ action_state: string }, [string, number]>(
        `SELECT dr.action_state FROM document_recipients dr
           JOIN documents d ON d.id = dr.document_id
          WHERE d.doc_code = ? AND dr.office_id = ?`,
      )
      .get(doc_code, officeId);
    expect(held?.action_state).toBe("pending");
  });
});
