import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp } from "../src/server/app";
import { openDb } from "../src/server/db";
import { createShutdownHandler } from "../src/server/index";
import { findMafarPort, pickFreePort } from "../src/server/ports";
import { readCreatedAccounts, rememberCreatedAccount } from "../src/shared/created-accounts";
import { formatFullName, formatFullNameLive } from "../src/shared/names";

let dbDir: string;
let dbPath: string;
let db: ReturnType<typeof openDb>;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  dbDir = mkdtempSync(path.join(tmpdir(), "mafar-test-"));
  dbPath = path.join(dbDir, "test.db");
  db = openDb(dbPath);
  app = createApp(db);
});

afterAll(() => {
  db.close();
  rmSync(dbDir, { recursive: true, force: true });
});

describe("db bootstrap", () => {
  test("applies migrations and creates the §7.1 tables", () => {
    const tables = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    for (const t of [
      "offices",
      "users",
      "sessions",
      "document_types",
      "document_statuses",
      "documents",
      "document_recipients",
      "attachments",
      "tags",
      "document_tags",
      "document_sequences",
      "routing_logs",
      "notifications",
      "audit_trail",
    ]) {
      expect(tables).toContain(t);
    }
  });

  test("runs in WAL mode with foreign keys on", () => {
    expect(db.query("PRAGMA journal_mode").get()).toMatchObject({
      journal_mode: "wal",
    });
    expect(db.query("PRAGMA foreign_keys").get()).toMatchObject({
      foreign_keys: 1,
    });
  });

  test("FTS stays in sync through insert and update (§7.5)", () => {
    db.query(
      "INSERT INTO offices (name, code, level) VALUES ('Provincial Office','PO','provincial')",
    ).run();
    db.query(
      `INSERT INTO users (username, full_name, password_hash, role, office_id)
       VALUES ('ro','Record Officer','x','R1',1)`,
    ).run();
    db.query(
      `INSERT INTO documents
         (doc_code, title, description, tags_text, classification, document_type_id,
          status_id, direction, received_date, registered_by, created_at_utc)
       VALUES ('MAFAR-LTR-2026-00001','Rice seed distribution','draft','Provincial Office',
               'Public',(SELECT id FROM document_types WHERE type_code='LTR'),
               (SELECT id FROM document_statuses WHERE code='logged'),'incoming',
               '2026-10-01',1,'2026-10-01T00:00:00Z')`,
    ).run();

    const match = (term: string) =>
      db
        .query<{ rowid: number }, [string]>(
          "SELECT rowid FROM documents_fts WHERE documents_fts MATCH ?",
        )
        .all(term);

    expect(match("distribution")).toHaveLength(1);

    // The three-statement UPDATE trigger must delete the old row, not just add
    // a new one: the stale term has to disappear from the index.
    db.query("UPDATE documents SET title = 'Fertilizer distribution' WHERE doc_code = 'MAFAR-LTR-2026-00001'").run();
    expect(match("fertilizer")).toHaveLength(1);
    expect(match("rice")).toHaveLength(0);
  });
});

describe("http surface", () => {
  test("/api/health answers", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test("/api/auth/me without a session is 401, not a hidden page (FR-AUTH-03)", async () => {
    const res = await app.request("/api/auth/me");
    expect(res.status).toBe(401);
  });

  test("login with a nonexistent user is 401 (FR-AUTH-01)", async () => {
    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ username: "nobody", password: "irrelevant" }),
    });
    expect(res.status).toBe(401);
  });
});

describe("static SPA serving (§2.1, MAFAR_SERVE_DIST)", () => {
  let distDir: string;

  beforeAll(() => {
    distDir = mkdtempSync(path.join(tmpdir(), "mafar-dist-"));
    writeFileSync(
      path.join(distDir, "index.html"),
      '<!doctype html><title>MAFAR SERVE TEST</title><div id="root"></div>',
    );
    mkdirSync(path.join(distDir, "assets"));
    writeFileSync(path.join(distDir, "assets", "serve.test.js"), "// MAFAR-SERVE-ASSET");
  });

  afterAll(() => rmSync(distDir, { recursive: true, force: true }));

  test("off by default: GET / answers a JSON 404, the shell is not served", async () => {
    const res = await createApp(db).request("http://localhost/");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not found" });
  });

  test("on: the shell, a built asset and a deep link answer; /api keeps its JSON 404", async () => {
    process.env.MAFAR_SERVE_DIST = "1";
    process.env.MAFAR_DIST_DIR = distDir;
    try {
      const served = createApp(db);

      const shell = await served.request("http://localhost/");
      expect(shell.status).toBe(200);
      expect(shell.headers.get("content-type")).toContain("text/html");
      expect(await shell.text()).toContain("MAFAR SERVE TEST");

      const asset = await served.request("http://localhost/assets/serve.test.js");
      expect(asset.status).toBe(200);
      expect(await asset.text()).toContain("MAFAR-SERVE-ASSET");

      const deep = await served.request("http://localhost/documents/MAFAR-LTR-2026-00001");
      expect(deep.status).toBe(200);
      expect(deep.headers.get("content-type")).toContain("text/html");

      const api = await served.request("http://localhost/api/unknown");
      expect(api.status).toBe(404);
      expect(await api.json()).toMatchObject({ error: "not found" });
    } finally {
      delete process.env.MAFAR_SERVE_DIST;
      delete process.env.MAFAR_DIST_DIR;
    }
  });
});

describe("self-service sign-up (Q-15)", () => {
  let officeId: number;

  beforeAll(() => {
    officeId = (
      db
        .query<{ id: number }, []>(
          "INSERT INTO offices (name, code, level) VALUES ('Sign-up Office','SUO','municipal') RETURNING id",
        )
        .get()!
    ).id;
  });

  test("lists open offices without a session", async () => {
    const res = await app.request("http://localhost/api/auth/offices");
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { id: number; name: string }[];
    expect(rows.some((o) => o.id === officeId)).toBe(true);
  });

  test("creates a Municipal Officer account that can then sign in", async () => {
    const res = await app.request("http://localhost/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({
        username: "newcomer",
        full_name: "New Comer",
        password: "correct horse battery",
        office_id: officeId,
      }),
    });
    expect(res.status).toBe(201);

    const row = db
      .query<{ role: string; office_id: number; is_active: number }, [string]>(
        "SELECT role, office_id, is_active FROM users WHERE username = ?",
      )
      .get("newcomer");
    expect(row).toMatchObject({ role: "R4", office_id: officeId, is_active: 1 });

    const signIn = await app.request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ username: "newcomer", password: "correct horse battery" }),
    });
    expect(signIn.status).toBe(200);

    const audit = db
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM audit_trail WHERE action_type = 'ACCOUNT_SIGNUP'",
      )
      .get();
    expect(audit!.n).toBe(1);
  });

  test("refuses a short password, a taken username and an unknown office", async () => {
    const post = (body: Record<string, unknown>) =>
      app.request("http://localhost/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify(body),
      });

    const base = { username: "second", full_name: "Second Person", password: "long enough pw", office_id: officeId };
    expect((await post({ ...base, password: "short" })).status).toBe(422);

    await post(base);
    expect((await post(base)).status).toBe(409);

    expect((await post({ ...base, username: "third", office_id: 9999 })).status).toBe(422);
    expect((await post({ ...base, username: "badrole", role: "R9" })).status).toBe(422);
  });

  test("allows choosing a valid role during signup", async () => {
    const res = await app.request("http://localhost/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({
        username: "chosen_fin",
        full_name: "Chosen Finance",
        password: "correct horse battery",
        office_id: officeId,
        role: "R3",
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { role: string };
    expect(body.role).toBe("R3");

    const row = db
      .query<{ role: string }, [string]>("SELECT role FROM users WHERE username = ?")
      .get("chosen_fin");
    expect(row?.role).toBe("R3");
  });

  test("remembers created accounts in localStorage across reloads", () => {
    const store = new Map<string, string>();
    const prevLocal = (globalThis as { localStorage?: unknown }).localStorage;
    const prevSession = (globalThis as { sessionStorage?: unknown }).sessionStorage;
    (globalThis as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    (globalThis as { sessionStorage: unknown }).sessionStorage = {
      getItem: () => null,
      setItem: () => {},
    };
    try {
      rememberCreatedAccount({ username: "chosen_fin", full_name: "Chosen Finance", role: "R3" });
      expect(readCreatedAccounts()).toEqual([
        { username: "chosen_fin", full_name: "Chosen Finance", role: "R3" },
      ]);
    } finally {
      (globalThis as { localStorage?: unknown }).localStorage = prevLocal;
      (globalThis as { sessionStorage?: unknown }).sessionStorage = prevSession;
    }
  });

  test("formats single-case full names while preserving intentional mixed case", async () => {
    expect(formatFullName("  omire   khalid ebrahim  ")).toBe("Omire Khalid Ebrahim");
    expect(formatFullName("OMIRE KHALID EBRAHIM")).toBe("Omire Khalid Ebrahim");
    expect(formatFullName("anne-marie  santos")).toBe("Anne-Marie Santos");
    expect(formatFullName("Juan dela Cruz III")).toBe("Juan dela Cruz III");

    expect(formatFullNameLive("omire ", "omire")).toBe("Omire ");
    expect(formatFullNameLive("Omire khalid ", "Omire khalid")).toBe("Omire Khalid ");
    expect(formatFullNameLive("Omire McDonald ", "Omire McDonald")).toBe("Omire McDonald ");
    expect(formatFullNameLive("Omire ", "Omire  ")).toBe("Omire ");
    expect(formatFullNameLive("omire khalid", "")).toBe("Omire Khalid");

    const res = await app.request("http://localhost/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({
        username: "fmt_user",
        full_name: "  omire   khalid ebrahim  ",
        password: "correct horse battery",
        office_id: officeId,
      }),
    });
    expect(res.status).toBe(201);
    const row = db
      .query<{ full_name: string }, [string]>("SELECT full_name FROM users WHERE username = ?")
      .get("fmt_user");
    expect(row?.full_name).toBe("Omire Khalid Ebrahim");
  });
});

describe("port resolution (FR-OPS-04)", () => {
  test("skips a loopback-only foreign listener and refuses a duplicate MAFAR server", async () => {
    const foreign = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => new Response("foreign"),
    });
    try {
      const next = await pickFreePort(foreign.port!);
      expect(next).toBeGreaterThan(foreign.port!);
    } finally {
      foreign.stop(true);
    }

    const mafar = Bun.serve({ port: 0, fetch: () => Response.json({ ok: true }) });
    try {
      expect(await findMafarPort(mafar.port!)).toBe(mafar.port!);
      await expect(pickFreePort(mafar.port!)).rejects.toThrow(/already serves a MAFAR server/);
    } finally {
      mafar.stop(true);
    }
  });

  test("shutdown handler stops the listener, closes SQLite once, and exits cleanly", async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), "mafar-shutdown-"));
    const tempDb = openDb(path.join(tempDir, "shutdown.db"));
    const srv = Bun.serve({ port: 0, fetch: () => Response.json({ ok: true }) });
    const timer = setInterval(() => {}, 60_000);
    const codes: Array<number | undefined> = [];
    const shutdown = createShutdownHandler(srv, tempDb, timer, (code) => {
      codes.push(code);
    });

    try {
      await Promise.all([shutdown(), shutdown()]);
      expect(codes).toEqual([0]);
      expect(() => tempDb.query("SELECT 1").get()).toThrow();
    } finally {
      clearInterval(timer);
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
