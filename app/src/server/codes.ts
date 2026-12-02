import type { Database } from "bun:sqlite";
import { formatCode } from "../shared/grammar";

// Sequence allocation only. The grammar and the prefix a code is built from live in
// src/shared/grammar.ts, because the client bundle has to read the same constant (§7.3).
/**
 * Bump and read the next sequence for a type in a year (FR-QR-02). One
 * `UPDATE ... RETURNING`, no transaction control here: the caller owns the transaction so
 * the code, the row and the audit entry commit together (§6.3). The caller must open the
 * transaction with `BEGIN IMMEDIATE`, which measured 1.6x faster than a deferred upgrade
 * under 12 concurrent processes (§3.2).
 */
export function nextSequence(db: Database, prefix: string, year: number): string {
  db.query(
    `INSERT INTO document_sequences (type_code, yr, last_number) VALUES (?, ?, 0)
     ON CONFLICT (type_code, yr) DO NOTHING`,
  ).run(prefix, year);

  const row = db
    .query<{ last_number: number }, [string, number]>(
      `UPDATE document_sequences SET last_number = last_number + 1
       WHERE type_code = ? AND yr = ? RETURNING last_number`,
    )
    .get(prefix, year)!;

  return formatCode(prefix, year, row.last_number);
}
