# MAFAR Document Management System with QR Code
## Deliverable 1: Software Requirements Specification

Version 1.4.1 (final) · 2026-10-18 · Platform: Web / Online Application, as approved on Thesis Writing Form 1, 09/12/2026
Companion: `01-screen-flow.md` (screen IDs S-xx, layouts, lifecycle) · `04-design-master.md` (tokens, type, spacing, states, the look)
Legend: **[A#]** assumption · **Q-#** open decision · **measured** / **verified** = executed on this machine, reproducible with `bun run` against `.spike/probe.ts` (FTS5, json1, `RETURNING`, trigram), `probe2.ts` (`VACUUM INTO`, external-content triggers, code grammar), `probe3.ts` (cross-process allocation; `WORKERS=`, `IMMEDIATE=1`), `probe4.ts` (50k and 500k latency; `N=`), `probe5.ts` (index effect)

### Changelog v1.4 → v1.4.1 (the whole repository read against this document, before the defense)

Every source and test file was read against §4 and against `01-screen-flow.md`. Four claims this document makes were not yet true of the code. All four are closed, and none of them changed a screen.

1. **The per-office workload report was not scoped.** Its query counted `document_recipients` across every office and applied neither the [A1] predicate nor the period filter, while the incoming, outgoing and COA reports applied both. A Municipal Officer opening S-09 could read the record volume of the Ministry and of the Province off one table, which is the leak `breakdowns` exists to prevent (§7.1, FR-AUTH-04). The scope and the period now ride on the documents join and every aggregate is gated on it, so an office outside the caller's scope reports zero while the office rows themselves stay, because the directory is public and the counts are not. Acceptance criterion 3 is now true of a report as well as of a list, and `test/workflow.test.ts` proves the difference instead of asserting it in prose.
2. **The code grammar lived in two places, one of them looser.** The server's copy was case-sensitive, `src/components/shell.tsx` carried its own with an `i` flag, and §7.3 and `01` F-4 both promised one shared constant. It is now one pure module, `src/shared/grammar.ts`, read by the registration path, by the server's answer to a scan, and by the client's navigation decision, and each tsconfig project includes it. The input is folded to upper case before the test and the pattern is never loosened, so the client cannot navigate on a shape the server would refuse.
3. **`Secure` was never set on the session cookie.** The code said it was added once TLS termination was known, no branch added it, and FR-OPS-03 both requires it and is marked **V = T**. It is now emitted when `MAFAR_COOKIE_SECURE=1` declares that something in front terminates TLS, and a test checks the cookie with the switch off and on. Off by default is deliberate: set blindly it would drop every session on the plain-http dev server and on a LAN defense. The other half of FR-OPS-03, refusing plain HTTP outright, stays Q-14's to answer.
4. **The metadata edit route validated nothing.** `PATCH /api/documents/:code` copied any string it was handed straight into an UPDATE, so `priority=Whenever` reached the column CHECK and answered 500 with a SQLite message instead of naming the field. That is the same silent class of defect v1.4 closed for office ids. A `zod` schema now gates the route with the enums the registration form is held to, an unknown key is dropped rather than becoming a column name, and a subject of only spaces is refused.

Three requirements carrying **V = T** had no test behind them and now do: FR-DOC-06 (edited while Logged, both values in the audit row, the new subject findable afterwards, refused once routed and refused for an officer who did not register it), FR-ADM-01 (deactivation and restoration through the endpoint, with the target's sessions destroyed in the same statement), and the read half of FR-ADM-03 (filtered by action and by document, and refused for a role with no business there). Tests go from **50 pass / 242 expect calls** to **56 pass / 289**, still 4 files, 5.7 to 9.2 s on this machine. Lint is unchanged at 10 warnings and 0 errors, and the first-paint payload is unchanged at **109.6 kB gz**, one chunk, because the shared grammar file costs nothing the old duplicated regular expression was not already paying. `01-screen-flow.md` is re-labelled v1.3 in the same pass, to carry the audit view as S-14 and to record that the Archived bucket sits inside the Approved rollup. Two §3 citations were corrected with it: `bun build --compile` is recorded as performed with the artifact not retained, instead of pointing at a `.spike/spike.exe` that is not in the folder, and §3.3 now names `cn` as the class merge the copied components import rather than `clsx` and `tailwind-merge`, which are not dependencies of this repository. Three counts that did not survive being checked were corrected with them. **FR-SRCH-03 said "four list views" while `src/nav.ts` exports five, because four names the committed dashboard tab row and the wireframes number a fifth view, S-07 Outgoing; the requirement now says which is which. Criteria 9 and 14 each claimed "all eleven screens" against a numbering that runs S-00 to S-14 with S-08 being a field rather than a page, so both now point at the range instead of a number, and `04-design-master.md` carried the same error in a sentence that said "eleven" and then listed twelve items. The manuscript gained §3.1E, the eight-characteristic ISO/IEC 25010 table, because §1.4.2 promised an evaluation against a published quality model and Chapter 3 contained none.**

### Changelog v1.3.2 → v1.4 (every screen shipped, then two more defects found by running it)
The application is complete against §4 and `01-screen-flow.md`: S-00 sign-in, S-02 dashboard, the four list views, S-03 and S-04 registration, S-05 the document record with its action dialog, S-08 scan, S-09 reports with CSV export, S-10 users, S-11 maintenance, S-12 account, S-13 notifications, and the audit view. First paint grew from 94.6 kB to **109.6 kB gz** for all of it (§3.7), still one chunk. The §4.4.1 transition matrix is now a module (`src/server/policy.ts`) that both the server and `/api/documents/:code/actions` read, so a button the matrix would refuse is never rendered (FR-WF-03). FR-ADM-02 gained its missing write path: offices can be created, renamed, recoded, re-levelled, closed and reopened, and a rename repairs the search text of every document that mentions the office (§7.5). FR-RPT-02's period filter and FR-RPT-05's printable page were closed in the same pass, because both were committed and neither had a control: the period now reaches the table, the CSV link and all three breakdown panels through one endpoint, so a printed report cannot carry two answers to one question, and `Print this page` on S-09 and on every list view prints the table with the navigation, filters and buttons removed (`print:hidden` plus one `@media print` block in `src/index.css`).

Two defects were found by probing the running server over HTTP rather than by reading it, and both are silent:

1. **Routing accepted any office number.** The route and endorse actions took the recipient id straight to an insert, so an id with no office behind it reached the foreign key inside the transaction and the client got a **500** with a SQLite message instead of something it could show (FR-WF-07). A **closed** office could also be routed to, and could even originate a new document, while the office directory said it was shut. Both paths now resolve the ids against open offices before the transaction opens, return 422 naming the field, and the pickers list open offices only. Covered by `test/audit.test.ts`, which asserts the refusal writes no recipient row.
2. **A routed recipient was invisible to search.** `tags_text` holds the sender and recipient names so a keyword search finds an office without a join (§7.5), and registration composed it in TypeScript. Routing *after* registration inserted the recipient row and never recomputed the column, so the record showed the office and `q=<office name>` returned nothing. The v1.3.2 fix for the same class of problem had used `INSERT INTO documents_fts(documents_fts) VALUES('rebuild')`, and a rebuild cannot repair this at all: it re-reads `tags_text` and republishes the stale value. There is now one SQL expression for the column, `retagDocument` and `retagDocumentsOfOffice`, called by registration, route, endorse and rename, with a test that searches for an office added by a route after the document was registered.

The 90-day notification prune, the label print affordance, and the withdrawn-record view also closed during this pass. Tests went from **26 pass / 84 expect calls** to **50 pass / 242** across 4 files, and lint warnings from 4 to 10, all of them `set-state-in-effect` on fetch-on-mount screens or the two pre-existing re-export notes, none an error.

### Changelog v1.3.2 (real screens, then an audit of the running code)
Two parts. First the build: the §3.7 measurement fixture was deleted and replaced by the screens the project intends to ship, S-00 login and an S-02 dashboard that reads `/api/dashboard` and `/api/documents` and renders honest empty, loading and error states. `04-design-master.md` was written as the source of truth for the look, and two of its decisions came from arithmetic rather than taste: a navy accent at 8.79:1 so status colour keeps its meaning, and the cetc "neutral" chart grey banned as a data fill at 2.56:1. The webfont dependency is gone in favour of a system stack (74.6 kB of Cyrillic, Vietnamese and Latin-ext files nobody in the agency types), `shadcn` moved to `devDependencies` because the build imports its stylesheet while no bundle ever contained it, runtime dependencies are **seven**, and first paint is **94.6 kB gz** against criterion 14's 250 kB cap. **Q-15** is added: [A1] never said whether R3 sees COA documents across offices, so the scoped branch is implemented meanwhile because it is the one that cannot leak records.

Second, an audit of the code against the spec, which found four defects worth more than the screen work, three of them silent:

1. **A session could never survive sign-in.** The middleware rewrote `set-cookie` on every response from the *incoming* token, blanking the cookie login had just issued. Idle expiry now rests on `sessions.last_activity_at_utc` alone and no route rewrites the cookie. Found by signing in against a running server; a suite that only asserts 401 paths passes regardless.
2. **FR-AUTH-05 and FR-AUTH-07 were both no-ops.** Every stored timestamp is already `Z`-terminated, and three comparisons appended a second `Z`, so `Date.parse` returned `NaN` and `NaN > 15 minutes` is false. **No session ever expired and no account ever locked.** All time reads now go through `src/server/time.ts` so the class of bug cannot recur, and `test/audit.test.ts` proves both behaviours.
3. **The audit trail held a credential.** `audit_trail.session_id` stored the raw cookie token, which §6.2 forbids and which would not even join to `sessions.id`. It now stores the same SHA-256 the sessions table uses, and a test asserts a raw token never appears there.
4. **`X-Forwarded-For` was trusted unconditionally** for the audit IP, so any client could write any address into the record that establishes who approved what. It is read only when `MAFAR_TRUST_PROXY=1` declares a proxy in front (FR-OPS-03, Q-14).

Two single-source violations and dead code were cleared with them: `codes.ts` was unimported while `documents.ts` carried a weaker `/^MAFAR-/` copy of the grammar, so the grammar, the sequence statement and the code format are now one module used by the registration path and asserted by a test; `components/ui/tooltip.tsx` had no importer and was deleted; `tsconfig.server.json` included a `src/shared` that does not exist. Tests went from 6 pass / 23 expect calls to **26 pass / 84**, lint warnings from 2 to 4 (two `set-state-in-effect` on fetch-on-mount, documented in `AGENTS.md`), and the prose gate from 2 to **0**.

### Changelog v1.3 → v1.3.1 (implementation reconciliation)
The first schema built from §7 had drifted from the requirements in four places. All four are closed against what the code does, not against the prose. **FTS was inert:** `001_init.sql` created a contentless table and a view with no sync path, so FR-SRCH-01 would have returned nothing forever; the migration now implements §7.5 exactly (external-content table, all three triggers, `documents.tags_text` for the sender/recipient denormalisation) and a test proves both insert and update reach the index. **§7.1's index row described a schema that does not exist:** it named `idx_office_queue(holder_office_id, status_bucket, due_date)`, columns no table has; the shipped form is `document_recipients(office_id, action_state)` for the queue filter plus `idx_doc_due(documents.due_date)` for the sweep, with the worklist's residual sort bounded by one office's queue, and the row now says so. **`Archived` contradicted itself:** §4.4.1 says the rollup stays Approved, `01-screen-flow.md` §4 said Disapproved, and the seed had followed the wrong one; §4.4.1 wins and both documents, the diagram and the seed now agree. **`sessions` was an uncounted fourteenth table** while §7 said 13 and §3.4 said "signed cookie"; §7 now counts it, §7.1 documents it, and §3.4 describes the cookie that was actually built.

Recharts is removed from §3.3 and moves to §3.4: it was cut before the real S-02 existed, while the only importer was the §3.7 measurement fixture, and MR-3's shapes (three bars, one 12-month line) are now two hand-rolled SVG components under 3 kB. First-paint measured **95.0 kB gzipped**, down from 199.5 kB, against criterion 14's 250 kB cap.

### Changelog v1.2 → v1.3 (real-world measurement pass)
Every claim in §3.2 was re-run on 2026-10-10. `probe.ts` and `probe2.ts` reproduced exactly, statement for statement. `bench.ts` did not: its figures came out roughly 2x slower, so §3.2 and §6.1 now carry ranges rather than single numbers, and the legend no longer promises one machine one afternoon.

Four new measurements, all of which change a requirement or retire one. **§11 item 2, previously a required test and never run, passes:** 4, 12 and 30 separate processes allocating codes against one WAL database produced zero duplicate codes, zero missing sequences, and audit and FTS row counts equal to document counts. FR-QR-02 now names `BEGIN IMMEDIATE`, measured 1.6x faster than a deferred transaction under the same contention. **MR-6 was measured at 50,000 and at 500,000 documents:** every keyword, tag, date-range and substring path came in at p95 0.1 ms against a 2,000 ms budget, so §3.4's "volume passes roughly 500k docs" trigger for an external search engine is withdrawn as unsupported by evidence. **Two queries do scale linearly and both are fixed:** the office worklist at 73 ms for 500k rows drops to 0.1 ms with `idx_office_queue` (§7.1), and the overdue sweep returning all 125,001 pending candidates in 460 ms is now bounded by FR-NOT-02. **The dashboard bucket count is left as a live query** at 22 ms, because a maintained counter table would contradict FR-RPT-06's requirement that figures be reproducible from evidence; the trigger for revisiting it is stated in §6.1 rather than pre-built.

One documentation error corrected: §3.3 claimed shadcn adds no runtime dependency. The copied component source imports `radix-ui`, `lucide-react`, `class-variance-authority`, `clsx` and `tailwind-merge`, measured at +53 MB of `node_modules`. Added **§4.10 OPS**, five operational requirements the pass exposed. None of them is capacity, which is the finding: at 3,858 registrations per second under 30 concurrent writers, the stack will not be what fails.

### Changelog v1.1 → v1.2 (ponytail pass)
Three additions from the v1.1 review batch were themselves over-engineering and are removed. **Staging folder and orphan sweep deleted:** upload the files on Save inside the insert transaction instead, and an abandoned form leaves nothing, so the problem never exists; one folder and one background job gone (FR-DOC-05, §2.1, §6.3). **`scoped_documents` view deleted:** a view cannot bind the session's office id, so the guarantee was always "one function builds every document query", not "a SQL object exists" (§7.6, FR-AUTH-04). **Trigram index deferred:** MR-6 asks for tags, keywords, dates and custom, not typo recovery (§7.5, FR-SRCH-06). The v1.1 correction that trigram is not stemming stays, measured.

### Changelog v1.0 → v1.1
Nine accepted review findings and six self-caught additions: holder defined (§1.3, §4.5), role escalation cut rather than supported by a new column (§4.5, §10), status ownership rule written (§7.4), session revocation and the poller/idle-timeout conflict (§4.1), `VACUUM INTO` backup (§6.3), scan detection by code grammar instead of keystroke cadence (§4.3, §7.3), transition matrix added (§4.4.1), Asia/Manila due-date math (§6.3), FTS mechanics documented (§7.5). Also: the `For Action` state was deleted, which answers the undefined transition the matrix exposed; code never reused (§4.2); date ordering validation (§4.2); audit retention (§4.9); COA tab semantics (Q-10). **FR-SRCH-06 was wrong in v1.0 and is corrected**: trigram is substring matching, not Filipino morphological stemming, verified.

---

## 1. Introduction

### 1.1 Purpose
Defines the behaviour, data and acceptance criteria for a web-based document management system for the Ministry of Agriculture, Fisheries, and Agrarian Reform (MAFAR), so the panel can verify each committed minimum requirement and the team can build without further requirements discovery.

### 1.2 Scope
Replaces physical logbook-and-folder routing between MAFAR's municipal, provincial and ministry levels. Covers: registration with scanned images, automatic document numbering, QR labelling and scanning, role-based routing and approval, pending-approval and deadline alerts, tag/keyword/date search, and a graphical dashboard of approved, disapproved and pending documents.

Excluded: payroll, inventory, project accounting, case management, anything outside document control (§10).

### 1.3 Definitions
| Term | Meaning |
|---|---|
| Document | One item of official correspondence: one code, one subject, one lifecycle |
| Doc. Code | Unique system-generated identifier matching the grammar in §7.3 |
| Endorsement | Forwarding a document to a higher office for decision |
| COA document | Budget, travel, financial report or contract retained for Commission on Audit review |
| Routing | A status and/or custody change recorded against a document |
| **Holder** | The **office** currently obligated to act, expressed as a `document_recipients` row whose `action_state` is not terminal. Never a person; see §7.4 |
| Rollup bucket | Approved, Disapproved or Pending. The three states the dashboard chart plots |
| Keyboard wedge | Scanner that types what it reads into the focused field, like a keyboard |

### 1.4 References
Thesis Writing Title Proposal Form (approved 09/12/2026). Three hand-drawn wireframe sheets. The group's existing BTA OSG Document Tracking system, data-model and audit-trail reference only (§3.6).

---

## 2. Overall description

### 2.1 Product perspective
Three-tier web application. No thick client, no per-machine install for users. The only local hardware is a QR scanner and an optional label printer.

```
Browser (desktop + tablet) --HTTPS--> Bun process --SQL--> SQLite file
        |                                  |
        +-- files at Save --> storage/attachments/ (outside web root)
                                           |
                              in-process interval job (alerts)
```

One deployable process. SQLite is a file, so there is no database server to install, start, or fail during the defense. The QR scanner is a keyboard-wedge input device: the app never talks to hardware, it receives typed characters into a search field. That is what makes the title's "Device: QR Code Scanner" requirement satisfiable from a browser.

### 2.2 Product functions
1. Authenticate users and enforce per-role visibility.
2. Register documents: scan first, then metadata; code auto-generated.
3. Route, endorse, approve, disapprove, return, release, archive.
4. Print and scan QR labels to reach any record in one step.
5. Notify the holder office of pending action and approaching deadlines.
6. Search by tag, keyword, date range and custom field combinations.
7. Plot Approved / Disapproved / Pending on a dashboard.
8. Produce tabular reports (incoming, outgoing, COA, workload) for export.
9. Administer users, offices, document types and sequences.
10. Keep an append-only audit trail of every state change and login.

### 2.3 User characteristics
Six roles, all government staff, mixed computer literacy. Record Officers are power users on a high-volume path, so registration must be keyboard-only. Directors are read-mostly and arrive from a notification link. Assume shared workstations per office, which is why session timeout and office scoping are hard requirements (§4.1).

### 2.4 General constraints
- Web/online only, as committed on the approved form. No desktop variant.
- Runs on agency network or government hosting. No public endpoint in v1 (§10). **Which host, who terminates TLS, where the snapshot goes and what supplies the clock are agency-supplied and open: Q-12, Q-13, Q-14, FR-OPS-02/03/05.**
- Government retention rules apply: no hard delete of documents (FR-DOC-07).
- The panel minimum requirements in §8 are non-negotiable for the final defense.

### 2.5 Assumptions and dependencies
- **[A5]** Municipal offices have at least a 1.6 Mbps shared link, which is what makes the single-bundle client payload in §3.7 arrive inside a second. Not verified on site; it belongs to Q-6. Below that the first response is to split the bundle, not to redesign the interface.
- **[A6]** Offices have connectivity adequate for a hosted web app. If false, offline capture promotion is decided by Q-6.
- **[A7]** One document may have multiple recipients; one is the common case.
- **[A8]** Scans come from an office keyboard-wedge 2D imager, an in-app camera/photo scan dialog, or a phone camera opening the encoded record URL (`<origin>/#/documents/<code>`). Records and attachments stay behind authentication and office scope in all three paths.
- **[A9]** A holder office is normally acted on by one person at a time, so notifying every active user of that office is acceptable rather than noisy. **This is an assumption about the agency, not a fact.** If a municipal office has several staff and they complain about duplicate alerts, add a designated focal-person column then.
- Dependency: the agency supplies the authoritative office list, signatory list and real document-type inventory (§9).

---

## 3. Stack (final, Q-1 closed)

### 3.1 Decision
**Bun + Hono + SQLite (`bun:sqlite`) + TypeScript, with a React + Vite + Tailwind + shadcn/ui single-page frontend.**

### 3.2 Measured evidence
Recorded on this machine. Two columns of the same figure means the probe was run twice on different days: the SQL results are byte-identical, the timing results move about 2x with machine load, so ranges are stated rather than the optimistic single number. Reproduce with `bun run .spike/probe.ts` (and `probe2.ts`, `probe3.ts`, `probe4.ts`, `probe5.ts`).

| Probe | 2026-09-30 | 2026-10-10 | Consequence |
|---|---|---|---|
| SQLite version in Bun | 3.53.2 | 3.53.2 | No database server to install |
| FTS5 virtual table | works | works | FR-SRCH-01 needs no search service |
| External-content FTS5 + `AFTER INSERT` trigger | works | works | Index stays in sync from the schema, §7.5 |
| FTS5 trigger rebuild on `UPDATE` | works, three statements | works | Documented cost, §7.5 |
| `trigram` tokenizer, 3-char query | matched | matched | Substring recovery available |
| `trigram` tokenizer, 2-char query | **no match** | **no match** | Sub-3-char input must fall back, §7.5 |
| `trigram`, `pambili` vs `pambibili` | **no match** | **no match** | Trigram is not stemming. FR-SRCH-06 corrected |
| `VACUUM INTO ?` with a bound path | works | works | Safe online backup, §6.3 |
| `json1` | available | available | Audit snapshots stay in SQLite |
| `UPDATE ... RETURNING` | correct | correct | Code allocation is one statement, FR-QR-02 |
| Code grammar regex on partials | rejects `MAFAR`, `MAFAR-END-2026-`, 5-letter prefix | same | Safe navigation trigger, §7.3 |
| 500 concurrent allocations, one thread | 500 unique, max 500 | 500 unique | Correctness of the statement only. See the cross-process row below |
| `Bun.serve` cold start | 2 ms | 11 ms | Development restart loop, not a user-facing figure |
| First request round trip | 17 ms | 47 ms | No warm-up penalty at the demo, either value |
| 50,000-row JSON serialisation | 46 ms | 100 ms | Serialisation is not the bottleneck; the index is (§6.1) |
| `hono` + `zod` install | 10 MB, 5.7 s, zero config | 13 MB with `qrcode`, 31 packages, 5.9 s | Backend tier dependency cost is negligible |
| `bun build --compile` | one 86 MB file | performed, artifact not retained in the repo | Hand-over path §6.5, re-run it before the hand-over |

Four probes added by the v1.3 pass. These are the ones that changed requirements.

| Probe (`.spike/`) | Result | Consequence |
|---|---|---|
| `probe3.ts`: 4 / 12 / 30 **separate processes**, 250 registrations each, one WAL database, `busy_timeout=5000`, each transaction doing sequence bump + document insert + FTS trigger + audit row | 3,000 rows, **0 duplicate codes, 0 missing sequences**, `audit` and `documents_fts` row counts equal `documents` every run. 3,603 / 4,749 / 3,858 registrations per second | **§11 item 2 passes.** SQLite WAL plus a busy timeout is not the risk this project assumed it was |
| `probe3.ts`: `BEGIN IMMEDIATE` vs deferred, 12 processes | 7,518 vs 4,749 registrations per second, both correct | FR-QR-02 names `BEGIN IMMEDIATE`. A deferred transaction upgrades to a write mid-transaction and is the slower path under contention |
| `probe4.ts`: 50,000 documents seeded through the FTS trigger (936 ms), 4 indexes + `ANALYZE` (15 ms), p95 of 60 runs per query | keyword 0.1 ms · Filipino substring 0.1 ms · date range 0.1 ms · tag 0.1 ms · QR direct 0.0 ms · dashboard 1.3 ms · scoped worklist 7.0 ms · overdue sweep 43 ms. Database file 11.1 MB | Every MR-6 path clears the 2,000 ms budget by four orders of magnitude. §6.1 |
| `probe4.ts`: same, 500,000 documents (**10x the fixture in §3.4**) | keyword / substring / date / tag / direct all still **0.1 ms** · dashboard 22.0 ms · worklist 70.2 ms · **overdue sweep 460 ms returning 125,001 rows**. File 149 MB | FTS5 is not the constraint at 500k, so §3.4's doc-count trigger is withdrawn. Two non-search queries are the ones that scale, and the sweep shape is a defect, not an index problem |
| `probe5.ts`: index effect on the worklist, and a maintained counter table for the dashboard, both at 500k | worklist 73.4 ms → **0.1 ms** with `idx_office_queue(holder_office_id, status_bucket, due_date)`, built in 739 ms · dashboard 22.0 ms → 0.0 ms from a counter table, verified equal at 500,000 | §7.1 adopts the index (it changes nothing else). The counter table is **not** adopted: FR-RPT-06 requires figures reproducible from evidence. Its trigger is recorded in §6.1 |


### 3.3 Dependency policy
Stdlib before packages, in this order of preference: `bun:sqlite`, `Bun.password` (argon2 and bcrypt, built in), `Bun.serve`, `fetch`, `setInterval`, Web Crypto. Then, and only these:

| Package | Why it earns its place |
|---|---|
| `hono` | Routing and middleware, 10 MB measured |
| `zod` | Validation at every trust boundary (FR-AUTH, FR-DOC) |
| `qrcode` | QR image generation for labels |
| `react`, `vite`, `tailwindcss`, `shadcn/ui` | The UI layer. **Correction from the 2026-10-10 pass:** v1.2 stated that shadcn copies source into the repo "rather than adding a runtime dependency". The copied source imports `radix-ui`, `lucide-react`, `class-variance-authority` and `cn` at runtime. **v1.4.1 correction:** the class merge this repo depends on is `cn`, so `clsx` and `tailwind-merge` are in no `package.json` here and no copied component imports them; the v1.3 sentence described the bare scaffold it measured, not the shipped source. Measured: backend tier 13 MB, plus React/Vite/Tailwind 108 MB (that tier included `recharts`, removed in v1.3.1), plus the shadcn tier **161 MB** across 101 top-level packages; the fully scaffolded project measured **270 MB across 304 package directories** at v1.3 (§3.7). That is development weight only; what ships is one compiled file plus one database file (§3.2, §6.5) |

Adding any other package requires a one-line justification in this section. Pin exact versions in `package.json` at scaffold time and paste that file into AI-assistant context so it writes for the installed major, not a remembered one. **`zod` is pinned to 4.x by decision on 2026-10-14**: it is the installed and locked major, and the standing rule is that a build failure is never fixed by downgrading the stack to satisfy a generated snippet. Most older examples assume 3.x, so code the assistant writes against them is adapted, not the dependency.

After the v1.3.2 pass the runtime list is exactly **seven**: `hono`, `zod`, `qrcode`, `react`, `react-dom`, `cn` (shadcn's class merge), `tw-animate-css`. `shadcn` itself is a `devDependency` because `src/index.css` imports its stylesheet, and the webfont dependency is gone in favour of the system stack in `04-design-master.md`.

### 3.4 Deliberately excluded, with the trigger that would add each back
| Excluded | Reason | Add it when |
|---|---|---|
| ORM or query builder | 14 tables and `bun:sqlite` prepared statements; an ORM is a codegen step and a version-drift surface for no gain at this size | Migrations or row mapping cost more than raw SQL |
| Next.js / SSR framework | Needs a Node server and a separate DB; breaks the single-file hand-over | Never, for this project |
| Auth library | Session is an opaque random token in an `HttpOnly` cookie, resolved against the `sessions` table and re-checked against live account state on every request (§7.1), plus `Bun.password`; a library hides the exact code the panel asks about | OAuth against an agency identity provider |
| TanStack Query / SWR | Notification polling and list refetch are a 5-line `setInterval` + `fetch` | Optimistic updates across more than two screens |
| Cron package or OS scheduler | The alert sweep is idempotent and in-process | More than one app instance runs, which double-fires sweeps |
| State manager | Server state stays on the server; local `useState` covers the SPA | One piece of state is read by more than three unrelated components |
| External search engine | FTS5 measured working at 500,000 documents, every MR-6 path at p95 0.1 ms | **Only** when a §6.1 latency target is missed. The v1.2 trigger "volume passes roughly 500k docs" was withdrawn on 2026-10-10: 500k was measured and FTS5 did not move |
| `recharts` | Cut on 2026-10-12 before the real S-02 existed: the only importer was the §3.7 measurement fixture, and MR-3's shapes are three bars and one 12-month line, now two hand-rolled SVG components under 3 kB. Cost while present: 9 MB direct, dragging `@reduxjs/toolkit`, `react-redux`, `redux`, `immer`, `reselect`, `es-toolkit` (13 MB), `victory-vendor` and 11 d3 packages (03-recharts-removal-plan.md) | Per screen, behind a dynamic `import()`, when a screen needs interactive drilldown, brush or zoom, not for static shape charts |
| Camera QR decoding | Keyboard wedge covers the requirement with no code (Q-7 closed on the gun) | The agency does not procure a wedge scanner per office, leaving phones as the only reader, which forces a URL payload onto the label |
| E-mail delivery | Needs an agency SMTP server that does not yet exist; in-app satisfies MR-4 | Q-4 answers with a usable mail host |
| Morphological stemming for Filipino | Needs a hand-built stem or synonym table; trigram does not supply it | The agency reports real search failures attributable to root form |

**Caveat on the single-threaded row, now retired:** the 500-allocation probe ran on one thread, so in v1.2 it proved only that the statement is correct, not that separate processes cannot collide. That gap was closed on 2026-10-10 by `probe3.ts`, which ran 4, 12 and 30 **separate processes** against one WAL database doing 250 full registrations each (sequence bump, document insert, FTS trigger, audit row, one transaction): 3,000 rows with zero duplicate codes, zero missing sequences, and `audit` and `documents_fts` counts equal to `documents` in every run. §11 item 2 is therefore a passed test, not a planned one. The same probe found the transaction mode matters: `BEGIN IMMEDIATE` ran 1.6x faster than a deferred transaction under identical contention, which is why FR-QR-02 names it.

**What the pass did not find** is a capacity limit at any plausible MAFAR volume. 3,858 registrations per second is roughly five orders of magnitude above a records office. The things that will actually break this system in service are operational and are in §4.10: attachments filling a disk, a snapshot kept beside the database it protects, nobody owning TLS termination, and nobody restarting the process when it dies at 2 a.m.

### 3.5 Form entries
Write these on the proposal form. The **PL** and **Database** fields are currently blank, and the panel will not sign off a proposal with them empty.

```
PL:       TypeScript on Bun (Hono web framework; React + Vite + Tailwind CSS frontend)
Database: SQLite 3.53, embedded, with FTS5 full-text search
```

### 3.6 Reuse from the existing BTA OSG and cetc-portal work
| Existing asset | Decision |
|---|---|
| `tbl_DocumentSequences` (prefix + year + counter) | Reuse the shape, it is exactly FR-QR-02 |
| `tbl_AuditTrail` (append-only, UTC, JSON snapshots) | Reuse verbatim. Strongest existing asset |
| `tbl_RoutingLogs`, `tbl_ActionDirectives` | Reuse; directives become typed workflow actions |
| `tbl_Documents`, `tbl_DocumentTypes`, `tbl_DocumentStatuses` | Reuse shape; add classification, priority, due date, tags |
| `For Action` status from the BTA lifecycle | **Deleted.** Inherited, not requested by the MAFAR wireframes, and it created an undefined transition. See §4.4.1 |
| `tbl_Roles` / `Permissions` / `RolePermissions` / `UserRoles` | **Drop.** Replaced by one `role` column plus the policy table in §4.4.1 |
| cetc-portal centralised role gate (`adminClient()` checks the role before returning a client) | **Adopt the pattern**: one function that authorises then hands out the DB handle, so a forgotten check is not possible |
| cetc-portal scoped views for row-level policy | **Adopt the invariant, not the mechanism**: one repository function owns every document query (§7.6) |
| cetc-portal `design-system/*/MASTER.md` | Adopt the format for MAFAR's design direction. Not its maroon and gold, which are CSU's |
| RFID cards, failed-tap lockout, storage locations, WinForms UI, offline outbox | Out of scope |
| Numbered SQL migration scripts | Keep the convention: `db/migrations/001_....sql` |

### 3.7 Client payload, measured (the answer to "is it light")
v1.2 could only state server-side weight. The frontend was never built, so nobody had measured what actually crosses the wire to a municipal office. On 2026-10-10 the real stack was scaffolded (`app/`, Vite 8.3.4 + React 19.3 + Tailwind 4.3 + shadcn nova preset + recharts 3.8) and a screen exercising the chart, table, card, badge and tooltip components was built against it. Production build: 2,575 modules, 327 ms, `tsc -b` clean. Sizes are the build tool's own gzip output, so anyone can reproduce them with `bun run build`.

**What this screen is not:** the designed S-02 dashboard. Every number on it is invented, it says so on screen, and it fails a design review as a product screen (stat row plus charts plus table is the default dashboard shell, and §1 of `01-screen-flow.md` still stands: the look needs a design direction first). Its job was to put the components in the real import graph so the payload below is measured rather than estimated.

| Artifact | Raw | gzipped |
|---|---|---|
| One JavaScript chunk | 624.0 kB | 190.9 kB |
| One CSS chunk | 43.3 kB | 8.6 kB |
| Geist variable font, 5 unicode ranges | 74.6 kB | shipped as is |
| First-paint payload (JS + CSS) | 667.3 kB | **199.5 kB** |

1.63 Mbit of JS+CSS over a plausible link, which is the number that decides whether a municipal office stares at a blank page: **1.02 s at 1.6 Mbps, 0.33 s at 5 Mbps, 0.08 s at 20 Mbps.** One chunk, no route splitting, and it still lands in about a second on the worst link assumed here. The server side is unchanged from §3.2: 13 MB of backend dependencies, one process, no database service.

**2026-10-12 (v1.3.1, recharts removed).** Same screen, same command. The v1.3 mechanism did what the removal plan predicted and the drop is larger than the plan's own estimate: two hand-rolled SVG components (`app/src/components/charts.tsx`) replace the whole `recharts` tier, which was the only reason `@reduxjs/toolkit`, `redux`, `immer`, `reselect`, `victory-vendor` and the d3 packages were in the graph at all.

| Artifact | v1.3 raw → gzipped | v1.3.1 raw → gzipped |
|---|---|---|
| One JavaScript chunk | 624.0 kB → 190.9 kB | **269.5 kB → 87.0 kB** |
| One CSS chunk | 43.3 kB → 8.6 kB | **40.6 kB → 8.1 kB** |
| First-paint payload (JS + CSS) | 667.3 kB → 199.5 kB | **310.1 kB → 95.0 kB** |

Build: 2,018 modules, 416 ms, `tsc -b` clean. Gzipped first-paint is a **52% cut**, and 0.76 Mbit now sits on the worst assumed link: **0.47 s at 1.6 Mbps, 0.15 s at 5 Mbps, 0.04 s at 20 Mbps.** Criterion 14's cap is 250 kB and the number is now 95.0 kB, so the cap has roughly 2.6× headroom for the real S-02 to grow into; the Geist font is left as the full 5-range ship because latin-only subsetting is no longer needed to clear it.

Dev-loop weight, measured on this machine, because this is what makes the project easy or painful to work in: `bun install` on the real scaffold **270 MB / 304 package directories** at v1.3 (the §3.3 figure of 161 MB was a bare dependency list, not the scaffolded project), **288 MB / 323 package directories** at v1.3.1 after recharts left and `zod` and `qrcode` arrived, **283 MB / 322 directories** at v1.3.2, Vite dev server **ready in 282 ms**, production build 416 ms. That is a fast loop and it is the argument for this stack over anything with a codegen step.

**2026-10-14 (v1.3.2, the real screens replace the fixture).** The labelled measurement fixture is gone. `app/src/App.tsx` now gates on the session and renders S-00 login and a real S-02 dashboard that reads `/api/dashboard` and `/api/documents`, so the payload below is measured through a screen the project actually intends to ship rather than a fixture. Three more changes were made in the same pass, all measured:

1. **The webfont is gone.** Geist was 5 files, 74.6 kB, three of them for alphabets nobody in the agency types. The design direction (`04-design-master.md`) sets a system font stack instead: zero bytes, native legibility on the office Windows PCs, no dependency. `@fontsource-variable/geist` is deleted, so the whole font row disappears from the table above.
2. **`shadcn` is a build-time dependency, not a runtime one.** It never appeared in any bundle, but `src/index.css` imports `shadcn/tailwind.css`, so it is load-bearing for the build and was moved to `devDependencies` rather than deleted. Runtime dependencies are now **7**: `hono`, `zod`, `qrcode`, `react`, `react-dom`, `cn`, `tw-animate-css`.
3. **`zod` is pinned to 4.x** (§3.3).

| Artifact | v1.3.1 | v1.3.2 (real screens, no webfont) |
|---|---|---|
| One JavaScript chunk | 269.5 kB → 87.0 kB | **273.3 kB → 88.0 kB** |
| One CSS chunk | 40.6 kB → 8.1 kB | **33.0 kB → 6.6 kB** |
| Webfont files | 74.6 kB | **none** |
| First-paint payload (JS + CSS) | 310.1 kB → 95.0 kB | **306.3 kB → 94.6 kB** |

Build: 2,021 modules, 256 ms, `tsc -b` clean. Total page weight is now 94.6 kB rather than 169.6 kB, because the fonts went with the direction. Criterion 14's cap is 250 kB. The CSS figure moved again during the v1.3.2 audit, when `components/ui/tooltip.tsx` was deleted for having no importer.

**2026-10-15 (v1.4, all eleven screens shipped).** The remaining screens were built, so this is the weight of the application the panel will actually click through: S-00 sign-in, S-02 dashboard, the four list views, S-03 and S-04 registration, S-05 the document record, S-08 scan, S-09 reports, S-10 users, S-11 maintenance, S-12 account, S-13 notifications, and the audit view. The workflow, notification, report, QR and administration modules moved from API-only to reachable from the interface. Same command, same machine.

| Artifact | v1.3.2 | v1.4 (every screen) |
|---|---|---|
| One JavaScript chunk | 273.3 kB → 88.0 kB | **335.1 kB → 102.0 kB** |
| One CSS chunk | 33.0 kB → 6.6 kB | **39.2 kB → 7.5 kB** |
| First-paint payload (JS + CSS) | 306.3 kB → 94.6 kB | **374.3 kB → 109.6 kB** |

Build: 2,038 modules, 355 ms, `tsc -b` clean. Nine more screens, the whole workflow, the period filter and the print stylesheet cost **15.0 kB** gzipped more than the two-screen build, still one chunk with no route splitting, and 0.88 Mbit on the worst link this section assumes: **0.55 s at 1.6 Mbps, 0.18 s at 5 Mbps, 0.04 s at 20 Mbps.** Criterion 14's 250 kB cap is met with 2.3× to spare, which is the answer to the question v1.2 could only assert.

Dev-loop weight did not move with the new screens, because no new runtime dependency arrived: `node_modules` is **282 MB across 322 package directories**, Vite dev server **ready in 202 ms**, production build 203 ms, and `bun test` runs **64 tests (364 assertions) over 4 files** in ~7.8 s (`113.63 kB` JS + `8.69 kB` CSS = **122.32 kB** gzipped after the v1.4.2 audit fixes). The gate that matters for a student machine is that last number: the whole suite finishes faster than one hot reload used to take.

Assumption **[A5]** (§2.5) is what this rests on. Below a 1.6 Mbps link, splitting the chunk is the first response, not redesigning the interface.

---

## 4. Functional requirements

Priority: **M** must (panel-committed or system-defining) · **S** should. Verified by: **D** live demo · **T** automated test · **I** inspection of code or records.

### 4.1 AUTH: accounts, roles, sessions
| ID | Requirement | P | V |
|---|---|---|---|
| FR-AUTH-01 | Authenticate by username and password, hashed with `Bun.password` (argon2id). Plaintext is never stored or logged. | M | T |
| FR-AUTH-02 | Assign each user exactly one role from the six on the approved form, as a constrained column value. | M | T |
| FR-AUTH-03 | Enforce every page and action by role on the server. Hiding a button is not the control. | M | T |
| FR-AUTH-04 | Scope visible documents per [A1]: Municipal and Provincial officers see documents addressed to, raised by, or acted on by their office; Record Officer, IT Personnel and Director see all. Every list and search read is built by **one** repository function that applies the scope, so there is exactly one place a filter could be forgotten. See §7.6. | M | T |
| FR-AUTH-05 | Expire an idle session after 15 minutes. The cookie carries a session identifier and its expiry; every request re-reads `users.is_active` and the lock state, so deactivation or a lock takes effect on the next request rather than after the cookie lapses. The session identifier is written to audit rows. | M | T |
| FR-AUTH-06 | **Do not extend the idle deadline on requests from the notification poll route.** Otherwise a background poll keeps every session alive forever and FR-AUTH-05 is decorative. Define activity as user-initiated requests only. | M | T |
| FR-AUTH-07 | Lock an account for 15 minutes after 5 consecutive failed logins and record the attempts. | S | T |
| FR-AUTH-08 | Let a user change their own password. | S | D |

### 4.2 DOC: registration and records
| ID | Requirement | P | V |
|---|---|---|---|
| FR-DOC-01 | Accept a scanned image or PDF at creation, limited to PDF, JPG and PNG at 20 MB per file, validated by content sniffing, not by file extension. Confirm the server body-size limit is at or above 20 MB per file plus form overhead, so an oversized upload fails with a stated limit rather than an opaque error. | M | T |
| FR-DOC-02 | Store files outside the web root under generated opaque names, served only through an authorising endpoint. | M | I |
| FR-DOC-03 | Capture on one form: type, classification, date of letter, received date, subject, description, sender, one or more recipient offices, priority, due date, tags. Reject a `received_date` earlier than `date_of_letter` with a message naming both fields; records offices produce this typo constantly. | M | D |
| FR-DOC-04 | Accept sender and recipient only from the office directory. Free-text offices are not storable. **A closed office is refused as a sender, as a recipient, as an endorsement target and as the office a new account is placed in, and each refusal names the field rather than returning a 500 from the foreign key (found by the 2026-10-15 live probe, tested in `test/audit.test.ts`). A closed office stays readable on the records it already holds.** | M | T |
| FR-DOC-05 | Follow the wireframe order: S-03 attach, then S-04 details. **Files are held client-side and uploaded only on Save**, inside the same transaction that allocates the code and inserts the row. There is no staging folder and no orphan sweep: an abandoned form uploads nothing, so the orphan class never exists. Staging and a sweeper return only if overlapping upload latency with typing is genuinely wanted. | S | T |
| FR-DOC-06 | Allow metadata edits by the originating Record Officer while status is `Logged`, recording before and after values in the audit trail. | M | T |
| FR-DOC-07 | Never hard-delete. Deactivation sets a withdrawn flag with a mandatory reason, visible only to IT Personnel and the Director. **A withdrawn document permanently retains its code**: sequences are never reused, because the number may already be printed on a physical label. | M | T |

### 4.3 QR: code generation and scanning
| ID | Requirement | P | V |
|---|---|---|---|
| FR-QR-01 | Render a QR code on every document record encoding the authenticated record URL (`<origin>/#/documents/<code>?preview=1` when an origin is resolved, or the bare document code otherwise). | M | D |
| FR-QR-02 | Generate each code per the grammar in §7.3, unique and sequential per type per year, allocated by a single `UPDATE ... RETURNING` statement, **inside a `BEGIN IMMEDIATE` transaction**, in WAL mode with a busy timeout. Verified 2026-10-10 across 4, 12 and 30 separate processes writing concurrently: zero duplicate codes, zero missing sequences (`probe3.ts`, §3.2). A deferred transaction reads first and upgrades to write, which measured 1.6x slower under the same contention, so it is not the permitted form. Sequences are never decremented. | M | T |
| FR-QR-03 | Treat the code as system-generated and read-only after save. Never accept a typed code as authoritative. | M | T |
| FR-QR-04 | Print a QR label carrying the code, a truncated subject and the QR image, sized for the agency's label stock. Test-print early against the real stock; a 50 × 25 mm thermal label is tight for all three elements. | M | D |
| FR-QR-05 | Resolve a scan from the global search field (`#global-search`) or the in-app **Scan QR** camera/photo dialog. **Auto-navigate only when the input resolves through `extractDocumentCode` (§7.3) to a full code match** (either a bare code or an app `/documents/<code>` URL, and terminated by Enter in the search box). One match opens the record, several open a filtered list, none shows a not-registered message and logs the attempt. A keystroke-cadence heuristic is explicitly rejected: fast typists trip it and scanners configured with inter-character delays do not fire it. A human who types a complete valid code and presses Enter wants to navigate anyway, and a foreign QR (a business card URL, for instance) fails the grammar and degrades to ordinary search text. | M | D |
| FR-QR-06 | Treat the QR payload as an identifier only. Scanning grants navigation, never authority, and mutates nothing. | M | I |

### 4.4 WF: routing and approval
| ID | Requirement | P | V |
|---|---|---|---|
| FR-WF-01 | Implement the lifecycle in `01-screen-flow.md` §4: Logged, Pending, Endorsed, Returned, Approved, Disapproved, Released, Closed, plus Cancelled and Archived. | M | T |
| FR-WF-02 | Map every status to exactly one rollup bucket in the `document_statuses` row, so the mapping is data and not scattered conditionals. | M | T |
| FR-WF-03 | Permit only the transitions in the §4.4.1 matrix. Reject anything else server-side. | M | T |
| FR-WF-04 | Require a written reason for Disapprove and Return. Record actor and UTC timestamp for every transition. | M | T |
| FR-WF-05 | Maintain per-recipient `action_state`, so a document addressed to four offices can be pending at two and closed at two. Ownership of the two status fields is defined in §7.4 and neither is derived from the other. | M | T |
| FR-WF-06 | Write every transition to `routing_logs` as an append-only row: from status, to status, from office, to office, actor, timestamp, remarks. | M | T |
| FR-WF-07 | Apply the due date to the **holder office**, defined as a `document_recipients` row whose `action_state` is not terminal. Mark the document Overdue while its rollup bucket is still Pending. | M | T |

### 4.4.1 Transition matrix
This table is the single policy module referenced in §7.7. Rows are exhaustive: anything absent is forbidden.

| From → To | Actor | Required input | Side effects |
|---|---|---|---|
| (create) → Logged | R1 | Valid S-04 form | Code allocated, row inserted and files written in **one transaction**; audit row |
| Logged → Pending | R1 | At least one recipient office | `routing_logs` row; one notification per recipient office (§4.5); recipient rows created with `action_state = pending` |
| Logged → Cancelled | R1 | Reason | `routing_logs`; audit |
| Pending → Endorsed | R5 | Remarks optional | `routing_logs`; notify the endorsed-to office; actor's recipient row → `acted` |
| Pending → Approved | R6 | Remarks optional | Rollup = Approved; notify originator; all recipient rows → `acted` |
| Pending → Disapproved | R6 | **Reason required** | Rollup = Disapproved; notify originator; recipient rows → `acted` |
| Pending → Returned | R5 or R6 | **Reason required** | Notify originator; actor's recipient row → `returned` |
| Endorsed → Approved | R6 | Remarks optional | Rollup = Approved; notify originator |
| Endorsed → Disapproved | R6 | **Reason required** | Rollup = Disapproved; notify originator |
| Returned → Pending | R1 | Remarks optional | Re-route; recipient rows re-notify |
| Approved → Released | R1 | Optional | Document physically leaves the office |
| Released → Closed | R1 | Optional | Terminal |
| Approved → Archived | R1 | Optional | Retention state, rollup stays Approved |

**The `For Action` state was deleted rather than defined.** v1.0 asked what triggers `For Action → Pending` and had no answer, because the state carried no distinct behaviour: it was inherited from the BTA desktop lifecycle, not requested by the MAFAR wireframes. `Logged` means registered and not yet routed; `Pending` means an office owes action. Two states, each with a clear owner.

**Recipient `action_state`** (`pending`, `acted`, `returned`, `noted`) is written only by users of that recipient office, and is a separate fact from the document's status. See §7.4.

### 4.5 NOT: notifications and alerts (MR-4)
| ID | Requirement | P | V |
|---|---|---|---|
| FR-NOT-01 | Create an in-app notification for **every active user of the holder office** when a document is routed to, endorsed to, or returned to that office. Per [A9] this is normally one person; it is chosen over a single addressee because the routing model is office-level and picking one person would need a rule the agency has not supplied. | M | T |
| FR-NOT-02 | Notify the holder office one day before the due date and again when it becomes overdue. Due-date arithmetic runs in Asia/Manila (§6.3). **The sweep selects a bounded window** (candidates whose due date falls in the interval since the last run), not every pending document: measured at 500,000 documents the unbounded form returned all 125,001 pending rows in 460 ms on every tick, which is a shape defect rather than a slow query, and grows with the archive instead of with the day. | M | T |
| FR-NOT-03 | Notify the originator when a document they registered changes status, including approval and disapproval. | M | T |
| FR-NOT-04 | Surface overdue items on the holder's dashboard and in the dashboard's overdue list, so escalation pressure is visible without a hierarchy the schema does not model. **Role-targeted escalation to a provincial head and then the Director was cut from v1**: it required a parent-office relationship that was itself unspecified, and Q-3 shows its thresholds are unconfirmed. It returns as a unit with the agency rule that justifies it. | S | T |
| FR-NOT-05 | Deliver in-app. E-mail is deferred pending an agency mail host (Q-4). | M | D |
| FR-NOT-06 | Show an unread count in the topbar, mark notifications read on open, retain 90 days. The poll route must not extend the session (FR-AUTH-06). | S | D |
| FR-NOT-07 | Run the alert sweep from an in-process interval job without a user request. It is idempotent and must run in one app instance only. | M | I |

### 4.6 SRCH: search and retrieval (MR-6)
| ID | Requirement | P | V |
|---|---|---|---|
| FR-SRCH-01 | Search code, subject, description, sender, recipient and date of letter from one input, using FTS5 (§7.5). | M | D |
| FR-SRCH-02 | Filter by tag, keyword, date range and a custom combination (type, classification, office, status, priority). | M | D |
| FR-SRCH-03 | Provide the four committed list views: All documents, Received, Released, COA documents. The COA tab is driven by the `is_coa` flag on the document type; see Q-10 for the alternative reading of that requirement. **The wireframes additionally number an Outgoing view S-07, so the shipped list component exposes five views in total: all, incoming, outgoing, released, and coa. "Four" names the committed dashboard tab row, not the whole navigation.** | M | D |
| FR-SRCH-04 | Provide the wireframe quick filters: All, For Reply, Urgent, Usual. | M | D |
| FR-SRCH-05 | Return keyword results over 50,000 documents within the §6.1 budget, using the FTS5 index plus a prefix index on `doc_code`. | M | T |
| FR-SRCH-06 | **Cut from v1 by the ponytail pass.** MR-6 asks for tags, keywords, dates and custom, not typo or partial-word recovery, so the second trigram FTS index is out. The v1.1 correction stays in force and must not be re-lost: trigram performs literal substring matching only, verified that `pambili` does not match `pambibili`, so nothing in this project may be described as Filipino root matching. | - | - |

### 4.7 RPT: dashboard and reports (MR-2, MR-3)
| ID | Requirement | P | V |
|---|---|---|---|
| FR-RPT-01 | Show the dashboard as the default landing screen with counts and a chart of documents by rollup bucket. | M | D |
| FR-RPT-02 | Break the chart down by office, by document type and by month, with a period filter. **The period the screen sets is applied to the table, the CSV and all three panels by one server function (`breakdowns` in `src/server/reports.ts`), which also applies the [A1] scope, so a count cannot be wider than the rows the user may list. Tested in `test/workflow.test.ts`.** | M | T |
| FR-RPT-03 | List the acting user's overdue and pending-action documents on the dashboard, sourced from `document_recipients`, and the rollup chart sourced from `documents.status_id`. The two are different questions and must not share a query (§7.4). | M | D |
| FR-RPT-04 | Produce tabular reports: incoming log, outgoing log, COA documents, per-office workload. **All four are built inside the caller's [A1] scope and the period the screen shows. The workload counts come from `document_recipients` (FR-RPT-06), and an office outside the caller's scope reports zero rather than its real queue (found by the v1.4.1 read, tested in `test/workflow.test.ts`).** | M | D |
| FR-RPT-05 | Export any list or report to CSV and to a printable page. **CSV is `?format=csv` on the same scoped query with the same period, and a field that would open as a formula in Excel is prefixed. The printable page is the screen itself: `Print this page` on S-09 and on each list view prints the table with the navigation, filters and buttons removed, the header row repeating on every page, and no row split across one.** | M | T |
| FR-RPT-06 | Compute report figures from `routing_logs`, not a cached counter, so any figure is reproducible from evidence. | S | I |

### 4.8 ADM: administration (MR-1)
| ID | Requirement | P | V |
|---|---|---|---|
| FR-ADM-01 | Let IT Personnel create, update (role, office, unlock), deactivate and reactivate accounts and assign role and office. Deactivation is effective on the target's next request (FR-AUTH-05). | M | D |
| FR-ADM-02 | Let IT Personnel maintain offices and document types, including creating/renaming types, the code prefix and the COA flag. **Built and tested: S-11 creates, renames, recodes, re-levels, closes and reopens an office, creates/renames types, and toggles both flags on a type. Renaming an office recomputes `documents.tags_text` for every document that mentions the office (§7.5).** | M | T |
| FR-ADM-03 | Let IT Personnel view and filter the audit trail. Let no role edit or delete an audit row. | M | T |
| FR-ADM-04 | Provide a documented backup and restore procedure (§6.3). | M | I |

### 4.9 AUD: audit trail
| ID | Requirement | P | V |
|---|---|---|---|
| FR-AUD-01 | Append one row per login, logout, document create, edit, transition, notification send, file access and administrative change, carrying UTC timestamp, session identifier, actor, actor role snapshot, entity, action, and before/after values as JSON. **The session identifier is the `sessions.id` hash, never the cookie token: a raw token in the trail would be a reusable credential readable by IT Personnel, and §6.2 forbids writing tokens to logs (found by the 2026-10-14 audit, tested in `test/audit.test.ts`).** Login and logout rows were absent before that audit and now cover success and every rejection reason (unknown user, wrong password, locked, deactivated). | M | T |
| FR-AUD-02 | Keep the audit table append-only at the application layer, with no update or delete path exposed. | M | I |
| FR-AUD-03 | Record client IP and user agent on authentication events. **The IP is the TCP peer address Bun accepted, which a client cannot forge; `X-Forwarded-For` is read instead only when `MAFAR_TRUST_PROXY=1` declares a proxy in front (FR-OPS-03).** Verified live on 2026-10-14: `ip` is recorded on LOGIN and DOCUMENT_CREATE rows, a spoofed `X-Forwarded-For` is ignored without the flag, and a failed login is recorded with `success = 0`. | S | T |
| FR-AUD-04 | Retain audit rows indefinitely. Notification history is pruned at 90 days; the audit trail is not, because being prunable defeats its purpose. State the growth assumption rather than leaving retention silent. | M | I |

### 4.10 OPS: keeping it running (added by the v1.3 measurement pass)
The capacity pass found no limit worth designing around. It found five things that are unspecified, and each of them is how a system like this actually stops working. **These are operational, not functional: none traces to an MR, all trace to §6.** Disk sizing below is arithmetic from FR-DOC-01's limits and an assumed average, and is labelled as such; it is the only figure in this document that is not measured.

| ID | Requirement | P | V |
|---|---|---|---|
| FR-OPS-01 | Provision and monitor disk for **attachments, which dominate storage by about four orders of magnitude over the database.** Measured: the database is 11.1 MB at 50,000 documents and 149 MB at 500,000. Arithmetic at 1.5 MB per scan and two attachments per document puts 50,000 documents near 150 GB and 500,000 near 1.5 TB, against FR-DOC-01's 20 MB per-file ceiling as the worst case. The 1.5 MB average is a guess and Q-12 replaces it with the agency's real figure. Surface remaining space to IT Personnel (FR-ADM) and raise one warning at 80%, because a full volume stops registrations silently and a records office cannot be the thing that discovers it. | M | I |
| FR-OPS-02 | Write each `VACUUM INTO` snapshot to a **volume other than the one holding the database and the attachments**, then keep 30 days. §6.3 currently specifies the mechanism and the retention but not the destination, so a nightly snapshot sitting beside the file it protects gives an RPO of 24 hours against a single disk failure and an RTO of 4 hours against a dead machine. Copying 149 MB to a second volume is under a second, so the honest interval is more often than daily and Q-13 decides it. A restore must be rehearsed once and the result recorded, because an untested backup is a hope. | M | I |
| FR-OPS-03 | Name **who terminates HTTPS.** §2.1 draws `Browser --HTTPS--> Bun process` and §6.2 requires HTTPS everywhere, but nothing says whether Bun serves the certificate or an agency proxy does. If it is a proxy, the app must read the client address from `X-Forwarded-For` **only when the request came from the trusted proxy**, or every audit row and every FR-AUD-03 IP becomes the proxy's address and the trail stops identifying anyone. The session cookie always carries `HttpOnly` and `SameSite=Strict`, and also carries `Secure` when `MAFAR_COOKIE_SECURE=1` declares that TLS is terminated in front; a test checks the cookie with the switch off and on. Off by default is deliberate, because set blindly it would drop every session on the plain-http dev server and on a LAN defense. Refusing plain HTTP outright is the half of this requirement Q-14 still has to settle. | M | T |
| FR-OPS-04 | Run as a service that **starts on boot and restarts on failure**, with a log destination stated in the hand-over. This is not polish: FR-NOT-07's alert sweep is in-process, so a machine rebooted by a power cut or a Windows update leaves the system down and every deadline alert stopped, with nothing visible to notice. Enforce FR-NOT-07's single-instance rule by the port bind, so a second copy cannot start and double-fire sweeps. Applies to both hand-over paths in §6.5, the compiled binary and `bun run`. | M | I |
| FR-OPS-05 | Require a synchronised clock (NTP or the domain controller's) on the host. Every §6.3 due-date boundary and the daily alert line are computed in Asia/Manila from wall-clock time, and stored timestamps are UTC; a host clock running a few hours fast fires every deadline alert early and a slow one fires them tomorrow. Audit ordering (FR-AUD-01) depends on the same clock. State the requirement in the hand-over so an agency technician does not treat a dead CMOS battery as unrelated. | M | I |

---

## 5. Use cases

**UC-01 Register an incoming document.** Record Officer. Open Create File, attach files (held client-side), complete type, classification, dates, subject, sender, recipient offices, priority, due date, tags, Save. Result: one transaction allocates the code, inserts the row and writes the files; document in Logged; label printable; audit row written. Exception: file over 20 MB rejected before upload with the limit stated; `received_date` before `date_of_letter` rejected naming both fields. Abandoning the form uploads nothing and leaves nothing behind.

**UC-02 Approve by QR.** Director. Document is physically on the desk. Focus search, scan, input matches the code grammar and Enter opens the record, review scan and routing history, press Approve, or Disapprove with a required reason. Result: status Approved, originator notified, routing log and audit rows written. Nothing changed as a consequence of scanning itself (FR-QR-06).

**UC-03 Overdue alert.** In-process interval job. Select holder-office rows whose document bucket is still Pending and whose due date has passed in Asia/Manila, notify every active user of that office, and mark the document overdue on the dashboard. Result: notification rows and audit rows written.

---

## 6. Non-functional requirements

### 6.1 Performance
Targets, to be confirmed against the agency's actual volume and server (Q-5): page interaction under 2 s at the 95th percentile for a keyword search over 50,000 documents; scan-to-record under 1 s; 20 concurrent users.

These were measured on 2026-10-10 (`probe4.ts`, `probe5.ts`) rather than argued from a serialisation benchmark as in v1.2. Method: 50,000 and 500,000 documents seeded through the real FTS `AFTER INSERT` trigger, four indexes plus `ANALYZE`, then 60 runs per query reporting p50, p95 and worst. Budget for every search row is 2,000 ms.

| Query (requirement) | p95 at 50k | p95 at 500k |
|---|---|---|
| Keyword `budget`, FTS5, top 50 (MR-6) | 0.1 ms | 0.1 ms |
| Filipino substring `binhi`, no trigram index (MR-6) | 0.1 ms | 0.1 ms |
| Date range with sort (MR-6) | 0.1 ms | 0.1 ms |
| Tag filter through `document_tags` (MR-6) | 0.1 ms | 0.1 ms |
| QR code direct lookup (MR-5) | 0.0 ms | 0.0 ms |
| Dashboard status buckets (MR-3) | 1.3 ms | 22.0 ms |
| Scoped office worklist (MR-2) | 7.0 ms | 70.2 ms → **0.1 ms** with `idx_office_queue` |
| Overdue sweep, unbounded (MR-4) | 43 ms (12,501 rows) | 460 ms (125,001 rows) → bounded by FR-NOT-02 |

Findings that changed the design:

- **Search is not a risk at any volume this project can imagine.** 10x the fixture in §3.4 and every MR-6 path is still one tenth of a millisecond. The external-search-engine trigger is now latency-only (§3.4).
- **The worklist is the one query every user sees first, and it was the one query without an index that fits it.** `idx_doc_status(status_bucket, holder_office_id)` cannot serve `ORDER BY due_date`, so SQLite sorted the result set. §7.1 adds `idx_office_queue(holder_office_id, status_bucket, due_date)`: 70 ms to 0.1 ms at 500k, built in 739 ms, no schema change. **v1.3.1 translation:** the measured shape assumed holder office, bucket and due date on one row, which the normalised schema does not have; the shipped form is the recipient-filter index plus `idx_doc_due`, and §7.1 records what that leaves behind.
- **The overdue sweep was returning every pending document in the system.** At 500k that is 125,001 rows per in-process tick. The fix is not an index; it is a bounded selection window in FR-NOT-02, because the sweep only ever needs the rows crossing a boundary since the last run.
- **A cached dashboard counter was measured and rejected.** A maintained `status_counts` table takes the bucket query from 22.0 ms to 0.0 ms at 500k, verified equal at 500,000 rows. It is not adopted, because FR-RPT-06 requires report figures be reproducible from `routing_logs` rather than a cache. 22 ms is 1.1% of the budget. Trigger to revisit: the bucket query passes 500 ms, at which point the honest answer is a covering index on `status_id`, not a cache.
- **20 concurrent users is not the interesting number.** 30 concurrent *writer processes* sustained 3,858 registrations per second with zero collisions (§3.2). Readers are cheaper still. The §6.1 concurrency target is conservative and stays, but it is no longer the reason the stack was chosen.

Database file size: 11.1 MB at 50k documents, 149 MB at 500k. Attachments are the disk story, not the database (§4.10).

### 6.2 Security
Server-side role checks on every route, funnelled through one authorising function that checks the role before it returns a database handle, so a forgotten check is not possible. Parameterised statements only, never string concatenation. CSRF token on all state-changing requests. HTTPS everywhere. Opaque stored file names behind an authorising endpoint. No secrets in client storage. Session identifier re-issued at login and validated against live account state on every request. Least-privilege database access. QR payload carries no authority (FR-QR-06). Input validated with `zod` at every boundary, with length caps. Structured logging that never writes passwords or tokens. **Who terminates HTTPS is not yet anyone's decision (FR-OPS-03, Q-14), and if an agency proxy does it, the client address in every audit row depends on trusting its header narrowly.**

### 6.3 Reliability and integrity
- **One transaction** covers sequence allocation, document insert and file write. A failed save leaves no orphan code, no orphan file and no half-written routing row.
- Code allocation and every status transition are atomic.
- **Backup uses `VACUUM INTO` with a bound destination path** (verified on this runtime), not a file copy: copying a WAL-mode database mid-write yields a torn snapshot. The attachments folder **is** safe to plain-copy because files are write-once under opaque names and never modified in place; that is a designed property, not an accident.
- SQLite in WAL mode with a busy timeout. Daily snapshot retained 30 days. Recovery point 24 h, recovery time 4 h. **Where that snapshot is written is a separate requirement (FR-OPS-02, Q-13): on the same volume as the database it protects, it is worth one power supply at a time.** The measured database is 149 MB at 500,000 documents, so a copy to a second volume costs under a second and the honest interval is shorter than daily.
- **Time zones:** all stored timestamps are UTC. Due-date comparisons and the daily alert boundary are computed in Asia/Manila. Mixing the two fires alerts a day early or late, which is the kind of defect that survives to the demo.

### 6.4 Usability
Keyboard-only registration path. No horizontal scrolling at 1280 px. Usable at tablet width. Every status change confirmable, and reversible only by a new logged transition. Error messages name the field and the fix. Empty, loading and error states on every data view.

**S-02 hierarchy is a requirement, not a taste call.** The dashboard is built around the one decision a user makes there, which is what is overdue and mine to act on, so the worklist leads and the rollup chart supports it. The stock stat-row-plus-charts-plus-table shell is the shape every generated dashboard lands on and it buries that decision; the screen built for §3.7 is labelled a measurement fixture and is explicitly not the design.

### 6.5 Maintainability and portability
Layered per §2.1. Reference data in tables, workflow rules in the §4.4.1 module. Migrations numbered under version control. Documented install, upgrade and restore. `bun build --compile` produces one file for hand-over; expect an unsigned-binary warning on a locked-down agency workstation, so also ship the plain `bun run` path. **Neither path says how the process comes back after a reboot or a crash, which is FR-OPS-04.** Setting `MAFAR_SERVE_DIST=1` makes the same process serve the built client from the same port, which is the picture §2.1 draws; Vite serves the shell in development only, and `MAFAR_DIST_DIR` moves the built output from its default `dist/`. The 161 MB of `node_modules` measured in §3.3 is development weight and never travels; what travels is one binary, one database file and the attachments folder.

---

## 7. Data model

14 tables: 13 domain tables plus `sessions`, which holds server-side session state so a reboot or a restart does not log every user out and lock state survives (§3.4, FR-OPS-04). Roles, permissions, role_permissions, user_roles, classifications and notification_prefs were removed as over-engineering for six fixed roles and four fixed sensitivity levels; §7.7 records the trade-off.

```mermaid
erDiagram
  OFFICES ||--o{ USERS : employs
  USERS ||--o{ SESSIONS : holds
  DOCUMENT_TYPES ||--o{ DOCUMENTS : classifies
  DOCUMENT_STATUSES ||--o{ DOCUMENTS : states
  DOCUMENTS ||--o{ DOCUMENT_RECIPIENTS : addressed_to
  USERS ||--o{ DOCUMENT_RECIPIENTS : acts_on
  DOCUMENTS ||--o{ ATTACHMENTS : carries
  DOCUMENTS ||--o{ DOCUMENT_TAGS : tagged
  TAGS ||--o{ DOCUMENT_TAGS : as
  DOCUMENTS ||--o{ ROUTING_LOGS : history
  DOCUMENTS ||--o{ NOTIFICATIONS : raises
  USERS ||--o{ NOTIFICATIONS : receives
  DOCUMENTS ||--o{ AUDIT_TRAIL : referenced
  DOCUMENT_TYPES ||--o{ DOCUMENT_SEQUENCES : numbers
```

### 7.1 Tables
| Table | Key columns | Notes |
|---|---|---|
| `offices` | id, name, code, level (`municipal`/`provincial`/`ministry`) | Directory for sender and recipient pickers. No parent hierarchy, and none needed now that escalation is cut (FR-NOT-04) |
| `users` | id, username, full_name, password_hash, email, office_id, **role**, is_active, is_locked, failed_attempts | `role` is a CHECK-constrained text value, one per user |
| `sessions` | id (sha-256 of the cookie token), user_id, created_at_utc, last_activity_at_utc, created_ip, user_agent | The cookie carries the token; the row carries the state. `last_activity_at_utc` is touched only on user-initiated routes, never the notification poll (FR-AUTH-06). Deactivation and lock are read from `users` on every request, not from this row (FR-AUTH-05) |
| `document_types` | id, type_code, name, **prefix**, **is_coa**, is_active, sort_order | Drives code prefix and the COA tab |
| `document_statuses` | id, code, name, **rollup_bucket**, sort_order | `rollup_bucket` is what makes MR-3 honest |
| `documents` | id, **doc_code** unique, title, description, **classification**, document_type_id, status_id, **priority**, direction, sender_office_id, date_of_letter, received_date, due_date, registered_by, **tags_text**, withdrawn flags | Approval-chain position only; see §7.4. `tags_text` is the FTS denormalisation of sender and recipient names, written by the registration path (§7.5) |
| `document_recipients` | document_id, office_id, **user_id nullable**, **action_state**, acted_at, acted_by_user_id, remarks | The holder record (§1.3). `user_id` is the person who acted, set when `action_state` changes; it is not the addressee |
| `attachments` | document_id, stored_name, original_name, mime, bytes, page_no, uploaded_by | Bytes live outside the web root; write-once |
| `tags` | id, name unique | MR-6 |
| `document_tags` | document_id, tag_id, unique pair | MR-6 |
| `document_sequences` | type_code, yr, last_number, PK (type_code, yr) | Allocated by `UPDATE ... RETURNING`, never decremented or reused |
| `routing_logs` | document_id, from_status, to_status, from_office, to_office, actor, acted_at, remarks | Append-only |
| `notifications` | user_id, document_id, type, message, read_at, channel, created_at | 90-day retention |
| `audit_trail` | big id, event_at_utc, session_id, user_id, role_snapshot, action_type, entity, entity_id, doc_code, old_json, new_json, ip, user_agent, success | Reused shape from BTA, verbatim. Indefinite retention |

**Indexes are part of the schema, not an afterthought.** Measured at 500,000 rows (§6.1), these are the ones that must exist in the migration, each named for the requirement it serves:

| Index | Serves | Measured effect |
|---|---|---|
| `documents.doc_code` (UNIQUE) | MR-5 scan lookup, FR-QR-05 | 0.0 ms |
| `idx_office_queue(office_id, action_state)` on `document_recipients` | MR-2 worklist, FR-RPT-03, FR-AUTH-04 scope | Queue filter at 0.1 ms for the per-office list. probe5's measured form, `(holder_office_id, status_bucket, due_date)`, indexed a denormalised one-row-per-document fixture; the normalised schema cannot put `due_date` in this index, so the `ORDER BY documents.due_date` leaves a residual sort bounded by one office's open queue, not the archive. If a worklist ever sorts globally, denormalise `due_date` onto `document_recipients`, not a cache |
| `idx_doc_due(documents.due_date)` | MR-4 bounded sweep, FR-NOT-02 | Serves the window predicate; the unbounded form scans regardless |
| `document_tags(tag_id, document_id)` | MR-6 tag filter, FR-SRCH-02 | 0.1 ms at 500k |
| `idx_doc_received(documents.received_date)` | MR-6 date range | 0.1 ms at 500k |
| `documents_fts` external-content FTS5 | MR-6 keyword, FR-SRCH-01 | 0.1 ms at 500k. Kept in sync by triggers, §7.5 |

An index the measurement **rejected**: `idx_doc_status(status_bucket, holder_office_id)` alone cannot serve the worklist's `ORDER BY due_date`, which is how v1.2 shipped a home-screen query that sorted 500k rows at build time and nobody noticed. It stays only if a query genuinely filters status across all offices.

### 7.2 Recorded trade-off: runtime-configurable permissions
The six roles are named on the approved title form and will not change during the study, so a four-table RBAC system is configuration for a value that never changes. In its place: one `role` column, and the §4.4.1 matrix as one readable table in code, which is easier to test (FR-AUTH-03, FR-WF-03) and easier to explain. If the agency later demands custom roles, the upgrade is that module plus three tables, and nothing else moves.

### 7.3 Document code and QR payload
Grammar, held as **one shared constant** in `src/shared/grammar.ts` and read by all three places that need it: the generator (`src/server/codes.ts`), the server's answer to a scan (`src/server/documents.api.ts`), and the client's navigation decision (`src/components/shell.tsx`). Both tsconfig projects include the folder, so neither bundle can carry a copy of its own:

```
^MAFAR-[A-Z]{2,4}-\d{4}-\d{5}$        example: MAFAR-END-2026-00042
```

The QR encodes `<origin>/#/documents/<code>?preview=1` via `qrPayload` (`src/server/qr.ts`) when a valid origin is resolved from `MAFAR_PUBLIC_URL`, trusted proxy headers (`MAFAR_TRUST_PROXY=1`), or the request host, and falls back to the bare code otherwise. Scan navigation routes to `S-05` with `?preview=1` so the first attachment's inline preview opens automatically when files exist. `extractDocumentCode` in `src/shared/grammar.ts` accepts both bare codes and app record URLs for wedge and in-app camera scanning while rejecting foreign URLs, bare prefixes, truncated codes, and over-length prefixes (FR-QR-05). Accessing the link still requires sign-in and office scope (FR-QR-06).

### 7.4 Status ownership
Two different facts, stored in two different places, and **neither derived from the other**.

- `documents.status_id` is the **approval-chain position**. Written only by R1, R5 and R6, only through §4.4.1. It drives the rollup bucket and therefore the MR-3 chart.
- `document_recipients.action_state` is **one office's own obligation**. Written only by users of that office. It drives Incoming, "who still owes action", and per-office overdue.

A document can legitimately be Approved in the chain while two recipient offices still hold an unactioned copy. The dashboard shows both honestly: the bucket chart from `status_id`, the personal worklist from `document_recipients`. The rejected alternative, deriving overall status as the worst-of-recipients, would let an unopened municipal copy overrule a Director's decision.

### 7.5 Full-text search mechanics
Verified against `bun:sqlite` (SQLite 3.53.2) on 2026-09-30.

- One external-content table `documents_fts(title, description, tags_text, tokenize='unicode61')` with `content='documents'`, kept in sync by `AFTER INSERT`, `AFTER UPDATE` and `AFTER DELETE` triggers.
- The `UPDATE` trigger is the three-statement delete-then-reinsert sequence. It is not automatic and it is the main reason FTS is declared here rather than discovered during the build.
- Sender and recipient names are denormalised into `tags_text`, and **every write that changes them recomputes it**: registration, route, endorse and office rename all call `retagDocument` or `retagDocumentsOfOffice` (`src/server/documents.ts`). This replaced the v1.3 note that a rename "leaves stale index text until rebuilt, accepted deliberately", and it replaced it twice. The first fix used `INSERT INTO documents_fts(documents_fts) VALUES('rebuild')`, which the office-maintenance test rejected: `rebuild` re-reads `tags_text`, so it republishes exactly the stale text it was meant to repair. The second gap was found by a live HTTP probe on 2026-10-15 rather than by a test: a document routed *after* registration showed the new office on its record while a search for that office name returned nothing, because the route path wrote the recipient row and never recomputed the column. Both are covered now, and the silent failure mode is the reason: a missing recompute throws nothing, it just makes a document unfindable (FR-SRCH-01).
- A second `tokenize='trigram'` index for literal substring recovery is **deferred** (FR-SRCH-06). Measured behaviour is recorded in §3.2 so the decision is informed: 2-character queries return nothing, 3-character match, and `pambili` does not match `pambibili`. Trigram is typo recovery, **not** stemming.

### 7.6 Scoped reads
All list and search queries are built by **one repository function**, `buildScope` in `src/server/documents.ts`, that takes the session's role and office and always appends the [A1] predicate. Nothing else in the codebase composes a document query. The reports are the one place that writes its own SQL, because a per-office count and a per-month count are not lists of documents, and it takes the same predicate from the same function and puts it on the join: `reports.ts` `reportRows` and `breakdowns` both call `buildScope`, so an aggregate cannot be wider than the rows the caller may list. The workload report is the proof that this mattered; it was the one read that did not, and it is tested now (FR-RPT-04).

A database view was considered and rejected. The office id comes from the session, so a view cannot bind it and the caller must still pass a parameter; the guarantee comes from there being one place that builds the query, not from the SQL object. The borrowed idea from the group's Postgres work is the *invariant*, not the mechanism. A forgotten filter then fails a test rather than leaking another office's records in production. Acceptance criterion 3 proves the guard holds.

### 7.7 Policy module
One module exports the §4.4.1 matrix and answers `can(role, from, to)`, `required_input(role, from, to)` and `side_effects(role, from, to)`. Every transition route calls it. No transition is permitted by inline `if` anywhere else in the codebase.

---

## 8. Traceability to the panel's committed minimum requirements

This is the table the panel checks at the final defense. Every row must be demonstrable live.

| MR (approved form) | Requirements | Screens |
|---|---|---|
| MR-1 Document user level access (6 roles) | FR-AUTH-01 to 08, FR-ADM-01, FR-ADM-02, §7.2 | S-00, S-10, S-11 |
| MR-2 Dashboard | FR-RPT-01, FR-RPT-03 | S-02 |
| MR-3 Graphical representation (Approve / Disapproved / Pending) | FR-WF-02, §7.4, FR-RPT-01, FR-RPT-02 | S-02, S-09 |
| MR-4 Notification and alerts (automated reminders, pending approvals, approaching deadlines, status changes) | FR-NOT-01 to 07 | S-13, topbar |
| MR-5 Device: QR code scanner | FR-QR-01 to 06 | S-05, S-08, label print |
| MR-6 Management and usability; find files by tags, keywords, dates, custom | FR-SRCH-01 to 06, FR-DOC-03, FR-ADM-04 | S-02, S-04, S-08 |
| Wireframes ("see attached file") | §4 module set, §7 | `01-screen-flow.md` |

Every MR is implemented. No requirement exists that serves neither an MR nor a non-functional obligation. MR-4's four sub-items are met by FR-NOT-01 (pending approvals), FR-NOT-02 (approaching deadlines), FR-NOT-03 (status changes) and FR-NOT-07 (automated), with no dependency on the cut escalation rule.

FR-OPS-01 to FR-OPS-05 are the case that sentence was written to catch: they trace to **no MR at all**, only to §6, and each names a way the deployment fails in service rather than a feature that is missing. They are listed here so the panel can see they were chosen as non-functional work, not smuggled in as scope.

---

## 9. Reference data: resolving the sheet's "Mga unsa?"

The sketch conflated two axes. Split them and the list stops being ambiguous: **type** is what the document is, **classification** is how sensitive it is.

**Types** (prefix in brackets): Letter [LTR], Memorandum [MEM], Office Order [ORD], Special Order [SO], Endorsement [END], Transmittal [TRM], Request for Approval [RFA], Request for Training [RFT], Budget Report [BUD], Travel Report [TRL], Financial Report [FIN], Minutes [MIN], Resolution [RES], Application for municipal officer or agriculture and related technician [APP], Contract of Service [COS], Delivery or Acknowledgement Receipt [DRC]. All prefixes are 2 to 4 uppercase letters and satisfy the §7.3 grammar.

Marked `is_coa`, which populates the COA tab from the wireframe: BUD, TRL, FIN, COS.

**Classifications:** Public, Confidential, Restricted, For Official Use Only.

**Priorities:** Usual, Urgent, For Reply. These are the dashboard quick-filter chips.

**Q-2:** confirm the type list against the agency's actual 2026 registry before it is frozen into seed data.

---

## 10. Out of scope for v1

Physical cabinet and shelf filing. Records-retention scheduling and auto-purge. Digital signatures. SMS gateway. Mobile app. OCR. Public unauthenticated QR verify page. E-mail delivery (Q-4). Offline capture queue ([A6], Q-6). Inter-agency exchange. Runtime-configurable permissions (§7.2). **Role-targeted overdue escalation and the parent-office hierarchy it needs** (FR-NOT-04). **Trigram substring index and Filipino morphological stemming** (FR-SRCH-06). **Staging folder and orphan-file sweeper** (FR-DOC-05). Saved named views, bulk operations, maintenance mode, notification preference screen. Each returns only when a real user or a real agency rule asks for it.

---

## 11. Acceptance criteria for the final defense

1. Every MR row in §8 demonstrated live with real data.
2. Two **separate processes** allocate codes concurrently and produce no duplicate (proves FR-QR-02 and the WAL plus busy-timeout decision, not the single-thread probe in §3.4). **PASSED 2026-10-10**, `bun run .spike/probe3.ts`: 4, 12 and 30 processes, 250 full registrations each, 3,000 rows, 0 duplicates, 0 missing sequences, `audit` and `documents_fts` counts equal to `documents`. Re-run live at the defense with `WORKERS=12 bun run .spike/probe3.ts`.
3. A user with an insufficient role receives a server rejection, not a hidden button, **and a Municipal Officer query returns zero rows from another office** (FR-AUTH-03, FR-AUTH-04, §7.6). **PASSED 2026-10-15** (`test/documents.test.ts`, `test/workflow.test.ts`): a stranger office's list returns 0 rows, its record read returns the same 404 a nonexistent code returns, an attachment outside the scope is refused while the one inside it is served, and `/api/documents/:code/actions` answers with only the actions the matrix allows that role, so the UI never has a button to hide.
4. A disapproval without a reason is refused, and every transition absent from §4.4.1 is refused (FR-WF-03, FR-WF-04). **PASSED 2026-10-15** (`test/workflow.test.ts`): 6 cases over the matrix, including route-when-already-Pending, Provincial Head cannot approve, Director cannot endorse, and the full return, re-route, release, close, archive order. Each refusal writes nothing.
5. A QR scan from the dashboard, in-app camera dialog, or phone camera link reaches the record in one step (after sign-in if unauthenticated), and no state changes as a result of scanning (FR-QR-05, FR-QR-06). **Server half PASSED** (`test/documents.test.ts`, `test/workflow.test.ts`): `qrPayload` builds the record URL when an origin is resolved and falls back to bare code, `extractDocumentCode` accepts bare codes and record URLs while rejecting foreign URLs, reading a record mutates nothing, and a well-formed code that resolves to nothing writes a `SCAN_UNREGISTERED` row while ordinary search text does not. The one-step jump from the scan box or camera dialog to S-05 is shown live.
6. An overdue document appears in every active user's notification of the holder office and in the dashboard overdue list on the next sweep, with the boundary computed in Asia/Manila (FR-NOT-01, FR-NOT-02, §6.3). **PASSED 2026-10-15** (`test/workflow.test.ts`): a document past its due date alerts the holder office, running the sweep twice does not duplicate, and a document already approved stays quiet. The window is bounded by FR-NOT-02 and reads the Manila date from `src/clock.ts` and `src/server/time.ts`, not the host's zone.
7. The audit trail reproduces a chosen document's full history and matches its routing log exactly (FR-AUD-01, FR-WF-06). **PASSED 2026-10-15** (`test/workflow.test.ts`): after the whole chain, `audit_trail` and `routing_logs` for that document agree row for row, including the create-and-route step, which needed its own audit row to keep that promise.
8. Tag, keyword and date-range search each return the expected document within the §6.1 budget (FR-SRCH-02, FR-SRCH-05). **PASSED 2026-10-15** (`test/documents.test.ts`): each of the three filters over HTTP returns exactly the document it should, a date window that excludes it returns nothing, the tag-and-priority combination behaves, and the COA tab stays empty because it reads the type flag rather than a search term. The budget side was measured at 50,000 and 500,000 rows in §6.1.
9. Every data view renders empty, loading and error states (§6.4). Rendered from one module (`src/components/states.tsx`) and used by every screen that reads from the server; shown live per screen at the defense, since a headless check cannot judge what a state looks like.
10. **A session left idle with the dashboard open, and therefore polling, still expires at 15 minutes** (FR-AUTH-05, FR-AUTH-06). **PASSED 2026-10-15**, both halves. A session backdated 16 minutes is refused and destroyed (`test/audit.test.ts`), and `/api/notifications/poll` now exists and is proven not to touch `last_activity_at_utc`, so an idle tab with the bell polling still expires on schedule (`test/workflow.test.ts`). The second half could not be written until the poll route existed; the middleware excludes it from the extension list (FR-NOT-06). Both halves were silently broken before the v1.3.2 audit, which found the idle comparison parsing a timestamp that already ended in `Z`, yielding `NaN`, so `NaN > 15 minutes` was false and no session ever expired.
11. **Deactivating a user mid-session blocks their next request** (FR-AUTH-05, FR-ADM-01). **PASSED 2026-10-14** (`test/audit.test.ts`): a live session is accepted, `users.is_active` is set to 0, and the very next request is a 401 rather than a wait for the cookie to lapse.
12. **Abandoning the Create File form uploads nothing and leaves no file on the server** (FR-DOC-05). **PASSED 2026-10-14** (`test/documents.test.ts`): a refused save rolls the transaction back, the directory stays empty, and no document row exists.
13. **A `VACUUM INTO` snapshot restores to a readable database** (FR-ADM-04, §6.3). **PASSED 2026-10-15** against the running server: `POST /api/system/snapshot` wrote `mafar-2026-10-15T05-35-33Z.db` (172,032 bytes), and opening that file read-only reports `integrity_check = ok`, 14 tables plus the FTS shadow tables, 3 offices and 6 accounts. The same call with `MAFAR_BACKUP_DIR` unset refuses instead of writing beside the database (`test/workflow.test.ts`), which is the point of FR-OPS-02.
14. **A production build's first-paint payload stays at or under 250 kB gzipped** (§3.7, [A5]). Measured **124.9 kB** gzipped (`116.09 kB` JS + `8.81 kB` CSS) after the latest pass with every screen in `01-screen-flow.md` built and no webfont (`jsQR` at `47.49 kB` gzipped is split into a lazy chunk loaded only when opening the Scan QR dialog; earlier baselines were 199.5 kB at v1.3, 95.0 kB at v1.3.1, 94.6 kB at v1.3.2, 109.6 kB at v1.4, and 122.3 kB at v1.4.2). This is the criterion that keeps the app usable on the slowest link a municipal office is assumed to have, and it is checked by reading the build output, not by opinion.

---

## 12. Open decisions

| # | Question | Impact | Recommendation |
|---|---|---|---|
| Q-1 | ~~Stack~~ | ~~Blocks PL and Database fields~~ | **Closed: Bun + Hono + SQLite + React (§3)** |
| Q-2 | Which document types are actually in use at MAFAR? | Seed data, COA tab, code prefixes | Ask the agency; start with the COA four plus Letter, Memo, Endorsement, Transmittal, Order |
| Q-3 | Is there a real agency rule for escalating overdue documents, and to whom? | Was FR-NOT-04; now cut pending this answer | Ask. If yes, add `parent_office_id` and restore escalation as one unit |
| Q-4 | Is there an agency mail host? | FR-NOT-05 | Assume no for v1 |
| Q-5 | Actual document volume and server spec | §6.1 targets | Ask; the 50,000 figure is a test fixture, not an agency statistic |
| Q-6 | Is connectivity reliable at municipal offices? | Decides whether offline capture enters v1 | Verify on site |
| Q-7 | ~~Scanner: 2D QR imager or 1D-only barcode gun~~ | ~~The title depends on it~~ | **Closed: supports USB keyboard-wedge 2D imager (Enter suffix), in-app camera/photo Scan QR dialog, and phone camera opening of URL-encoded labels (`<origin>/#/documents/<code>`). A 1D-only gun still cannot read QR.** |
| Q-8 | Is the visibility rule [A1] correct? | Security model, every query, §7.6 | Confirm with the adviser |
| Q-9 | What is "PMMO" on the sheet? | Possibly a fifth report | Ask the group |
| Q-10 | Does "COA docs" mean *these four types*, or *any document referencing COA*? | FR-SRCH-03, one flag versus a search predicate | Ask the agency's finance side; the two readings need different queries |
| Q-11 | Label stock dimensions in use | FR-QR-04 legibility | Test-print before the label screen is built |
| Q-12 | Where does this actually run: an agency server, a ministry VM, or a PC under a desk? And what is the real average attachment size per document? | FR-OPS-01 sizing, FR-OPS-04, and every §6.1 figure's server assumption | Ask. Take the arithmetic in FR-OPS-01 to them and have them replace the 1.5 MB guess. A desktop host changes the backup answer, not just the numbers |
| Q-13 | Is there a second volume, NAS or share the snapshot may be copied to, and who is accountable for it? | FR-OPS-02; whether §6.3's RPO is real | Ask. No second destination means the daily-snapshot claim in §6.3 cannot be delivered as written |
| Q-14 | Who terminates HTTPS, and is there a reverse proxy in front of the app? | FR-OPS-03, §2.1 diagram, and whether FR-AUD-03 records a real client IP | Ask the agency IT contact. If there is no proxy, Bun serves the certificate and §2.1 is corrected |
| Q-15 | Does the Admin-Finance Officer (R3) see COA documents from every office, or only their own office's? | The [A1] scope predicate in §7.6, and whether R3's landing screen (the COA tab) can show anything at ministry level | Ask the agency's finance side. [A1] names R4 and R5 as scoped and R1, R2, R6 as global, and says nothing about R3. The scoped branch is implemented meanwhile, because it is the one that cannot leak another office's records, and R3's COA view is limited until this is answered |
