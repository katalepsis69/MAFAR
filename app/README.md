# MAFAR Document Management System

Web document registry with QR codes for the Ministry of Agriculture, Fisheries, and Agrarian
Reform. Thesis project; the specification in `../docs` is what the panel grades, and this
directory is the implementation of it.

Stack: Bun, Hono, `bun:sqlite`, TypeScript, React, Vite, Tailwind CSS, shadcn components. One
process, one database file, no separate database service, no ORM, no auth library.

## Run it

Two processes in development. The Vite dev server proxies `/api` to the Bun server, so cookies
and `SameSite=Strict` behave the same way they will in production, where one process serves both.

```
bun install
bun run scripts/seed.ts                 # creates the six role accounts, no documents
MAFAR_PORT=4310 MAFAR_BACKUP_DIR="$PWD/data/backups" bun run src/server/index.ts
bun run dev                             # http://localhost:5173
```

Sign in as `ro` / `panel2026` (Record Officer). The other seeded accounts are `it`, `fin`, `mo`,
`prov`, `dir`, same password, one per role on the approved title form. Change
`MAFAR_SEED_PASSWORD` before any use beyond development.

## Gates

```
bun test          # every requirement listed in AGENTS.md
bun run lint
bun run build     # tsc -b then vite build; read the gzipped JS and CSS sizes
```

Acceptance criterion 14 caps the first-paint payload at 250 kB gzipped. `bun run build` prints
the two numbers that add up to it; if they grow, the criterion is failing and the build output
is the evidence.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `MAFAR_DB` | `./data/mafar.db` | SQLite file, created with migrations applied on first run |
| `MAFAR_FILES_DIR` | `./data/uploads` | attachments, outside the web root, served only through an authorising endpoint (FR-DOC-02) |
| `MAFAR_PORT` | `4310` | the port bind is also the single-instance guard (FR-OPS-04, FR-NOT-07) |
| `MAFAR_BACKUP_DIR` | unset | where `VACUUM INTO` snapshots are written. Unset, or pointed at the folder holding the database, and the snapshot endpoint refuses instead of writing a copy that dies with the disk (FR-OPS-02) |
| `MAFAR_TRUST_PROXY` | unset | set to `1` only when a real proxy fronts the app; otherwise `X-Forwarded-For` is ignored and the TCP peer address is recorded (FR-OPS-03, FR-AUD-03) |
| `MAFAR_COOKIE_SECURE` | unset | set to `1` only when something in front terminates TLS; the session cookie then also carries `Secure` (FR-OPS-03). Left unset the cookie survives plain http, which is what the dev server and a LAN defense need |
| `MAFAR_SEED_PASSWORD` | `panel2026` | password given to the seeded accounts |

## What exists

Every screen in `docs/01-screen-flow.md` is built and wired to a real endpoint: S-00 login,
S-02 dashboard with live aggregates, the four list views, S-03 and S-04 registration with
attachment upload and rollback, S-05 the document record with the workflow actions the role may
actually take, S-08 scan, S-09 reports with CSV export, S-10 users, S-11 maintenance, S-12 my
account, S-13 notifications, and the audit trail view.

Still open, all of it agency-side rather than code: the real document-type registry (Q-2), the
label stock that decides the print layout (Q-11), where this gets hosted and whether a proxy
terminates TLS (Q-12 to Q-14), and whether the Admin-Finance Officer reads COA documents across
offices (Q-15).

Back up with `VACUUM INTO` rather than a file copy, because a WAL database copied mid-write is a
torn snapshot (§6.3). Restore is: stop the process, replace the database file, copy the
attachments folder alongside it.
