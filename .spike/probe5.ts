import { Database } from "bun:sqlite";

const db = new Database("./scale.db");
db.run("PRAGMA journal_mode = WAL");
const out: string[] = [];
const total = (db.query(`SELECT COUNT(*) c FROM documents`).get() as any).c;
out.push(`operating on existing ${total}-row database`);

function timeIt(label: string, sql: string, p?: any) {
  const s: number[] = [];
  let rows = 0;
  for (let i = 0; i < 60; i++) {
    const t = performance.now();
    rows = (db.query(sql).all(p) as any[]).length;
    s.push(performance.now() - t);
  }
  s.sort((a, b) => a - b);
  out.push(`${label}: rows=${rows} p50=${s[30].toFixed(1)}ms p95=${s[56].toFixed(1)}ms`);
}

const QUEUE = `SELECT * FROM documents WHERE holder_office_id=? AND status_bucket='Pending' ORDER BY due_date LIMIT 50`;
const BOARD = `SELECT status_bucket, COUNT(*) c FROM documents GROUP BY status_bucket`;

timeIt("office worklist, current index idx_doc_status", QUEUE, 3);
timeIt("dashboard count, current index", BOARD);

let t = performance.now();
db.run("CREATE INDEX IF NOT EXISTS idx_office_queue ON documents(holder_office_id, status_bucket, due_date)");
db.run("ANALYZE");
out.push(`added idx_office_queue in ${(performance.now() - t).toFixed(0)} ms`);

timeIt("office worklist, WITH idx_office_queue", QUEUE, 3);
timeIt("dashboard count, WITH idx_office_queue", BOARD);

t = performance.now();
db.run(`CREATE TABLE IF NOT EXISTS status_counts(status_bucket TEXT PRIMARY KEY, n INT NOT NULL)`);
db.run(`INSERT INTO status_counts SELECT status_bucket, COUNT(*) FROM documents GROUP BY status_bucket
        ON CONFLICT(status_bucket) DO UPDATE SET n=excluded.n`);
out.push(`one-shot counter table build: ${(performance.now() - t).toFixed(0)} ms`);
timeIt("dashboard count, from counter table", `SELECT status_bucket, n AS c FROM status_counts`);
out.push(`counter-table correctness: ` + JSON.stringify(db.query(`
  SELECT (SELECT SUM(n) FROM status_counts) AS counter_total, (SELECT COUNT(*) FROM documents) AS actual`).get()));
console.log(out.join("\n"));
