import { useCallback, useEffect, useState } from "react";

/** A request in flight, failed, or done. Every data view renders all three (SRS §6.4). */
export type Resource<T> =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: T; refreshing?: boolean };

const cache = new Map<string, unknown>();

/** Wipe cached screen payloads on sign-out, 401 expiry, or any successful mutation. */
export function clearResourceCache(prefix?: string): void {
  if (!prefix) {
    cache.clear();
    return;
  }
  for (const k of cache.keys()) {
    if (k.startsWith(prefix)) cache.delete(k);
  }
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : "The server did not answer. Try again, and if it persists tell IT.";
}

/**
 * The one place a screen asks the server for something. Each screen used to repeat its own
 * loading, error and retry state, which is nine copies of the same machine; this is the
 * single copy, and the retry button is never forgotten because it is not optional.
 *
 * When `cacheKey` is given, revisiting a tab renders the last ready payload immediately
 * while refreshing in the background, avoiding height collapses and loading flashes.
 */
export function useResource<T>(
  fetcher: () => Promise<T>,
  deps: unknown[],
  cacheKey?: string,
): [Resource<T>, () => void] {
  const [state, setState] = useState<Resource<T>>(() =>
    cacheKey && cache.has(cacheKey)
      ? { kind: "ready", data: cache.get(cacheKey) as T }
      : { kind: "loading" },
  );

  const run = useCallback(() => {
    let live = true;
    const cached = cacheKey && cache.has(cacheKey) ? (cache.get(cacheKey) as T) : undefined;
    // Keep prior or cached rows mounted across view/tab switches so fast responses never
    // flash a loading placeholder; only surface a refreshing cue if >= 150ms.
    setState((prev) =>
      cached !== undefined
        ? { kind: "ready", data: cached }
        : prev.kind === "ready"
          ? prev
          : { kind: "loading" },
    );
    const slow = setTimeout(() => {
      if (live) setState((prev) => (prev.kind === "ready" ? { ...prev, refreshing: true } : prev));
    }, 150);
    void fetcher()
      .then((data) => {
        clearTimeout(slow);
        if (cacheKey) cache.set(cacheKey, data);
        if (live) setState({ kind: "ready", data });
      })
      .catch((e) => {
        clearTimeout(slow);
        if (live) setState({ kind: "error", message: messageOf(e) });
      });
    return () => {
      live = false;
      clearTimeout(slow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => run(), [run]);

  return [state, run];
}
