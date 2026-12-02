const ROMAN_SUFFIX = /^(II|III|IV|VI|VII|VIII)$/;

function formatWord(word: string): string {
  if (!word) return word;
  if (word === word.toUpperCase() && ROMAN_SUFFIX.test(word)) return word;
  const isAllLower = word === word.toLowerCase();
  const isAllUpper = word === word.toUpperCase();
  if (!isAllLower && !isAllUpper) return word;
  return word.toLowerCase().replace(/^\p{L}/u, (ch) => ch.toUpperCase());
}

/**
 * Collapse extra spaces in a person's full name and title-case words only when the whole
 * entry uses one case (all lowercase or all uppercase), preserving intentional mixed casing
 * such as "Juan dela Cruz III" or "McDonald".
 */
export function formatFullName(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, " ");
  if (!collapsed) return "";
  const isAllLower = collapsed === collapsed.toLowerCase();
  const isAllUpper = collapsed === collapsed.toUpperCase();
  if (!isAllLower && !isAllUpper) return collapsed;
  return collapsed
    .split(/([\s-]+)/)
    .map((part) => (/^[\s-]+$/.test(part) ? part : formatWord(part)))
    .join("");
}

/**
 * Live formatting on input change: formats the word just finished when Space or '-' is typed
 * at the end (or formats a pasted name immediately) without moving the cursor during edits.
 */
export function formatFullNameLive(next: string, prev: string): string {
  if (next.length <= prev.length) return next;
  if (next.length - prev.length > 1) {
    const formatted = formatFullName(next);
    return /[\s-]$/.test(next) && formatted ? `${formatted}${next.slice(-1)}` : formatted;
  }
  if (/[\s-]$/.test(next) && next.slice(0, -1) === prev) {
    return next.replace(/([^\s-]+)([\s-]+)$/, (_, word: string, sep: string) => formatWord(word) + sep);
  }
  return next;
}
