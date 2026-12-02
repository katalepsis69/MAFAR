import type { Context } from "hono";
import type { AppEnv } from "./env";

/**
 * Client address for audit rows (FR-AUD-03, FR-OPS-03).
 *
 * `X-Forwarded-For` is attacker-supplied unless a proxy in front of the app rewrote it, so
 * it is read only when the operator declares one with MAFAR_TRUST_PROXY=1. Trusting it
 * always would let any client write any IP into the audit trail, which is the record the
 * agency uses to establish who approved what. Q-14 has not yet answered who terminates TLS
 * and whether a proxy sits there, so the safe branch is the default and the hand-over must
 * set the flag when a proxy is real.
 *
 * With no proxy, the address comes from the TCP peer that Bun itself accepted, which a
 * client cannot forge. `server` is handed to the app by `Bun.serve` in `index.ts`.
 */
export function clientIp(c: Context<AppEnv>): string | null {
  if (process.env.MAFAR_TRUST_PROXY === "1") {
    const xff = c.req.header("x-forwarded-for");
    if (xff) return xff.split(",")[0]!.trim().slice(0, 100);
  }

  // Bun wants the Request, not request.socket, and there is no real socket at all when
  // the app is exercised through app.request() in tests, so this is allowed to fail.
  try {
    const server = (c.env as unknown as { server?: { requestIP?: (r: unknown) => { address: string } | null } } | undefined)?.server;
    const peer = server?.requestIP?.(c.req.raw);
    if (peer?.address) return peer.address;
  } catch {
    // No peer information available, which is recorded as a null IP rather than a guess.
  }
  return null;
}

const SAFE_HOST = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

/**
 * Resolve the public origin used in QR record links. Prefers MAFAR_PUBLIC_URL, then trusted
 * proxy headers when MAFAR_TRUST_PROXY=1, then a validated Host header / request URL.
 */
export function requestOrigin(c: Context<AppEnv>): string | null {
  const configured = process.env.MAFAR_PUBLIC_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // Ignore invalid override and fall back to request headers.
    }
  }

  const trustProxy = process.env.MAFAR_TRUST_PROXY === "1";
  const rawHost = (trustProxy ? c.req.header("x-forwarded-host") : undefined) ?? c.req.header("host");
  const host = rawHost?.split(",")[0]?.trim();
  if (host && SAFE_HOST.test(host)) {
    const fwdProto = trustProxy
      ? c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase()
      : undefined;
    let reqProto = "http";
    try {
      reqProto = new URL(c.req.url).protocol.replace(":", "").toLowerCase();
    } catch {
      // Keep http fallback when c.req.url is relative.
    }
    const proto = fwdProto === "https" || fwdProto === "http" ? fwdProto : reqProto === "https" ? "https" : "http";
    return `${proto}://${host}`;
  }

  try {
    const url = new URL(c.req.url);
    if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
  } catch {
    // No valid origin available.
  }
  return null;
}
