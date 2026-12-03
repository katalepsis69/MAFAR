import type { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { mkdirSync, unlinkSync, readFileSync } from "node:fs";
import path from "node:path";

export const MAX_FILE_BYTES = 20 * 1024 * 1024; // FR-DOC-01
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

type Detected = { mime: string; ext: string };

// Content sniffing, never the file extension (FR-DOC-01). Magic bytes only.
function detect(bytes: Uint8Array): Detected | null {
  const head = [...bytes.subarray(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (head.startsWith("25504446")) return { mime: "application/pdf", ext: "pdf" };
  if (head.startsWith("ffd8ff")) return { mime: "image/jpeg", ext: "jpg" };
  if (head.startsWith("89504e470d0a1a0a")) return { mime: "image/png", ext: "png" };
  return null;
}

// A stored name is opaque, and this is the only shape accepted back (FR-DOC-02).
const STORED_NAME = /^[a-f0-9]{32}\.(pdf|jpg|png)$/;

export interface StoredFile {
  stored_name: string;
  original_name: string;
  mime: string;
  bytes: number;
}

export class FileReject extends Error {
  readonly kind: "size" | "type";

  constructor(kind: "size" | "type", message: string) {
    super(message);
    this.kind = kind;
  }
}

export function filesDir(): string {
  // Outside the web root by default; the app never serves this directory statically.
  const dir = process.env.MAFAR_FILES_DIR ?? path.join(process.cwd(), "data", "uploads");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Validate and store one registration's attachments in SQLite (FR-DOC-01, FR-DOC-05).
 *
 * shortcut: stored as SQLite BLOBs instead of files in MAFAR_FILES_DIR so Litestream
 * replicates uploads alongside metadata on stateless hosts; revert to object storage if DB size grows large.
 */
export async function storeFiles(db: Database, files: File[]): Promise<StoredFile[]> {
  const staged: { meta: StoredFile; bytes: Uint8Array }[] = [];

  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) {
      throw new FileReject(
        "size",
        `"${f.name}" is ${(f.size / 1024 / 1024).toFixed(1)} MB. The limit is 20 MB per file.`,
      );
    }

    const bytes = new Uint8Array(await f.arrayBuffer());
    const detected = detect(bytes);
    if (!detected) {
      throw new FileReject(
        "type",
        `"${f.name}" is not a PDF, JPG or PNG whatever its name says. Only those three are accepted.`,
      );
    }

    const stored_name = `${randomBytes(16).toString("hex")}.${detected.ext}`;
    staged.push({
      meta: {
        stored_name,
        original_name: f.name.slice(0, 255),
        mime: detected.mime,
        bytes: bytes.length,
      },
      bytes,
    });
  }

  if (staged.length === 0) return [];

  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const insert = db.query(
      `INSERT INTO stored_files (stored_name, bytes, created_at_utc) VALUES (?, ?, ?)`,
    );
    for (const item of staged) {
      insert.run(item.meta.stored_name, item.bytes, now);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  return staged.map((item) => item.meta);
}

/** Delete files written for a save that then failed, so nothing orphaned remains (§6.3). */
export function disposeFiles(db: Database, files: StoredFile[]): void {
  for (const f of files) {
    try {
      db.query("DELETE FROM stored_files WHERE stored_name = ?").run(f.stored_name);
    } catch {
      // A row already gone here is not worth failing a request over.
    }
  }
}

/** Read one stored attachment. Only an opaque name of the accepted shape resolves. */
export function readStored(db: Database, stored_name: string): Uint8Array | null {
  if (!STORED_NAME.test(stored_name)) return null;
  const row = db
    .query<{ bytes: Uint8Array }, [string]>("SELECT bytes FROM stored_files WHERE stored_name = ?")
    .get(stored_name);
  if (row) return new Uint8Array(row.bytes);
  // Fallback for pre-migration files already written to MAFAR_FILES_DIR.
  try {
    return new Uint8Array(readFileSync(path.join(filesDir(), stored_name)));
  } catch {
    return null;
  }
}

const AVATAR_NAME = /^[a-f0-9]{32}\.(jpg|png)$/;

/** Validate and store one profile picture (JPG or PNG only, max 2 MB) using magic bytes. */
export async function storeAvatar(db: Database, file: File): Promise<StoredFile> {
  if (file.size > MAX_AVATAR_BYTES) {
    throw new FileReject(
      "size",
      `"${file.name}" is ${(file.size / 1024 / 1024).toFixed(1)} MB. Profile photos must be 2 MB or smaller.`,
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detect(bytes);
  if (!detected || (detected.ext !== "jpg" && detected.ext !== "png")) {
    throw new FileReject("type", "Profile photos must be JPG or PNG.");
  }
  const stored_name = `${randomBytes(16).toString("hex")}.${detected.ext}`;
  db.query("INSERT INTO stored_files (stored_name, bytes, created_at_utc) VALUES (?, ?, ?)").run(
    stored_name,
    bytes,
    new Date().toISOString(),
  );
  return {
    stored_name,
    original_name: file.name.slice(0, 255),
    mime: detected.mime,
    bytes: bytes.length,
  };
}

/** Delete one previously stored file by opaque name if present. */
export function disposeStoredName(db: Database, stored_name: string | null | undefined): void {
  if (!stored_name || !STORED_NAME.test(stored_name)) return;
  try {
    db.query("DELETE FROM stored_files WHERE stored_name = ?").run(stored_name);
  } catch {
    // Missing row is harmless.
  }
  try {
    unlinkSync(path.join(filesDir(), stored_name));
  } catch {
    // Missing file on disk is harmless.
  }
}

/** Read a stored avatar image (JPG/PNG only). */
export function readAvatar(db: Database, stored_name: string): { bytes: Uint8Array; mime: string } | null {
  if (!AVATAR_NAME.test(stored_name)) return null;
  const bytes = readStored(db, stored_name);
  if (!bytes) return null;
  return { bytes, mime: stored_name.endsWith(".png") ? "image/png" : "image/jpeg" };
}
