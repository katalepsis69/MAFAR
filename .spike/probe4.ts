import { Database } from "bun:sqlite";
import { rmSync, statSync } from "node:fs";

const DB = "./scale.db";
const N = Number(process.env.N ?? 50000);
const out: string[] = [];
rmSync(DB, { force: true });
rmSync(DB + "-wal", { force: true });
rmSync(DB + "-shm", { force: true });

const db = new Database(DB);
db.run("PRAGMA journal_mode = WAL");
db.run("PRAGMA synchronous = NORMAL");

db.run(`CREATE TABLE offices(id INTEGER PRIMARY KEY, name TEXT)`);
db.run(`CREATE TABLE documents(
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, type_code TEXT, classification TEXT, status_bucket TEXT,
  subject TEXT, sender_office_id INT, holder_office_id INT, received_date TEXT, due_date TEXT)`);
db.run(`CREATE TABLE tags(id INTEGER PRIMARY KEY, label TEXT UNIQUE)`);
db.run(`CREATE TABLE document_tags(document_id INT, tag_id INT, PRIMARY KEY(document_id, tag_id))`);
db.run(`CREATE VIRTUAL TABLE documents_fts USING fts5(subject, content='documents', content_rowid='id')`);
db.run(`CREATE TRIGGER documents_ai AFTER INSERT ON documents BEGIN
  INSERT INTO documents_fts(rowid, subject) VALUES (new.id, new.subject); END`);

for (let i = 1; i <= 6; i++) db.run(`INSERT INTO offices VALUES(${i}, 'Office ${i}')`);

const subjects = [
  "Request for budget approval of official travel to Cotabato City",
  "Endorsement of proposed irrigation project in Shariff Aguak",
  "Special order number for regional consultative meeting",
  "Memorandum on the distribution of rice seeds to farmers",
  "Transmittal of annual financial report to the commission",
  "Pambibili ng binhi para sa maikling utanan",
  "Authority to travel and per diem allocation for provincial staff",
  "Certification of no plant collision for agrarian reform beneficiaries",
];
const insDoc = db.query(
  `INSERT INTO documents(code,type_code,classification,status_bucket,subject,sender_office_id,holder_office_id,received_date,due_date)
   VALUES(?,?,?,?,?,?,?,?,?)`,
);
const insTag = db.query(`INSERT INTO document_tags VALUES(?,?)`);
for (let i = 1; i <= 8; i++) db.run(`INSERT INTO tags VALUES(${i},'tag${i}')`);

let t = performance.now();
const bulk = db.transaction(() => {
  for (let i = 1; i <= N; i++) {
    const s = subjects[i % subjects.length];
    insDoc.run(
      `MAFAR-END-2026-${String(i).padStart(5, "0")}`,
      i % 4 === 0 ? "END" : i % 4 === 1 ? "LET" : i % 4 === 2 ? "MEMO" : "COA",
      ["Permanent", "Casual", "Confidential"][i % 3],
      ["Approved", "Disapproved", "Pending"][i % 3],
      s,
      (i % 6) + 1,
      (i % 6) + 1,
      `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
      `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
    );
    if (i % 2 === 0) insTag.run(i, (i % 8) + 1);
    if (i % 3 === 0) insTag.run(i, (i % 8) + 1 === 1 ? 2 : 1);
  }
});
bulk();
out.push(`seeded ${N} documents with FTS triggers in ${(performance.now() - t).toFixed(0)} ms`);

db.run("CREATE INDEX idx_doc_status ON documents(status_bucket, holder_office_id)");
db.run("CREATE INDEX idx_doc_due ON documents(due_date, status_bucket)");
db.run("CREATE INDEX idx_doc_date ON documents(received_date)");
db.run("CREATE INDEX idx_dt_tag ON document_tags(tag_id, document_id)");
t = performance.now();
db.run("ANALYZE");
out.push(`built 4 indexes + ANALYZE in ${(performance.now() - t).toFixed(0)} ms`);
out.push(`db file size: ${(statSync(DB).size / 1048576).toFixed(1)} MB`);

function timeIt(label: string, sql: string, p?: any) {
  const samples: number[] = [];
  let rows = 0;
  for (let i = 0; i < 60; i++) {
    const s = performance.now();
    rows = (db.query(sql).all(p) as any[]).length;
    samples.push(performance.now() - s);
  }
  samples.sort((a, b) => a - b);
  const p50 = samples[30], p95 = samples[56], worst = samples[59];
  out.push(
    `${label}: rows=${rows} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms worst=${worst.toFixed(1)}ms`,
  );
}

timeIt("MR-6 keyword 'budget' (FTS5, top 50)", `SELECT d.* FROM documents_fts f JOIN documents d ON d.id=f.rowid WHERE documents_fts MATCH 'budget' LIMIT 50`, "budget");
timeIt("MR-6 keyword 'travel' (FTS5)", `SELECT d.* FROM documents_fts f JOIN documents d ON d.id=f.rowid WHERE documents_fts MATCH 'travel' LIMIT 50`, "travel");
timeIt("MR-6 Filipino substring 'binhi' (no trigram idx)", `SELECT * FROM documents WHERE subject LIKE '%binhi%' LIMIT 50`);
timeIt("MR-6 date range", `SELECT * FROM documents WHERE received_date BETWEEN '2026-03-01' AND '2026-09-30' ORDER BY received_date LIMIT 50`);
timeIt("MR-6 tag filter", `SELECT d.* FROM document_tags dt JOIN documents d ON d.id=dt.document_id WHERE dt.tag_id=3 LIMIT 50`, 3);
timeIt("MR-3 dashboard status buckets", `SELECT status_bucket, COUNT(*) c FROM documents GROUP BY status_bucket`);
timeIt("MR-4 overdue sweep (Asia/Manila day boundary)", `SELECT id,code FROM documents WHERE status_bucket='Pending' AND due_date < '2026-10-10'`);
timeIt("MR-2 scoped office list", `SELECT * FROM documents WHERE holder_office_id=3 AND status_bucket='Pending' ORDER BY due_date LIMIT 50`, 3);
timeIt("QR scan direct lookup", `SELECT * FROM documents WHERE code='MAFAR-END-2026-00042'`);

out.push("FTS row count check: " + JSON.stringify(db.query(`SELECT COUNT(*) fts FROM documents_fts`).get()));
console.log(out.join("\n"));
