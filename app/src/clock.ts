/**
 * Today's date in Asia/Manila, as YYYY-MM-DD. The due-date boundary is a Manila date, and
 * storing timestamps in UTC while comparing them in UTC fires every deadline alert a day
 * early or late (SRS §6.3).
 *
 * It is read from a cache rather than from `new Date()` at the point of use for two reasons:
 * one clock read per app instead of one per row, and no component calling an impure function
 * while it renders. The cache refreshes every minute, so a tab left open past midnight Manila
 * corrects itself without a reload.
 */
function compute(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

let cached = compute();
void setInterval(() => {
  cached = compute();
}, 60000);


export function manilaToday(): string {
  return cached;
}

/** A stored UTC timestamp as the Manila wall-clock string people actually read. */
export function manilaStamp(v: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(v))
    .replace(", ", " ");
}
