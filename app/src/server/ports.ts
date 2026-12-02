import net from "node:net";

function tryListen(opts: net.ListenOptions): Promise<"ok" | "in_use" | "unsupported"> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", (err: NodeJS.ErrnoException) => {
      resolve(err.code === "EADDRINUSE" || err.code === "EACCES" ? "in_use" : "unsupported");
    });
    probe.listen(opts, () => probe.close(() => resolve("ok")));
  });
}

/** Check if a TCP port is free across loopback and wildcard interfaces (needed on Windows). */
export async function isPortFree(port: number): Promise<boolean> {
  let bound = false;
  for (const host of ["127.0.0.1", "0.0.0.0", "::"]) {
    const status = await tryListen({ port, host, exclusive: true });
    if (status === "in_use") return false;
    if (status === "ok") bound = true;
  }
  return bound;
}

/** A MAFAR server answers /api/health with exactly { ok: true }; anything else is a foreign program. */
export const isMafar = async (port: number) => {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(400),
    });
    const body = (await res.json()) as { ok?: unknown };
    return body?.ok === true;
  } catch {
    return false;
  }
};

/**
 * Pick a free port starting at `preferred`. Enforces the FR-OPS-04 single-instance guard
 * when a MAFAR server already holds a port, while stepping over unrelated local programs.
 */
export async function pickFreePort(preferred: number, maxOffset = 20): Promise<number> {
  for (let port = preferred; port <= preferred + maxOffset; port++) {
    if (await isPortFree(port)) return port;
    if (await isMafar(port)) {
      throw new Error(
        `Port ${port} already serves a MAFAR server; not starting a second one (FR-OPS-04). Stop that server first.`,
      );
    }
  }
  throw new Error(
    `No free port from ${preferred} to ${preferred + maxOffset}. Set MAFAR_PORT to one that is free.`,
  );
}

/** Locate an active MAFAR server or the next port it would pick, for Vite's dev/preview proxy. */
export async function findMafarPort(preferred: number, maxOffset = 20): Promise<number> {
  for (let port = preferred; port <= preferred + maxOffset; port++) {
    if (await isMafar(port)) return port;
  }
  for (let port = preferred; port <= preferred + maxOffset; port++) {
    if (await isPortFree(port)) return port;
  }
  return preferred;
}
