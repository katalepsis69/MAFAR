import { Database } from "bun:sqlite";

const out: string[] = [];
const db = new Database(":memory:");

out.push("sqlite_version: " + (db.query("select sqlite_version() v").get() as any).v);

try {
  db.run("CREATE VIRTUAL TABLE t USING fts5(subject, description)");
  db.run(
    "INSERT INTO t VALUES ('Request for budget approval of travel','x'),('Special order no. 12','y')",
  );
  const r = db.query("SELECT rowid, * FROM t WHERE t MATCH 'budget'").all();
  out.push("FTS5: OK -> " + JSON.stringify(r));
} catch (e) {
  out.push("FTS5: FAIL -> " + (e as Error).message);
}

try {
  db.run("CREATE VIRTUAL TABLE t2 USING fts5(s, tokenize='trigram')");
  db.run("INSERT INTO t2(s) VALUES ('pambibili sa binhi')");
  const r = db.query("SELECT * FROM t2 WHERE t2 MATCH 'bili'").all();
  out.push("FTS5 trigram (substring/Filipino roots): " + (r.length ? "OK" : "EMPTY") + " -> " + JSON.stringify(r));
} catch (e) {
  out.push("FTS5 trigram: FAIL -> " + (e as Error).message);
}

try {
  out.push("json1: " + !!(db.query(`SELECT json_extract('{"a":1}','$.a') v`).get() as any).v);
} catch (e) {
  out.push("json1: FAIL -> " + (e as Error).message);
}

try {
  db.run("CREATE TABLE seq(type_code TEXT, yr INT, last_number INT, PRIMARY KEY(type_code, yr))");
  db.run("INSERT INTO seq VALUES('END',2026,0)");
  const row = db
    .query("UPDATE seq SET last_number = last_number + 1 WHERE type_code='END' AND yr=2026 RETURNING last_number")
    .get() as any;
  out.push("atomic sequence RETURNING: OK -> " + row.last_number);
} catch (e) {
  out.push("atomic sequence RETURNING: FAIL -> " + (e as Error).message);
}

console.log(out.join("\n"));
