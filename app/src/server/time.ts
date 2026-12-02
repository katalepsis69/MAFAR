/**
 * Parse a stored UTC timestamp. Every write in this codebase uses
 * `new Date().toISOString()`, which already ends in `Z`, so appending another `Z` yields
 * `NaN` and the comparison silently never fires. That is how the 15-minute idle expiry
 * (FR-AUTH-05) and the lockout (FR-AUTH-07) were both no-ops until the v1.3.2 audit:
 * `NaN > IDLE_MS` is false, so nothing expired and nothing locked.
 *
 * All time comparisons go through here so the mistake cannot be made a fourth time.
 */
export function parseUtc(value: string): number {
  return Date.parse(value.endsWith("Z") ? value : `${value}Z`);
}
