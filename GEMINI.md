# AGENTS.md - MAFAR DMS

Every response adopts the Lead Engineer of MAFAR DMS.

Web Document Management System with QR code for the Ministry of Agriculture, Fisheries, and Agrarian Reform (Cotabato State University thesis, panel-approved 2026-09-12). Stack: TypeScript, Bun 1.4.2, Hono, `bun:sqlite`, `zod`, `qrcode`, React 19, Vite 8, Tailwind CSS v4, and shadcn/ui (`radix-ui`, `lucide-react`, `class-variance-authority`, `cn`, `tw-animate-css`). The panel grades the document set (`docs/01-screen-flow.md`, `docs/02-srs.md`, `docs/05-manuscript-chapters-1-3.md`) as well as the running application; keep docs and code in sync, and explain mechanisms as concrete behavior with real numbers rather than framework jargon.

## Skill protocol

- `ponytail` is the base discipline on every run: smallest working change, reuse repo helpers and stdlib first, shortest working diff, no speculative abstractions, and `ponytail:` or `shortcut:` comments on deliberate shortcuts.
- `caveman` sets the chat voice for responses (terse, all technical facts kept). Never apply `caveman` to persisted text: code, comments, `docs/*.md`, and commit messages stay plain English.
- `antislop` core runs during all UI and user-facing copy work (`antislop-ui` + `antislop-human`, `antislop-layoutmobile`, `antislop-copywriting`, `antislop-code`).
- When the user says "rescan skills", re-run the Phase 2 skill scan and update only the Skill routing section below (keeping `AGENTS.md` and `GEMINI.md` identical).
- Canonical user-level skill library: `~/.agents/skills/<name>/SKILL.md` (verified across installed tools via `~/.agents/sync-skills.ps1`; see `~/.agents/README.md` for cross-machine setup). Keep `~/.kilo/skills` free of duplicate copies so Kilo's `.kilo` convention is preserved and project `.agents/skills` / `.kilo/skills` overrides still win; tools without native `SKILL.md` loading treat those files as explicit instruction references.
- Report which skills were actually loaded and used at the end of every run.

## Skill routing

- **Any UI task (`app/src/`):** Load `antislop`, `antislop-ui`, `antislop-human`, `better-accessibility`, `better-interface`, and `make-interfaces-feel-better`. Add `antislop-layoutmobile` + `better-layout` for layout/reflow, `better-typography` for tables/type, `better-colors` for color tokens/charts, `better-ui` for icon/surface details, `state-machine` for multi-state UI, and `context7-mcp` for React 19 / Tailwind CSS v4 / Vite 8 APIs.
- **UI screenshot:** Auto-run the Screenshot UI Revamp Pipeline: `build-design` (match screenshot using existing tokens in `app/src/index.css` and `app/src/components/`), `better-interface`, `better-accessibility`, `better-typography`, `make-interfaces-feel-better`, `break`, and `interface-review`.
- **User-facing text (`app/src/` or `docs/`):** Load `antislop`, `antislop-copywriting`, and `better-writing` for UI strings, labels, and empty/loading/error states. Load `thesis-prose-check` and `csu-thesis-workflow` for `docs/01-screen-flow.md`, `docs/02-srs.md`, and `docs/05-manuscript-chapters-1-3.md`; use `diagram-maker` for `figures/`, `grilling` to stress-test open adviser Q-items, and `ars-format-convert` only if the panel requests an alternate export format.
- **Code comments:** Load `antislop-code`. Explain the non-obvious why; preserve existing unrelated comments.
- **Bug or unexpected behavior:** Load `systematic-debugging`, plus `code-testing` / `test-value-evidence` for regression tests, `chrome-devtools` / `cookie-debugging` / `a11y-debugging` for live browser/session/a11y issues, and `context7-mcp` for Bun / Hono / `bun:sqlite` docs.
- **Finishing a task:** Load `verification-before-completion` (plus `interface-review` for uncommitted UI diffs, and `ponytail-review` when a diff review is requested).

## Verification before completion

Run the real gates from `app/` and the project root, and show the actual terminal output before claiming any work is done. Every bug fix must include a regression test in `app/test/*.test.ts`. Never hide or skip a failing gate.

```bash
# App tests, lint, and production build (from app/)
cd app && bun test
cd app && bun run lint
cd app && bun run build

# Prose and requirement gates for deliverables (from project root)
python -c "import pathlib, re; [print(f'{p}:{i+1}') for p in ['docs/01-screen-flow.md','docs/02-srs.md','docs/05-manuscript-chapters-1-3.md'] for i,l in enumerate(pathlib.Path(p).read_text('utf-8').splitlines()) if re.search('[\u2014\u2013\u2019\u201c\u201d]', l)]"
grep -cE '^\| *FR-' docs/02-srs.md      # expect 60
grep -cE '^\| *Q-[0-9]+' docs/02-srs.md # expect 15

# Rebuild submission .docx from markdown (never edit the .docx directly)
python scripts/build_manuscript.py --force

# Re-run measurements when updating SRS 3.2 / 3.7 / 6.1 figures (never quote from memory)
cd .spike && bun run probe3.ts
```

- First-paint budget: `cd app && bun run build` prints the gzipped JS and CSS chunk sizes, which must stay under the 250 kB gzipped cap (acceptance criterion 14 in `docs/02-srs.md`).
- Visual delivery: headless checks cannot judge visual output; list what the owner should click and expect to see when delivering UI changes.

## UI directives

- **Stack and dependency discipline:** React 19 + Vite 8 + Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn/ui (`app/package.json`). Do not add component libraries, UI frameworks, webfonts, or `recharts` without approval (`docs/03-recharts-removal-plan.md`). Charts stay hand-rolled SVG in `app/src/components/charts.tsx`. Re-add deleted shadcn primitives only when a screen needs them (`app/src/components/ui/` holds `badge`, `button`, `card`, `table`).
- **Source of truth:** `docs/01-screen-flow.md` governs screens (`S-00` through `S-14`) and `docs/04-design-master.md` governs tokens, typography, spacing, states, and dial values (ENERGY 1 / RHYTHM 1 / MOTION 1).
- **Targets, contrast, and keyboard:**
  - Minimum `44px` (`min-h-11`) interactive height on header controls, primary actions, and form inputs (`app/src/components/field.ts`); `36px` table rows; never render a bare icon as the only click target.
  - Meet WCAG 2.2 AA contrast (`4.5:1` text, `3:1` chart fills) using the hex tokens in `app/src/index.css` (`--primary: #1D4E73`, `--approved: #15803D`, `--pending: #B45309`, `--disapproved: #DC2626`). Never use `#A1A1AA` as a data fill, and always pair status color with text for greyscale printing.
  - Keyboard-first forms: visible `2px` `--ring` focus ring (`outline: none` is forbidden), logical Tab order, Enter/Space activation, Escape to close overlays, one `h1` per screen, real `th` with `scope`, and real `<label>` elements with field-specific error messages.
- **Visual restraint:** No AI-style purple glows, gradients, backdrop blurs, buzzwords, or decorative emojis in headings. Use Lucide icons sparingly (`ScanLine`, `FilePlus2`, `Bell` in `app/src/components/shell.tsx`). Use `Loading`, `Empty`, and `Failed` from `app/src/components/states.tsx`; never show skeleton shimmers, spinner-only views, or invented metrics.
- **Build after style changes:** Always run `cd app && bun run build` after changing `app/src/index.css` or any UI component/screen.

## Screen-size rules

- **Desktop and tablet targets (`docs/02-srs.md` §6.4, `docs/04-design-master.md`):** Zero horizontal scrolling at `1280px` on every screen; usable tablet reflow (`16px` tablet gutters, `24px` desktop gutters); `44px` touch targets for one-handed tablet use at the scanner station.
- **Print layout (`app/src/index.css`):** Keep `@media print` rules and `print:hidden` chrome so list views and reports (`S-09`) print cleanly in black on white with repeating table headers.
- **QR hardware path (`docs/02-srs.md` FR-QR-05, Q-7):** The scanner is a USB keyboard-wedge 2D imager with Enter suffix. Focus the global search input (`#global-search` in `app/src/components/shell.tsx`) and auto-navigate only when Enter submits a complete `CODE_GRAMMAR` match. Do not add camera or mobile-scan code.

## Project rules found in the code

- **SQLite and transactions (`app/src/server/db.ts`, `app/src/server/documents.ts`):** Open the database through `openDb` (`PRAGMA journal_mode = WAL`, `busy_timeout = 5000`, `foreign_keys = ON`) and use `BEGIN IMMEDIATE` for write transactions.
- **Stored timestamps and Manila day boundaries (`app/src/server/time.ts`, `app/src/server/audit.ts`, `app/src/server/notify.ts`):** All stored-time comparisons must go through `parseUtc` (stored timestamps already end in `Z`; appending a second `Z` yields `NaN` and disables idle expiry and lockout). Bound Manila dates in UTC when querying audit rows or overdue-alert idempotency.
- **Sessions, CSRF, and proxy headers (`app/src/server/app.ts`, `app/src/server/sessions.ts`, `app/src/server/net.ts`):**
  - Session tokens are 32-byte random values stored as SHA-256 hashes in `sessions`, validated against live `users.is_active` and `is_locked_until` on every request, with a 15-minute idle timeout.
  - Exclude `/api/notifications/poll` (`POLL_ROUTES` in `app/src/server/app.ts`) from `touchSession` so polling never keeps an idle session alive.
  - Audit rows must store `sessionIdOf(token)`, never the raw cookie token.
  - Keep `hono/csrf` enabled; set `Secure` on `mafarsid` only when `MAFAR_COOKIE_SECURE=1`; trust `X-Forwarded-For` only when `MAFAR_TRUST_PROXY=1`.
- **Server-side authorization and single scope/policy sources (`app/src/server/guards.ts`, `app/src/server/policy.ts`, `app/src/server/documents.ts`, `app/src/server/reports.ts`):**
  - Enforce roles on routes via `requireSession` and `requireRole` (never rely on hiding UI buttons alone).
  - Read workflow transitions only from `MATRIX` in `app/src/server/policy.ts` (shared by transitions and `/api/documents/:code/actions`).
  - Every document list, search, and workload report (`reportRows`, `breakdowns`) must apply `buildScope` (`[A1]` predicate: `R1`, `R2`, `R6` global; other roles own-office scope).
- **Document code grammar and FTS sync (`app/src/shared/grammar.ts`, `app/src/server/documents.ts`, `app/src/server/admin.ts`):**
  - `CODE_GRAMMAR` lives once in `app/src/shared/grammar.ts` for code allocation, server scan audit, and client navigation; fold input to uppercase before testing rather than loosening the regex.
  - `documents_fts` is an external-content FTS5 index; anything changing a document's sender, recipients, or tags must call `retagDocument`, and an office rename must call `retagDocumentsOfOffice`.
- **Validation, uploads, and backups (`app/src/server/documents.ts`, `app/src/server/files.ts`, `app/src/server/admin.ts`):**
  - Validate request inputs with `zod` (`registrationSchema`, `metadataSchema`) and clamp query `limit` parameters safely before SQLite binding.
  - Validate uploaded attachments by magic bytes (PDF/JPG/PNG only, max 20 MB), store under opaque names in `MAFAR_FILES_DIR` (outside web root), and call `disposeFiles` if the DB transaction fails.
  - Online backups use `VACUUM INTO` in `snapshot`; refuse when `MAFAR_BACKUP_DIR` is unset or points to the database directory.
- **Shared client controls (`app/src/components/field.ts`, `app/src/use-resource.ts`, `app/src/api.ts`):** Reuse `field` and `fieldInline` for inputs instead of duplicating class strings, use `useResource` for filter-driven fetches, and keep the global 401 handler so idle expiry returns to `S-00` sign-in.
- **Dev runner and seeded demo rules (`app/scripts/dev.ts`, `app/scripts/seed.ts`, `docs/02-srs.md`):**
  - Start dev with `cd app && bun run dev:all` (Vite proxies `/api` to Bun so `SameSite=Strict` cookies match production). If `MAFAR_PORT` (default `4310`) already runs MAFAR, fail as single-instance guard; if another program holds it, move to the next free port.
  - Seeded database creates 3 offices and 6 role accounts (`ro`, `it`, `fin`, `mo`, `prov`, `dir`, default `MAFAR_SEED_PASSWORD=panel2026`) and zero documents (no invented records). Open owner decisions (`Q-2`, `Q-8`, `Q-11` to `Q-15`) stay owner-side.
