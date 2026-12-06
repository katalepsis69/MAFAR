import { useEffect, useState } from "react";

/**
 * A hash router, about forty lines, so the project gains no dependency for it (§3.3).
 * Every link in the app is `#/...`, which means a page refresh and a shared link both work
 * against a single static file with no server rewrite rules.
 */
export interface Route {
  path: string;
  query: URLSearchParams;
  /** Bumped on every navigation, including a re-navigation to the same address, so a screen
   *  can refetch even when the address itself did not change. */
  nav: number;
}

let nav = 0;

function read(): Route {
  const hashRaw = window.location.hash.replace(/^#/, "");
  const pathFallback =
    window.location.pathname && window.location.pathname !== "/"
      ? `${window.location.pathname}${window.location.search}`
      : "/";
  const raw = hashRaw || pathFallback;
  const [path, qs] = raw.split("?");
  return { path: path || "/", query: new URLSearchParams(qs ?? ""), nav: ++nav };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onHash = () => {
      setRoute(read());
      if (window.location.hash !== "#main") window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route;
}

export function go(to: string): void {
  if (window.location.hash === `#${to}`) {
    // The same address: the browser fires no hashchange, so a re-submitted search would
    // silently do nothing. Announce the navigation anyway; the nav bump makes the list refetch.
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
  window.location.hash = to;
}
