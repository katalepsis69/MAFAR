import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, unlinkSync, readFileSync } from "node:fs";
import path from "node:path";

export const MAX_FILE_BYTES = 20 * 1024 * 1024; // FR-DOC-01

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
 * Validate and write one registration's attachments (FR-DOC-01, FR-DOC-05).
 *
 * Files land here, under their final opaque names, before the document transaction
 * opens, so a save that then fails is undone by deleting exactly these paths. That is
 * why there is no staging folder and no orphan sweeper (SRS §3.4).
 */
export async function storeFiles(files: File[]): Promise<StoredFile[]> {
  const dir = filesDir();
  const written: StoredFile[] = [];

  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) {
      disposeFiles(written);
      throw new FileReject(
        "size",
        `"${f.name}" is ${(f.size / 1024 / 1024).toFixed(1)} MB. The limit is 20 MB per file.`,
      );
    }

    const bytes = new Uint8Array(await f.arrayBuffer());
    const detected = detect(bytes);
    if (!detected) {
      disposeFiles(written);
      throw new FileReject(
        "type",
        `"${f.name}" is not a PDF, JPG or PNG whatever its name says. Only those three are accepted.`,
      );
    }

    const stored_name = `${randomBytes(16).toString("hex")}.${detected.ext}`;
    writeFileSync(path.join(dir, stored_name), Buffer.from(bytes));
    written.push({
      stored_name,
      original_name: f.name.slice(0, 255),
      mime: detected.mime,
      bytes: bytes.length,
    });
  }
  return written;
}

/** Delete files written for a save that then failed, so nothing orphaned remains (§6.3). */
export function disposeFiles(files: StoredFile[]): void {
  const dir = filesDir();
  for (const f of files) {
    try {
      unlinkSync(path.join(dir, f.stored_name));
    } catch {
      // A file already gone here is not worth failing a request over.
    }
  }
}

/** Read one stored attachment. Only an opaque name of the accepted shape resolves. */
export function readStored(stored_name: string): Uint8Array | null {
  if (!STORED_NAME.test(stored_name)) return null;
  try {
    return new Uint8Array(readFileSync(path.join(filesDir(), stored_name)));
  } catch {
    return null;
  }
}
