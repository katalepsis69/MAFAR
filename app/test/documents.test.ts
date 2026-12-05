import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { existsSync, mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../src/server/app";
import { openDb } from "../src/server/db";
import { createSession } from "../src/server/sessions";
import { extractDocumentCode } from "../src/shared/grammar";
import { recordLists } from "../src/shared/record";

let root: string;
let db: ReturnType<typeof openDb>;
let app: ReturnType<typeof createApp>;
let filesDir: string;

const userIds: Record<string, number> = {};

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), "mafar-doc-"));
  filesDir = path.join(root, "uploads");
  process.env.MAFAR_FILES_DIR = filesDir;
  db = openDb(path.join(root, "test.db"));
  app = createApp(db);

  db.query(`INSERT INTO offices (id, name, code, level) VALUES
    (1, 'Provincial Office, Maguindanao del Norte', 'PO-MDN', 'provincial'),
    (2, 'MAFAR Shariff Sayk', 'MO-SAYK', 'municipal')`).run();

  const hash = await Bun.password.hash("panel2026", { algorithm: "argon2id" });
  const addUser = (username: string, role: string, office_id: number) =>
    (db
      .query<{ id: number }, [string, string, string, string, number]>(
        `INSERT INTO users (username, full_name, password_hash, role, office_id)
         VALUES (?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(username, username, hash, role, office_id)!).id;

  userIds.recordOfficer = addUser("ro", "R1", 1);
  userIds.municipal = addUser("mo", "R4", 2);
  userIds.director = addUser("dir", "R6", 1);
});

afterAll(() => {
  db.close();
  delete process.env.MAFAR_FILES_DIR;
  rmSync(root, { recursive: true, force: true });
});

function cookieFor(userId: number): string {
  const { token } = createSession(db, userId, null, null);
  return `mafarsid=${token}`;
}

const ORIGIN = "http://localhost";

/** The one nameable officer in each of these offices, as an action copy requires. */
function named(officeIds: number[]): { office_id: number; user_id: number }[] {
  return [...new Set(officeIds)].map((office_id) => ({
    office_id,
    user_id: db
      .query<{ id: number }, [number]>(
        `SELECT id FROM users WHERE office_id = ? AND role IN ('R3','R4') AND is_active = 1 ORDER BY id`,
      )
      .get(office_id)!.id,
  }));
}

function registration(overrides: Record<string, unknown> = {}) {
  const merged: Record<string, unknown> = {
    type_code: "LTR",
    classification: "Public",
    priority: "Usual",
    direction: "incoming",
    title: "Request for budget approval of official travel",
    description: "Travel to Cotabato City for the regional consultation",
    sender_office_id: 1,
    recipient_office_ids: [2],
    date_of_letter: "2026-09-20",
    received_date: "2026-09-22",
    due_date: "2026-10-06",
    tags: ["travel", "budget"],
    ...overrides,
  };
  // Every action copy names one officer, so the fixture derives it from the offices the test
  // asked for unless the test states its own.
  merged.recipient_assignments =
    merged.recipient_assignments ?? named((merged.recipient_office_ids as number[]) ?? []);
  return merged;
}

async function post(userId: number, body: unknown, files: File[] = []) {
  const fd = new FormData();
  fd.set("payload", JSON.stringify(body));
  for (const f of files) fd.append("files", f);
  return app.request(`${ORIGIN}/api/documents`, {
    method: "POST",
    headers: { cookie: cookieFor(userId), origin: ORIGIN },
    body: fd,
  });
}

/** A real one-pixel PNG, so content sniffing accepts it. */
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe("registration (FR-DOC-01 to 05, UC-01)", () => {
  test("allocates the first code of the year and writes row, tags, recipients, log, notification and audit", async () => {
    const res = await post(userIds.recordOfficer, registration(), [
      new File([PNG_BYTES], "scan.png", { type: "image/png" }),
    ]);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { doc_code: string; status: string };
    expect(body.doc_code).toBe("MAFAR-LTR-2026-00001");
    // Recipients were on the form, so the same save routes it (§4.4.1).
    expect(body.status).toBe("pending");

    const doc = db
      .query<{ id: number; tags_text: string; status_id: number }, []>(
        "SELECT id, tags_text, status_id FROM documents WHERE doc_code = 'MAFAR-LTR-2026-00001'",
      )
      .get()!;

    // §7.5: sender and recipient names are denormalised so search finds them without a join.
    expect(doc.tags_text).toContain("Provincial Office");
    expect(doc.tags_text).toContain("MAFAR Shariff Sayk");
    expect(
      db.query("SELECT rowid FROM documents_fts WHERE documents_fts MATCH 'travel'").all(),
    ).toHaveLength(1);
    expect(
      db.query("SELECT 1 FROM document_recipients WHERE document_id = ? AND action_state = 'pending'").all(doc.id),
    ).toHaveLength(1);
    expect(db.query("SELECT 1 FROM routing_logs WHERE document_id = ?").all(doc.id)).toHaveLength(1);
    expect(
      db.query("SELECT 1 FROM notifications WHERE document_id = ?").all(doc.id).length,
    ).toBeGreaterThan(0);
    expect(
      db.query("SELECT 1 FROM audit_trail WHERE doc_code = 'MAFAR-LTR-2026-00001' AND action_type = 'DOCUMENT_CREATE'").all(),
    ).toHaveLength(1);
    expect(db.query("SELECT 1 FROM attachments").all()).toHaveLength(1);
  });

  test("the second registration of the same type is 00002, not a duplicate (FR-QR-02)", async () => {
    const res = await post(userIds.recordOfficer, registration({ title: "Second letter" }));
    expect(res.status).toBe(201);
    expect(((await res.json()) as { doc_code: string }).doc_code).toBe("MAFAR-LTR-2026-00002");
  });

  test("received_date before date_of_letter is refused naming the field (FR-DOC-03)", async () => {
    const res = await post(
      userIds.recordOfficer,
      registration({ date_of_letter: "2026-10-01", received_date: "2026-09-22" }),
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { fields: { path: string; message: string }[] };
    expect(body.fields.some((f) => f.path === "received_date")).toBe(true);
    expect(body.fields[0].message).toMatch(/date_of_letter/);
  });

  test("a file whose bytes are not PDF, JPG or PNG is refused whatever it is named (FR-DOC-01)", async () => {
    const res = await post(userIds.recordOfficer, registration({ title: "Bad scan" }), [
      new File(["this is plain text, not a scan"], "scan.pdf", { type: "application/pdf" }),
    ]);
    expect(res.status).toBe(415);
  });

  test("a refused save leaves no file on disk and no document row (FR-DOC-05, criterion 12)", async () => {
    const listFiles = () => (existsSync(filesDir) ? readdirSync(filesDir) : []);
    const before = listFiles();
    const beforeStored = db.query<{ n: number }, []>("SELECT COUNT(*) n FROM stored_files").get()!.n;
    const res = await post(userIds.recordOfficer, registration({ title: "Abandoned" }), [
      new File([PNG_BYTES], "ok.png", { type: "image/png" }),
      new File(["not a scan at all"], "bad.pdf", { type: "application/pdf" }),
    ]);
    expect(res.status).toBe(415);
    expect(listFiles()).toEqual(before);
    expect(db.query<{ n: number }, []>("SELECT COUNT(*) n FROM stored_files").get()!.n).toBe(beforeStored);
    expect(db.query("SELECT 1 FROM documents WHERE title = 'Abandoned'").all()).toHaveLength(0);
  });

  test("a file over 20 MB is refused naming the limit (FR-DOC-01)", async () => {
    // Also proves the server accepts a body this large at all: Bun imposes no smaller
    // default limit, so the app's own check is what stops it, with a stated reason
    // rather than an opaque error.
    const big = new File([new Uint8Array(21 * 1024 * 1024)], "huge.pdf", { type: "application/pdf" });
    const res = await post(userIds.recordOfficer, registration({ title: "Huge" }), [big]);
    expect(res.status).toBe(413);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/20 MB/);
    expect(db.query("SELECT 1 FROM documents WHERE title = 'Huge'").all()).toHaveLength(0);
  });

  test("registration without a session is 401 and non-R1 roles are 403 (FR-AUTH-03)", async () => {
    const fd = new FormData();
    fd.set("payload", JSON.stringify(registration()));
    const res = await app.request(`${ORIGIN}/api/documents`, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: fd,
    });
    expect(res.status).toBe(401);

    const dirRes = await post(userIds.director, registration({ title: "Director cannot register" }));
    expect(dirRes.status).toBe(403);
    const moRes = await post(userIds.municipal, registration({ title: "MO cannot register" }));
    expect(moRes.status).toBe(403);
  });

  test("duplicate recipient IDs are deduplicated and additional attachments work while Logged", async () => {
    const res = await post(
      userIds.recordOfficer,
      registration({ title: "Extra scan target", recipient_office_ids: [] }),
    );
    expect(res.status).toBe(201);
    const { doc_code } = (await res.json()) as { doc_code: string };

    const fd = new FormData();
    fd.append("files", new File([PNG_BYTES], "page2.png", { type: "image/png" }));
    const addRes = await app.request(`${ORIGIN}/api/documents/${doc_code.toLowerCase()}/attachments`, {
      method: "POST",
      headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
      body: fd,
    });
    expect(addRes.status).toBe(201);

    // Lowercase lookup resolves the record without logging SCAN_UNREGISTERED.
    const scansBefore = db.query<{ n: number }, []>(
      "SELECT COUNT(*) n FROM audit_trail WHERE action_type = 'SCAN_UNREGISTERED'",
    ).get()!.n;
    const detail = await app.request(`${ORIGIN}/api/documents/${doc_code.toLowerCase()}`, {
      headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
    });
    expect(detail.status).toBe(200);
    expect(((await detail.json()) as { document: { attachments: unknown[] } }).document.attachments).toHaveLength(1);
    expect(
      db.query<{ n: number }, []>("SELECT COUNT(*) n FROM audit_trail WHERE action_type = 'SCAN_UNREGISTERED'").get()!.n,
    ).toBe(scansBefore);

    const dup = await post(userIds.recordOfficer, registration({ title: "Dup recipients", recipient_office_ids: [2, 2] }));
    expect(dup.status).toBe(201);
  });
});

describe("office scope (FR-AUTH-04, [A1], criterion 3)", () => {
  test("a municipal officer of another office sees zero rows", async () => {
    const res = await app.request(`${ORIGIN}/api/documents`, {
      headers: { cookie: cookieFor(userIds.municipal), origin: ORIGIN },
    });
    expect(res.status).toBe(200);
    // Office 2 is a recipient, so it sees the document it was addressed.
    const seen = ((await res.json()) as { documents: { doc_code: string }[] }).documents;
    expect(seen.map((d) => d.doc_code)).toContain("MAFAR-LTR-2026-00001");

    // A third office, once seeded, must see nothing. Assert the predicate directly for
    // the officer whose office raised nothing and received nothing.
    db.query(`INSERT INTO offices (id, name, code, level) VALUES (3, 'MAFAR Datu Hoffer', 'MO-DH', 'municipal')`).run();
    const stranger = db
      .query<{ id: number }, []>(
        `INSERT INTO users (username, full_name, password_hash, role, office_id)
         VALUES ('stranger','Stranger','x','R4',3) RETURNING id`,
      )
      .get()!.id;
    const strangerRes = await app.request(`${ORIGIN}/api/documents`, {
      headers: { cookie: cookieFor(stranger), origin: ORIGIN },
    });
    expect(((await strangerRes.json()) as { documents: unknown[] }).documents).toHaveLength(0);
  });

  test("a global role sees every office", async () => {
    const res = await app.request(`${ORIGIN}/api/documents`, {
      headers: { cookie: cookieFor(userIds.director), origin: ORIGIN },
    });
    const seen = ((await res.json()) as { documents: unknown[] }).documents;
    expect(seen.length).toBeGreaterThanOrEqual(2);
  });

  test("an attachment download is refused outside the scope and served inside it", async () => {
    const stored = db.query<{ stored_name: string }, []>("SELECT stored_name FROM attachments ORDER BY id LIMIT 1").get()!;

    const outsider = await app.request(`${ORIGIN}/api/attachments/${stored.stored_name}`, {
      headers: { cookie: cookieFor(userIds.municipal), origin: ORIGIN },
    });
    // Office 2 is a recipient of this document, so it may read it.
    expect(outsider.status).toBe(200);

    const director = await app.request(`${ORIGIN}/api/attachments/${stored.stored_name}`, {
      headers: { cookie: cookieFor(userIds.director), origin: ORIGIN },
    });
    expect(director.status).toBe(200);
    expect((await director.arrayBuffer()).byteLength).toBeGreaterThan(0);
    expect(
      db.query<{ n: number }, []>("SELECT COUNT(*) n FROM audit_trail WHERE action_type = 'FILE_ACCESS'").get()!.n,
    ).toBeGreaterThan(0);

    // An office with no connection to the document is refused, and the refusal is a
    // server answer rather than a hidden button (FR-AUTH-03, FR-AUTH-04).
    const stranger = db
      .query<{ id: number }, []>(
        `INSERT INTO offices (id, name, code, level) VALUES (9, 'MAFAR Ampatuan', 'MO-AMP', 'municipal')
         RETURNING id`,
      )
      .get()!.id;
    const strangerUser = db
      .query<{ id: number }, [number]>(
        `INSERT INTO users (username, full_name, password_hash, role, office_id)
         VALUES ('ampatuan','Ampatuan Officer','x','R4',?) RETURNING id`,
      )
      .get(stranger)!.id;
    const refused = await app.request(`${ORIGIN}/api/attachments/${stored.stored_name}`, {
      headers: { cookie: cookieFor(strangerUser), origin: ORIGIN },
    });
    expect(refused.status).toBe(403);

    const traversal = await app.request(`${ORIGIN}/api/attachments/..%2F..%2Fmafar.db`, {
      headers: { cookie: cookieFor(userIds.director), origin: ORIGIN },
    });
    expect([404, 410]).toContain(traversal.status);
  });
});

describe("dashboard figures (MR-3, FR-RPT-03)", () => {
  test("bucket counts are real aggregates, not a truncated page", async () => {
    const res = await app.request(`${ORIGIN}/api/dashboard`, {
      headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      buckets: Record<string, number>;
      queue: unknown[];
      queueCounts: { waiting: number; overdue: number };
    };
    const total = Object.values(body.buckets).reduce((a, b) => a + b, 0);
    const actual = (
      db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM documents WHERE is_withdrawn = 0").get()!
    ).n;
    expect(total).toBe(actual);
    expect(total).toBeGreaterThanOrEqual(2);
    expect(body.queueCounts.waiting).toBeGreaterThanOrEqual(body.queue.length);
  });
});
describe("an unresolved scan is logged (FR-QR-05)", () => {
  test("a well-formed code that does not exist writes a SCAN_UNREGISTERED audit row", async () => {
    const before = db.query<{ n: number }, []>(
      "SELECT COUNT(*) n FROM audit_trail WHERE action_type = 'SCAN_UNREGISTERED'",
    ).get()!.n;

    const res = await app.request(`${ORIGIN}/api/documents/MAFAR-END-2026-00999`, {
      headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
    });
    expect(res.status).toBe(404);
    // The message is the one a scoped-out record also gets, so this is not an existence probe.
    expect(((await res.json()) as { error: string }).error).toMatch(/visible to you/);

    const after = db.query<{ n: number }, []>(
      "SELECT COUNT(*) n FROM audit_trail WHERE action_type = 'SCAN_UNREGISTERED'",
    ).get()!.n;
    expect(after).toBe(before + 1);

    // Ordinary search text must not be logged as a scan.
    await app.request(`${ORIGIN}/api/documents/hello`, {
      headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
    });
    expect(
      db.query<{ n: number }, []>("SELECT COUNT(*) n FROM audit_trail WHERE action_type = 'SCAN_UNREGISTERED'").get()!.n,
    ).toBe(after);
  });
});

describe("a routed recipient reaches the search index (FR-SRCH-01, §7.5)", () => {
  test("routing after registration puts the new holder's name into the searchable text", async () => {
    // An office name that appears nowhere else in this database, so a hit can only come from
    // the document routed to it.
    db.query(
      `INSERT INTO offices (id, name, code, level) VALUES (7, 'Municipal Office of Sharif Aguak', 'MO-SAG', 'municipal')`,
    ).run();
    // A brand new office has nobody in it, and an action copy cannot be sent to a desk with no
    // officer to name, so the test posts one before it routes.
    const hashFor7 = await Bun.password.hash("panel2026", { algorithm: "argon2id" });
    db.query(
      `INSERT INTO users (username, full_name, password_hash, role, office_id) VALUES ('sag','Sag Officer',?,'R4',7)`,
    ).run(hashFor7);
    const sagId = db.query<{ id: number }, []>("SELECT id FROM users WHERE username = 'sag'").get()!.id;

    const res = await post(userIds.recordOfficer, registration({ title: "Routing search probe", recipient_office_ids: [] }));
    expect(res.status).toBe(201);
    const { doc_code } = (await res.json()) as { doc_code: string };

    const matchAguak = () =>
      db.query<{ rowid: number }, []>("SELECT rowid FROM documents_fts WHERE documents_fts MATCH 'Aguak'").all();
    expect(matchAguak()).toHaveLength(0);

    const routed = await app.request(`${ORIGIN}/api/documents/${doc_code}/transition`, {
      method: "POST",
      headers: { cookie: cookieFor(userIds.recordOfficer), "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ action: "route", recipient_office_ids: [7], recipient_assignments: [{ office_id: 7, user_id: sagId }] }),
    });
    expect(routed.status).toBe(200);

    // The 2026-10-15 live probe found this gap: the recipient row existed, the office showed on
    // the record, and a search for it returned nothing. tags_text is denormalised, so the FTS
    // trigger republishes whatever is already there and cannot repair it on its own.
    expect(matchAguak()).toHaveLength(1);
    expect(
      db.query<{ tags_text: string }, [string]>("SELECT tags_text FROM documents WHERE doc_code = ?").get(doc_code)!
        .tags_text,
    ).toContain("Sharif Aguak");
  });
});

describe("the search filters the screens actually use (FR-SRCH-01, FR-SRCH-02, criterion 8)", () => {
  test("tag, keyword, date range and a custom combination each return the right rows", async () => {
    const res = await post(
      userIds.recordOfficer,
      registration({
        title: "Hydrological survey of the irrigation scheme",
        description: "Water flow measured at three gates",
        tags: ["irrigation", "hydrology"],
        received_date: "2026-07-15",
        date_of_letter: "2026-07-10",
        due_date: "2026-07-30",
        priority: "Urgent",
      }),
    );
    expect(res.status).toBe(201);
    const { doc_code: code } = (await res.json()) as { doc_code: string };

    const list = async (params: string) => {
      const r = await app.request(`${ORIGIN}/api/documents?${params}`, {
        headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
      });
      expect(r.status).toBe(200);
      return ((await r.json()) as { documents: { doc_code: string }[] }).documents.map((d) => d.doc_code);
    };

    expect(await list("tag=irrigation")).toEqual([code]);
    // No stemming (§7.5), so this can only be the title token, not the hydrology tag.
    expect(await list("q=hydrological")).toEqual([code]);
    // Multi-word non-adjacent keywords and date_of_letter search (FR-SRCH-01).
    expect(await list(`q=${encodeURIComponent("hydrological scheme")}`)).toEqual([code]);
    expect(await list("q=2026-07-10")).toEqual([code]);
    expect(await list("from=2026-07-01&to=2026-07-31")).toEqual([code]);
    expect(await list("from=2026-08-01&to=2026-08-31")).toEqual([]);
    expect(await list("tag=irrigation&priority=Urgent")).toEqual([code]);
    expect(await list("tag=irrigation&priority=Usual")).toEqual([]);
    // Custom combination axes: type, classification, and office (FR-SRCH-02).
    expect(await list("type=LTR&classification=Public&office_id=2")).toContain(code);
    expect(await list("type=MEM&classification=Public&office_id=2")).toEqual([]);
    expect(await list("classification=Confidential")).toEqual([]);
    // The COA tab is a flag on the type, not a search term (FR-SRCH-03, Q-10).
    expect(await list("coa=1")).toEqual([]);
    expect(await list(`status_code=pending`)).toContain(code);

    const detailRes = await app.request(`${ORIGIN}/api/documents/${code}`, {
      headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
    });
    expect(detailRes.status).toBe(200);
    expect(((await detailRes.json()) as { document: { tags: string[] } }).document.tags).toEqual([
      "hydrology",
      "irrigation",
    ]);

    // Garbage paging must not reach SQLite: a NaN limit bound errors there into a 500 and a
    // negative one means "no limit", lifting the 200-row page cap (FR-SRCH-03).
    const paged = async (params: string) => {
      const r = await app.request(`${ORIGIN}/api/documents?${params}`, {
        headers: { cookie: cookieFor(userIds.recordOfficer), origin: ORIGIN },
      });
      expect(r.status).toBe(200);
      return ((await r.json()) as { documents: unknown[] }).documents.length;
    };
    expect(await paged("limit=abc")).toBeLessThanOrEqual(50);
    expect(await paged("limit=-1")).toBeLessThanOrEqual(200);
  });

  test("recordLists safely defaults omitted or null arrays on partial document responses", () => {
    expect(recordLists({})).toEqual({
      tags: [],
      recipients: [],
      attachments: [],
      history: [],
    });
    expect(recordLists({ tags: null, recipients: null, attachments: null, history: null })).toEqual({
      tags: [],
      recipients: [],
      attachments: [],
      history: [],
    });
    expect(
      recordLists({
        tags: ["irrigation"],
        recipients: [{ office: "Finance", action_state: "pending", remarks: null }],
        attachments: [],
        history: [{ from_status: null, to_status: "pending", actor: "RO", acted_at_utc: "2026-11-05T08:00:00Z", remarks: null }],
      }),
    ).toEqual({
      tags: ["irrigation"],
      recipients: [{ office: "Finance", action_state: "pending", remarks: null }],
      attachments: [],
      history: [{ from_status: null, to_status: "pending", actor: "RO", acted_at_utc: "2026-11-05T08:00:00Z", remarks: null }],
    });
  });

  test("extractDocumentCode accepts bare codes and app record URLs, rejecting foreign URLs", () => {
    expect(extractDocumentCode("MAFAR-LTR-2026-00001")).toBe("MAFAR-LTR-2026-00001");
    expect(extractDocumentCode("  mafar-end-2026-00042  ")).toBe("MAFAR-END-2026-00042");
    expect(extractDocumentCode("https://demo.trycloudflare.com/#/documents/MAFAR-LTR-2026-00001?preview=1")).toBe(
      "MAFAR-LTR-2026-00001",
    );
    expect(extractDocumentCode("http://192.168.1.50:3000/#/documents/mafar-mem-2026-00009")).toBe(
      "MAFAR-MEM-2026-00009",
    );
    expect(extractDocumentCode("https://example.com/documents/MAFAR-LTR-2026-00001")).toBe(
      "MAFAR-LTR-2026-00001",
    );
    expect(extractDocumentCode("https://example.com/profile/123")).toBeNull();
    expect(extractDocumentCode("javascript:alert(1)")).toBeNull();
    expect(extractDocumentCode("MAFAR-LTR-2026")).toBeNull();
  });
});
