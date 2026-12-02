import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(here, "migrations");

export function openDb(dbPath: string): Database {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);

  // WAL + busy_timeout + FK enforcement are the measured-and-committed shape
  // (SRS §3.2, §6.3, FR-QR-02). BEGIN IMMEDIATE is used per-transaction, not here.
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");

  applyMigrations(db);
  return db;
}

function applyMigrations(db: Database) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at_utc TEXT NOT NULL)`,
  );
  const applied = new Set(
    db
      .query<{ version: string }, []>(
        "SELECT version FROM schema_migrations",
      )
      .all()
      .map((r) => r.version),
  );

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
      db.query("INSERT INTO schema_migrations VALUES (?, ?)").run(
        file,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`migration ${file} failed: ${e}`);
    }
  }
}
