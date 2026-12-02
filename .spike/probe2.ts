import { Database } from "bun:sqlite";
import { existsSync, rmSync } from "node:fs";

const out: string[] = [];
const db = new Database(":memory:");

db.run("CREATE TABLE d(id INTEGER PRIMARY KEY, title TEXT)");
db.run("INSERT INTO d(title) VALUES('Request for budget approval')");

// Claim 6: VACUUM INTO for a consistent snapshot, with a bound path
const dest = "./vac_test.db";
rmSync(dest, { force: true });
try {
  db.query("VACUUM INTO ?").run(dest);
  out.push(`VACUUM INTO bound param: ${existsSync(dest) ? "OK, file written" : "ran but no file"}`);
} catch (e) {
  out.push("VACUUM INTO bound param: FAIL -> " + (e as Error).message);
}

// Claim 10: external-content FTS5 + triggers
try {
  db.run(
    "CREATE VIRTUAL TABLE d_fts USING fts5(title, content='d', content_rowid='id', tokenize='unicode61')",
  );
  db.run(
    `CREATE TRIGGER d_ai AFTER INSERT ON d BEGIN
       INSERT INTO d_fts(rowid, title) VALUES (new.id, new.title);
     END`,
  );
  db.run("INSERT INTO d(title) VALUES('Special order number nine')");
  const r = db.query("SELECT rowid, * FROM d_fts WHERE d_fts MATCH 'special'").all();
  out.push("external-content FTS5 + trigger: OK -> " + JSON.stringify(r));
  db.run("UPDATE d SET title='Amended order title' WHERE id=2");
  db.run("INSERT INTO d_fts(d_fts, rowid, title) VALUES('delete', 2, 'Special order number nine')");
  db.run("INSERT INTO d_fts(rowid, title) VALUES(2, 'Amended order title')");
  const r2 = db.query("SELECT * FROM d_fts WHERE d_fts MATCH 'amended'").all();
  out.push("manual rebuild on UPDATE: OK -> " + JSON.stringify(r2));
} catch (e) {
  out.push("external-content FTS5: FAIL -> " + (e as Error).message);
}

// Claim 10: trigram needs >= 3 chars
try {
  db.run("CREATE VIRTUAL TABLE tri USING fts5(s, tokenize='trigram')");
  db.run("INSERT INTO tri(s) VALUES('pambibili sa binhi')");
  for (const q of ["bi", "bin", "pambili"]) {
    try {
      const r = db.query("SELECT * FROM tri WHERE tri MATCH ?").all(q);
      out.push(`trigram query "${q}" (${q.length} chars): ${r.length ? "MATCHED" : "no match"}`);
    } catch (e) {
      out.push(`trigram query "${q}" (${q.length} chars): ERROR -> ` + (e as Error).message);
    }
  }
} catch (e) {
  out.push("trigram setup FAIL -> " + (e as Error).message);
}

// Claim 7: the code grammar as one shared regex
const CODE = /^MAFAR-[A-Z]{2,4}-\d{4}-\d{5}$/;
const probes = ["MAFAR-END-2026-00042", "MAFAR", "MAFAR-END-2026-", "COA-X", "MAFAR-ENDOS-2026-00042"];
out.push("code grammar: " + probes.map((p) => `${p}=${CODE.test(p)}`).join("  "));

rmSync(dest, { force: true });
console.log(out.join("\n"));
