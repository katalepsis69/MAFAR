import { Database } from "bun:sqlite";
import { existsSync, rmSync } from "node:fs";

const DB = "./conc.db";
const WORKERS = Number(process.env.WORKERS ?? 4);
const PER_WORKER = Number(process.env.PER_WORKER ?? 250);
const IMMEDIATE = process.env.IMMEDIATE === "1";
const out: string[] = [];

function open() {
  const db = new Database(DB);
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA busy_timeout = 5000");
  return db;
}

function migrate() {
  const db = open();
  db.run(`CREATE TABLE IF NOT EXISTS seq(type_code TEXT, yr INT, last_number INT, PRIMARY KEY(type_code, yr))`);
  db.run(`CREATE TABLE IF NOT EXISTS documents(
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, subject TEXT, received_date TEXT, office_id INT)`);
  db.run(`CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(subject, content='documents', content_rowid='id')`);
  db.run(`CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
    INSERT INTO documents_fts(rowid, subject) VALUES (new.id, new.subject); END`);
  db.run(`CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, document_id INT, action TEXT, snapshot TEXT)`);
  db.run(`INSERT OR IGNORE INTO seq VALUES('END', 2026, 0)`);
  db.run("VACUUM");
  db.close();
}

const workerIndex = Number(process.argv[2]);

if (Number.isInteger(workerIndex) && workerIndex >= 0) {
  const db = open();
  const alloc = db.query(
    `UPDATE seq SET last_number = last_number + 1 WHERE type_code='END' AND yr=2026 RETURNING last_number`,
  );
  const insDoc = db.query(
    `INSERT INTO documents(code, subject, received_date, office_id) VALUES(?,?,?,?) RETURNING id`,
  );
  const insAudit = db.query(`INSERT INTO audit(document_id, action, snapshot) VALUES(?,?,?)`);
  const insertTxn = db.transaction((n: number, seed: number) => {
    for (let i = 0; i < n; i++) {
      const seq = (alloc.get() as any).last_number as number;
      const code = `MAFAR-END-2026-${String(seq).padStart(5, "0")}`;
      const id = (insDoc.get(code, `Subject ${seed}-${i} request for budget approval`, "2026-10-10", 1) as any).id;
      insAudit.run(id, "REGISTER", JSON.stringify({ code, seq }));
    }
  });
  let errors = 0;
  const t0 = performance.now();
  try {
    if (IMMEDIATE) insertTxn.immediate(PER_WORKER, workerIndex);
    else insertTxn(PER_WORKER, workerIndex);
  } catch (e) {
    errors++;
    out.push(`worker${workerIndex} ABORT -> ${(e as Error).message}`);
  }
  const ms = performance.now() - t0;
  out.push(`worker${workerIndex}: ${PER_WORKER - errors} rows in ${ms.toFixed(0)} ms, errors=${errors}`);
  console.log(out.join("\n"));
  process.exit(0);
}

rmSync(DB, { force: true });
rmSync(DB + "-wal", { force: true });
rmSync(DB + "-shm", { force: true });
migrate();

const t0 = performance.now();
const kids = Array.from({ length: WORKERS }, (_, i) =>
  Bun.spawn([process.execPath, import.meta.path, String(i)], { stdout: "pipe", stderr: "pipe" }),
);
const results = await Promise.all(
  kids.map(async (k) => {
    const t = await new Response(k.stdout).text();
    const err = k.exitCode === null ? await new Response(k.stderr).text() : "";
    await k.exited;
    return t + (err ? ` STDERR: ${err.slice(0, 300)}` : "");
  }),
);
const wall = performance.now() - t0;
out.push(`--- ${WORKERS} concurrent processes, ${PER_WORKER} registrations each ---`);
out.push(...results.map((r) => r.trim()));

const db = open();
const rows = db.query(`SELECT COUNT(*) c FROM documents`).get() as any;
const distinct = db.query(`SELECT COUNT(DISTINCT code) c FROM documents`).get() as any;
const counter = db.query(`SELECT last_number n FROM seq WHERE type_code='END' AND yr=2026`).get() as any;
const dupes = db.query(`SELECT COUNT(*) c FROM (SELECT code FROM documents GROUP BY code HAVING COUNT(*)>1)`).get() as any;
const auditRows = db.query(`SELECT COUNT(*) c FROM audit`).get() as any;
const ftsRows = db.query(`SELECT COUNT(*) c FROM documents_fts`).get() as any;
const expected = WORKERS * PER_WORKER;
const seqs = new Set(
  (db.query(`SELECT CAST(substr(code,16) AS INT) s FROM documents`).all() as any[]).map((r) => r.s),
);
const gaps = expected - seqs.size;
out.push(
  `documents=${rows.c} distinct_codes=${distinct.c} duplicate_codes=${dupes.c} counter=${counter.n} ` +
    `missing_sequences=${gaps} audit=${auditRows.c} fts=${ftsRows.c}`,
);
out.push(`wall clock (incl. 4 process spawns): ${wall.toFixed(0)} ms -> ${(expected / (wall / 1000)).toFixed(0)} registrations/s`);
out.push(`VERDICT: ${rows.c === expected && dupes.c === 0 && gaps === 0 && auditRows.c === expected && ftsRows.c === expected ? "PASS" : "FAIL"}`);
db.close();
console.log(out.join("\n"));
