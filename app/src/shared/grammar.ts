// The one source for a document code's shape (§7.3, FR-QR-02, FR-QR-05). This file is pure, so
// both bundles read it: the server allocates codes from it, the server's scan audit tests it, and
// the client's auto-navigation decision tests the same object. v1.4 carried two copies of the
// regular expression, one of them looser, which is exactly the drift this file exists to prevent.
// Neither side may loosen it further: input is upper-cased before the test, never the pattern.
export const CODE_PREFIX = "MAFAR";
export const CODE_GRAMMAR = /^MAFAR-[A-Z]{2,4}-\d{4}-\d{5}$/;

/**
 * Does this input look like the start of a code rather than a subject word? Used to route a
 * search to the code index instead of FTS. Deliberately looser than CODE_GRAMMAR: a Record
 * Officer mid-typing has no full code yet. Auto-navigation (FR-QR-05) must use CODE_GRAMMAR.
 */
export function looksLikeCodeStart(input: string): boolean {
  return input.toUpperCase().startsWith(`${CODE_PREFIX}-`);
}

export function formatCode(prefix: string, year: number, lastNumber: number): string {
  return `${CODE_PREFIX}-${prefix}-${year}-${String(lastNumber).padStart(5, "0")}`;
}

/**
 * Resolve a scanned or pasted input to a valid document code. Accepts either a bare code
 * or an app record URL (`.../#/documents/MAFAR-...`) so both USB wedge imagers and phone
 * cameras work, while foreign URLs and partial inputs return null and stay keyword searches.
 */
export function extractDocumentCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (CODE_GRAMMAR.test(upper)) return upper;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const match =
      url.hash.match(/^#\/documents\/([^/?#]+)/i) ??
      url.pathname.match(/\/documents\/([^/?#]+)$/i);
    if (!match) return null;
    const candidate = decodeURIComponent(match[1]!).toUpperCase();
    return CODE_GRAMMAR.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}
