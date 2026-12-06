export const REQUEST_CODE_PREFIX = "REQ";
export const REQUEST_CODE_GRAMMAR = /^REQ-\d{4}-\d{5}-[A-HJ-NP-Z2-9]{4}$/;
export const REQUEST_KINDS = ["Supplies", "Documentation"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** 31 unambiguous characters (omits I, L, O, 0, 1) for public tracking suffixes. */
export const REQUEST_SUFFIX_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/**
 * Normalize a pasted or QR-scanned tracking code (`REQ-YYYY-NNNNN-XXXX` or
 * `.../#/track?code=REQ-...`) into an uppercase code if valid, or null otherwise.
 */
export function normalizeRequestCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (REQUEST_CODE_GRAMMAR.test(upper)) return upper;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const hashQuery = url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?")) : "";
    const code =
      new URLSearchParams(hashQuery).get("code") ?? url.searchParams.get("code");
    if (!code) return null;
    const candidate = code.trim().toUpperCase();
    return REQUEST_CODE_GRAMMAR.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}
