// One-window dev runner: starts the Bun server and the Vite dev server in this single
// console and stops both together, replacing the two-window run.
//
//   cd app && bun run dev:all
//
// Ctrl+C stops both, and either half dying tears the other down, so no half-stack is left
// behind holding the port. If the preferred port already serves a MAFAR server, this exits
// instead of starting a second one, because the port bind is the single-instance guard
// (FR-OPS-04, FR-NOT-07): two servers would double-fire the alert sweep. If a foreign
// program holds it (this machine's POS software does), the next free port is used and both
// halves agree on it, since the Vite proxy reads the same MAFAR_PORT (vite.config.ts).
import { spawn } from "node:child_process";
import path from "node:path";
import { pickFreePort } from "../src/server/ports";

process.chdir(path.resolve(import.meta.dir, ".."));

const preferred = Number(process.env.MAFAR_PORT ?? 4310);

let port: number;
try {
  port = await pickFreePort(preferred);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
if (port !== preferred) {
  console.log(`Port ${preferred} is held by another program; MAFAR dev server will use port ${port}.`);
}

const env = {
  ...process.env,
  MAFAR_PORT: String(port),
  // The same default the two-window run set by hand, so FR-OPS-02 snapshots work in dev.
  MAFAR_BACKUP_DIR: process.env.MAFAR_BACKUP_DIR ?? "./data/backups",
};

const backend = spawn(process.execPath, ["src/server/index.ts"], { stdio: "inherit", env });
const frontend = spawn(process.execPath, ["run", "dev:vite"], { stdio: "inherit", env });

let stopping = false;
const stopAll = () => {
  if (stopping) return;
  stopping = true;
  backend.kill();
  frontend.kill();
};
// 3221225786 is 0xC000013A, the exit code Windows console processes take on Ctrl+C.
const isQuietExit = (code: number | null) => code === 0 || code === 3221225786;

backend.on("exit", (code) => {
  if (stopping) return;
  stopAll();
  if (!isQuietExit(code)) console.error(`Backend exited with code ${code}; frontend stopped.`);
  process.exit(isQuietExit(code) ? 0 : (code ?? 1));
});
frontend.on("exit", (code) => {
  if (stopping) return;
  stopAll();
  if (!isQuietExit(code)) console.error(`Frontend exited with code ${code}; backend stopped.`);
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
