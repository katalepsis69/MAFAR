// Seed the accounts and reference data an agency would normally create through S-10 and
// S-11 (FR-ADM-01, FR-ADM-02), which are not built yet. Without this there is no way to
// sign in at all. It creates no documents on purpose: the screens must show their real
// empty states, and invented data is not acceptable in the deliverable (SRS §6.4, R-17).
//
//   cd app && bun run scripts/seed.ts
//
// Password for every seeded account is the one below. Change it before any real use.
import { openDb } from "../src/server/db";

const PASSWORD = process.env.MAFAR_SEED_PASSWORD ?? "panel2026";

const db = openDb(process.env.MAFAR_DB ?? "./data/mafar.db");
const hash = await Bun.password.hash(PASSWORD, { algorithm: "argon2id" });

db.query(
  `INSERT OR IGNORE INTO offices (id, name, code, level) VALUES
   (1, 'Ministry, Finance Division', 'MIN-FIN', 'ministry'),
   (2, 'Provincial Office, Maguindanao del Norte', 'PRO-MDN', 'provincial'),
   (3, 'MAFAR Shariff Sayk', 'MO-SAYK', 'municipal')`,
).run();

// Each role sits where that role actually works, so a demo signed in as any of them shows a
// different and correct scope: the provincial officer's queue is not the director's.
const accounts = [
  ["ro", "Rosa Dela Cruz", "R1", 2, "Record Officer"],
  ["it", "Intan Tandia", "R2", 1, "IT Personnel"],
  ["fin", "Ferdinand Lim", "R3", 1, "Admin-Finance Officer"],
  ["mo", "Marisol Bantuas", "R4", 3, "MAFAR Municipal Officer"],
  ["prov", "Pablo Dimaano", "R5", 2, "Head of Provincial Office"],
  ["dir", "Director Reyes", "R6", 1, "Director of MAFAR"],
] as const;

for (const [username, full_name, role, office_id] of accounts) {
  db.query(
    `INSERT OR IGNORE INTO users (username, full_name, password_hash, role, office_id)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(username, full_name, hash, role, office_id);
}

console.log(
  "seeded %s offices and %s accounts (password %s). No documents created.",
  db.query<{ n: number }, []>("SELECT COUNT(*) n FROM offices").get()!.n,
  db.query<{ n: number }, []>("SELECT COUNT(*) n FROM users").get()!.n,
  PASSWORD,
);
console.log(
  "documents in the database:",
  db.query<{ n: number }, []>("SELECT COUNT(*) n FROM documents").get()!.n,
);
db.close();
