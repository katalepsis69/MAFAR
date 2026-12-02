// Launches the built single-process MAFAR server + a Cloudflare Quick Tunnel, then
// copies the public https://*.trycloudflare.com link and opens a scannable QR page.
//
//   cd app && bun run tunnel
//
// Pattern adopted from BTA_OSG_DocumentTracking (PortalServerManager + start-tunnel.bat).
import { spawn, type ChildProcess } from "node:child_process";
import { lookup } from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import { isMafar, pickFreePort } from "../src/server/ports";

process.chdir(path.resolve(import.meta.dir, ".."));

const TUNNEL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

function resolveCloudflared(): string | null {
  const explicit = process.env.MAFAR_CLOUDFLARED;
  if (explicit && fs.existsSync(explicit)) return explicit;
  for (const name of ["cloudflared.exe", "cloudflared-windows-amd64.exe", "cloudflared"]) {
    const local = path.join(process.cwd(), "bin", name);
    if (fs.existsSync(local)) return local;
  }
  return Bun.which("cloudflared");
}

const cloudflaredBin = resolveCloudflared();
if (!cloudflaredBin) {
  console.error(
    "cloudflared was not found. Put cloudflared.exe in app/bin/ or install it on PATH (winget install Cloudflare.cloudflared).",
  );
  process.exit(1);
}

const preferred = Number(process.env.MAFAR_PORT ?? 4310);
let port: number;
let metricsPort: number;
try {
  port = await pickFreePort(preferred);
  metricsPort = await pickFreePort(20241);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
if (port !== preferred) {
  console.log(`Port ${preferred} is held by another program; MAFAR server will use port ${port}.`);
}

const env = {
  ...process.env,
  MAFAR_PORT: String(port),
  MAFAR_SERVE_DIST: "1",
  MAFAR_TRUST_PROXY: "1",
  MAFAR_COOKIE_SECURE: "1",
  MAFAR_BACKUP_DIR: process.env.MAFAR_BACKUP_DIR ?? "./data/backups",
};

let stopping = false;
let backend: ChildProcess | null = null;
let tunnel: ChildProcess | null = null;

const stopAll = () => {
  if (stopping) return;
  stopping = true;
  tunnel?.kill();
  backend?.kill();
};

const isQuietExit = (code: number | null) => code === 0 || code === 3221225786;

backend = spawn(process.execPath, ["src/server/index.ts", "--serve"], { stdio: "inherit", env });
backend.on("exit", (code) => {
  if (stopping) return;
  stopAll();
  if (!isQuietExit(code)) console.error(`Backend exited with code ${code}; tunnel stopped.`);
  process.exit(isQuietExit(code) ? 0 : (code ?? 1));
});

process.on("SIGINT", () => {
  stopAll();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stopAll();
  process.exit(0);
});

// Wait for the local server to answer /api/health before opening the public tunnel.
for (let i = 0; i < 30; i++) {
  if (stopping) process.exit(1);
  if (await isMafar(port)) break;
  await Bun.sleep(250);
}
if (!(await isMafar(port))) {
  console.error(`MAFAR server did not become ready on http://127.0.0.1:${port}.`);
  stopAll();
  process.exit(1);
}

console.log(`Starting Cloudflare Tunnel for http://127.0.0.1:${port}...`);
tunnel = spawn(
  cloudflaredBin,
  ["tunnel", "--metrics", `127.0.0.1:${metricsPort}`, "--url", `http://127.0.0.1:${port}`],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let announced = false;
async function onTunnelUrl(url: string) {
  if (announced || stopping) return;
  announced = true;

  // Quick Tunnels register DNS on the fly; querying too early poisons Windows' negative
  // DNS cache with NXDOMAIN. Wait briefly for propagation, then verify local resolution.
  await Bun.sleep(5000);
  const host = new URL(url).hostname;
  let resolved = false;
  for (let i = 0; i < 30 && !stopping; i++) {
    try {
      await lookup(host);
      resolved = true;
      break;
    } catch {
      await Bun.sleep(500);
    }
  }
  if (stopping) return;

  console.log(`\n[OK] Local:  http://localhost:${port}`);
  console.log(`[OK] Public: ${url}`);
  if (!resolved) {
    console.warn("[WARN] Tunnel DNS has not propagated to this resolver yet; wait ~15s before opening.");
  }
  console.log("Keep this window open while clients or your phone use the link. Ctrl+C stops both.");

  if (process.platform === "win32") {
    const clip = spawn("clip", [], { stdio: ["pipe", "ignore", "ignore"] });
    clip.stdin?.end(url);
  }

  try {
    const svg = await QRCode.toString(url, { type: "svg", width: 240, margin: 1 });
    const safeUrl = url.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const localUrl = `http://localhost:${port}`;
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MAFAR DMS - Public Tunnel QR</title>
<style>
  body { font-family: ui-sans-serif, system-ui, "Segoe UI", sans-serif; background: #fafafa; color: #18181b; margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; }
  main { background: #fff; border: 1px solid #e4e4e7; border-radius: 8px; max-width: 440px; width: 100%; padding: 24px; text-align: center; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 6px; }
  p { font-size: 14px; color: #71717a; margin: 0 0 16px; line-height: 1.5; }
  .qr { display: inline-block; padding: 12px; border: 1px solid #e4e4e7; border-radius: 6px; background: #fff; }
  .url { font-family: ui-monospace, Consolas, monospace; font-size: 13px; color: #1d4e73; background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 6px; padding: 10px 12px; margin-top: 16px; word-break: break-all; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 16px; }
  a, button { min-height: 44px; padding: 0 14px; border-radius: 6px; font: inherit; font-size: 14px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
  button { background: #1d4e73; color: #fff; border: 1px solid #1d4e73; }
  a { background: #fff; color: #18181b; border: 1px solid #e4e4e7; }
</style>
</head>
<body>
<main>
  <h1>MAFAR DMS is Live</h1>
  <p>Scan with your phone or share the public link. Keep the terminal window open.</p>
  <div class="qr" role="img" aria-label="QR code for ${safeUrl}">${svg}</div>
  <div class="url">${safeUrl}</div>
  <div class="actions">
    <button type="button" id="copy">Copy link</button>
    <a href="${safeUrl}" target="_blank" rel="noreferrer">Open public</a>
    <a href="${localUrl}" target="_blank" rel="noreferrer">Open local</a>
  </div>
</main>
<script>
  const btn = document.getElementById("copy");
  btn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(${JSON.stringify(url)});
    btn.textContent = "Copied";
    setTimeout(() => { btn.textContent = "Copy link"; }, 2000);
  });
</script>
</body>
</html>`;
    fs.mkdirSync("data", { recursive: true });
    const qrPath = path.resolve("data", "tunnel-qr.html");
    fs.writeFileSync(qrPath, html, "utf8");
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", qrPath], { detached: true, stdio: "ignore" }).unref();
    }
  } catch (err) {
    console.error("Could not open QR page:", err);
  }
}

const scanOutput = (chunk: Buffer) => {
  const text = chunk.toString("utf8");
  const match = text.match(TUNNEL_RE);
  if (match) void onTunnelUrl(match[0]);
  if (!announced && /\bERR\b/.test(text)) process.stderr.write(text);
};

tunnel.stdout?.on("data", scanOutput);
tunnel.stderr?.on("data", scanOutput);
tunnel.on("exit", (code) => {
  if (stopping) return;
  if (!announced) {
    console.warn(
      `\n[WARN] Cloudflare Tunnel could not start (offline or blocked, code ${code ?? "?"}).`,
    );
    console.warn(`Local server stays up at http://localhost:${port}`);
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", `http://localhost:${port}`], {
        detached: true,
        stdio: "ignore",
      }).unref();
    }
    return;
  }
  stopAll();
  process.exit(isQuietExit(code) ? 0 : (code ?? 1));
});

// Race the quicktunnel metrics endpoint alongside stderr parsing (BTA_OSG pattern).
for (let i = 0; i < 30 && !announced && !stopping; i++) {
  await Bun.sleep(400);
  try {
    const res = await fetch(`http://127.0.0.1:${metricsPort}/quicktunnel`, {
      signal: AbortSignal.timeout(500),
    });
    const body = (await res.json()) as { hostname?: string };
    if (body.hostname) {
      await onTunnelUrl(`https://${body.hostname}`);
      break;
    }
  } catch {
    // Metrics endpoint isn't ready yet; keep polling.
  }
}
