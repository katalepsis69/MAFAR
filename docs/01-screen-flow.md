# MAFAR Document Management System with QR Code
## Deliverable 3: Cleaned Wireframes and Screen Flow

Version 1.3 (final) · 2026-10-18 · Stack: Bun + Hono + SQLite + React (see `02-srs.md` §3)
v1.1 removed the `For Action` state, switched scan detection to the code grammar, and cut escalation. v1.2 cuts the staging folder, the scoped view, and the trigram index. v1.3 is documentation catching up with the built app: the audit view gets its screen ID (S-14), the Archived bucket is recorded as staying inside the Approved rollup per `02-srs.md` §4.4.1, and Q-7 is closed on a USB keyboard-wedge 2D imager. See the changelogs in `02-srs.md`.
Sources: three hand-drawn sheets (photos) plus Thesis Writing Form 1, approved 09/12/2026
Legend: **[A#]** assumption to confirm · **Q-#** open decision · **S-xx** screen ID, used by the SRS, the UAT script and the defense slides

---

## 1. How to read this
Cleaned layouts below are structure only, not the visual design. The look is a separate step and needs a design direction before any screen is built.

---

## 2. Actors and landing screens
| # | Role (from approved form) | Primary job | Landing screen |
|---|---|---|---|
| R1 | Record Officer | Register and release documents, scan, route | S-02 Dashboard |
| R2 | IT Personnel | Users, reference data, sequences, backup | S-10, S-11 |
| R3 | Admin-Finance Officer | COA documents: budget, travel, financial reports | S-02 COA tab |
| R4 | MAFAR Municipal Officer | Submit and receive at municipal level, own-office scope | S-02 filtered **[A1]** |
| R5 | Head of Provincial Office | Endorse, return, or elevate for approval | S-05 Document Record |
| R6 | Director of MAFAR | Final approve or disapprove, reads the dashboard | S-09 Reports |

**Scope rule [A1]:** R4 and R5 see only documents addressed to, raised by, or acted on by their office. R1, R2 and R6 see all. This is the most consequential rule in the system. Confirm it with the adviser (Q-8). In the shipped SPA, every role lands on S-02 Dashboard (scoped to their office queue) with top-bar and sidebar links directly to COA, Reports, User Management, and Maintenance.

---

## 3. Navigation map
```mermaid
flowchart LR
  LOGIN[S-00 Login] --> SHELL[S-01 App shell]
  SHELL --> DASH[S-02 Dashboard]
  SHELL --> CF[S-03 Create File: Scan]
  CF --> DET[S-04 Create File: Add Details]
  DET --> REC[S-05 Document Record]
  DASH -->|View or search hit| REC
  SHELL --> INC[S-06 Incoming]
  SHELL --> OUT[S-07 Outgoing]
  SHELL --> REP[S-09 Reports]
  SHELL --> UM[S-10 User Management]
  SHELL --> MAINT[S-11 Maintenance]
  SHELL --> ACCT[S-12 My Account]
  SHELL -->|bell| NOTIF[S-13 Notifications]
  SHELL --> AUD[S-14 Audit Trail]
  REC -->|Route, Approve, Release| REC
  REC -->|print label| LABEL[QR Label]
  QR[/QR scanned by device/] --> LOOKUP[S-08 QR Lookup]
  LOOKUP --> REC
  NOTIF --> REC
```

---

## 4. Document lifecycle
The form commits to a three-bucket chart: Approved, Disapproved, Pending. The workflow below is richer than three states, so every status rolls up into one bucket. The mapping lives in the `document_statuses` row, not in scattered conditionals (FR-WF-02).

```mermaid
stateDiagram-v2
  [*] --> Logged: Record Officer registers
  Logged --> Pending: routed to a holder office
  Pending --> Endorsed: Provincial Head endorses
  Pending --> Disapproved: Director disapproves
  Pending --> Returned: sent back with remarks
  Returned --> Pending: re-submitted
  Endorsed --> Approved: Director approves
  Pending --> Approved: Director approves directly
  Approved --> Released: document leaves the office
  Released --> Closed
  Closed --> [*]
  Approved --> Archived: retention state, rollup stays Approved
  Logged --> Cancelled
```

| Status | Chart bucket | Who may set it |
|---|---|---|
| Logged, Pending, Endorsed, Returned | **Pending** | R1, R5 |
| Approved, Released, Closed, Archived | **Approved** | R6 approves, R1 releases, closes and archives |
| Disapproved, Cancelled | **Disapproved** | R6 disapproves, R1 cancels |

Derived flag, not a status: **Overdue** means the due date has passed while the bucket is still Pending, computed in Asia/Manila. It drives the MR-4 alerts.

**The `For Action` state was deleted in v1.1.** It was inherited from the group's BTA desktop lifecycle, not requested by these wireframes, and it carried no distinct behaviour: nothing in the spec could say what triggers `For Action` or who may set it. `Logged` means registered and not yet routed, `Pending` means an office owes action. Two states with clear owners beat three where one is undefined.

**The modelling trap, and the rule that resolves it.** A document addressed to four offices is not in one state. It is pending at two, endorsed at one, closed at one. Two facts, two columns, neither derived from the other:

- `documents.status_id` is the **approval-chain position**, written only by R1, R5 and R6 through the transition matrix. It drives the rollup bucket and therefore the chart.
- `document_recipients.action_state` is **one office's own obligation**, written only by users of that office. It drives Incoming, "who still owes action", and per-office overdue.

So a document can be Approved in the chain while two offices still owe action, and the dashboard shows both: the chart from the first, your personal worklist from the second. Do not collapse them, and do not derive the overall status as the worst-of-recipients, because that would let an unopened municipal copy overrule a Director's decision. Full rule in `02-srs.md` §7.4.

---

## 5. Screen inventory
| ID | Screen | From your sheet | Purpose |
|---|---|---|---|
| S-00 | Login | not drawn | Username and password, session start **[A2]** |
| S-01 | App shell | the sidebar | Persistent nav plus topbar (search, bell, account) |
| S-02 | Dashboard | main table sheet | Default worklist: four tabs, search, filters |
| S-03 | Create File, Scan | "Scan document" | Capture the physical document first |
| S-04 | Create File, Add Details | "Add details" form | Metadata entry, code auto-generated |
| S-05 | Document Record | "View" button | Full record, QR, routing history, actions |
| S-06 | Incoming | sidebar | Documents addressed to me or my office |
| S-07 | Outgoing | sidebar | Documents raised by me or my office |
| S-08 | QR Lookup | "Device: QR Code Scanner" | Scan straight to a record |
| S-09 | Reports | "Graphical Representation" | Charts plus exportable tables |
| S-10 | User Management | sidebar | Accounts, roles, active and locked |
| S-11 | Maintenance | sidebar | Offices, document types, sequences, backup |
| S-12 | My Account | sidebar | Password |
| S-13 | Notifications | not drawn | The alert list behind the bell |
| S-14 | Audit Trail | not drawn | The append-only history, filterable. IT Personnel and Director only (FR-ADM-03) |

---

## 6. Cleaned layouts

### S-01 and S-02 Dashboard
```
+--------------+--------------------------------------------------------------+
| MAFAR        |  Dashboard                          [search] [bell] [JT]     |
|              |  ------------------------------------------------------------|
| > Create File|  [ All documents ][ Received ][ Released ][ COA docs ]       |
| > Documents  |                                                              |
| > Reports    |  Search anything...        [All][Reply][Urgent][Usual]       |
| > Maintenance|  +---------+-------------+------------+-----------+-------+--+
| > User Mgmt  |  |Doc. Code| Subject     |Date of Ltr | Details   |Status |Act |
|              |  +---------+-------------+------------+-----------+-------+--+
|              |  |00001    |Manangaoj    |2021-04-21  |1st endorse|Relea- |[Vw]|
|              |  |         |             |            |ment/coop. |sed    |    |
|  v0.1        |  +----------------------------------------------------------------+
+--------------+                              < 1 2 3 ... 24 >      50 / page v
```

Differences from the sheet, and the reason for each:
- Search and the filter chips share one toolbar row, because they are the same act: narrowing the list.
- `Doc. Code` is the first column and is the link. It is the only field readable off a QR label.
- `Details` truncates to one line with the full text on S-05.
- Pagination and page size added. The sheet has no bound, and a records office accumulates tens of thousands of documents.
- The four tabs are views of one table, not four screens, and they sit at the top of the
  content area. The sidebar carries one Documents entry for the whole table, and Incoming,
  Outgoing, Released and COA are its tabs. Less code, predictable behaviour.
- Notifications open from the bell in the topbar as a panel of unread items, with See all
  going to the full S-13 list; My account opens from the identity chip the wireframe draws
  as [JT] as an account panel, with Change password going to S-12. Neither takes a sidebar row.

The Documents filters use a responsive grid with a wider keyword field and a paired received-date range. Priority filters are labeled separately from the view navigation. The table groups document code and subject in one column, wraps office names, and keeps received date, due date, and status visible. Narrow panels use record cards. Pagination and Clear filters keep their existing behavior.

### S-03 then S-04 Create File
```
S-03  +-------------------------------+   Your sheet's note:
      |  Scan document                |   "pagka-scan ug document,
      |     drop / file picker        |    maga-ayog detalye"
      |  [ Skip scanning ]            |   = scan first, then the
      +-------------------------------+   details form opens.
                     v                     Keep that order.
S-04  +-- Add details -------------------------------------------------+
      | Document code   [ MAFAR-END-2026-00042 ] (auto, read-only)     |
      | Type            [ Endorsement v ]  sets the code prefix        |
      | Classification  [ Confidential v ]  the "Mga unsa?" list       |
      | Date of letter  [ 2026-04-21 ]                                 |
      | Received date   [ 2026-04-22 ]                                 |
      | Subject         [ ____________________________________ ]       |
      | Description     [ ____________________________________ ]       |
      | -- Sender ----------------------- office picker --------------  |
      | -- Recipients ------------------ [ + add another ] ------------ |
      | Priority        ( ) Usual  ( ) Urgent  ( ) For Reply           |
      | Due date        [ ____ ]  drives the alerts                    |
      | Attachments     [ scan-01.pdf  x ]                             |
      | Tags            [ budget ][ travel ]  [ + add ]                |
      |                                          [ Cancel ][ Save ]     |
      +---------------------------------------------------------------+
```

Differences from the sheet, and the reason for each:
- **The code is generated, never typed.** Your note reads "Type document code here, generate code". The operator picks a *type*, and the system composes prefix, year and sequence. Typing codes by hand produces duplicates in a records office.
- Sender and recipient are picked from the office directory, not free text. `+ add` exists because one letter routinely goes to several offices.
- **Tags added.** MR-6 requires "find files using tags, keywords, dates or custom", and tags are the one field the sheet has no place for.
- **Priority added.** It is the field behind your Reply, Urgent and Usual chips, so it must exist on the form.
- **Due date added.** It is the field behind "approaching deadlines" in MR-4.
- **Files are attached at S-03 but uploaded at Save**, inside the same transaction that writes the document row. An abandoned form therefore uploads nothing and leaves nothing behind, which is why there is no staging folder and no cleanup job. If overlapping upload time with typing is ever genuinely wanted, that is when staging returns.
- Native `<input type="date">` and `<select>` are used here, not picker libraries.
- The two steps show a shared progress indicator. Details are grouped into document details, offices and routing, dates, and tags. Optional tag suggestions are budget, travel, financial report, delivery, and contract; none is selected by default. Clicking a suggestion adds or removes it from the comma-separated tag field. Custom tags remain available, duplicate spellings are combined without changing the first spelling, and the server still enforces 20 tags with at most 60 characters each.

### S-05 Document Record (not drawn on your sheets)
```
+-- MAFAR-END-2026-00042 -----------------------------[ print QR label ]-+
| Status: Pending · Priority: Urgent · Due: 2026-05-01 (! 3 days)        |
| Subject, Description, Classification, Tags                             |
| Sender -> Recipients, each with its own action state                   |
| -- Attachments (scanned pages) -- [1] [2] [3]                          |
| -- Routing history (append-only) --                                    |
|  2026-04-22 09:14  Record Officer   Logged                             |
|  2026-04-22 10:02  Record Officer   Routed to Provincial Office        |
|  2026-04-25 14:40  Prov. Head       Endorsed to Director               |
| -- Actions (role gated) --                                             |
| [ Endorse ][ Approve ][ Disapprove ][ Return ][ Release ]              |
+------------------------------------------------------------------------+
```

The tracking panel starts with the next workflow step and the last recorded activity time. Office responses show separate counts for unanswered action copies, completed responses, and information copies. The newest 3 timeline entries stay visible; Earlier activity expands the remaining entries. Progress reflects recorded milestones: direct archiving does not mark Released as done, and cancellation before routing does not imply an office review or Director decision. The progress list becomes vertical when its panel is narrow. Withdrawn records retain their history without requesting further office responses.

Details are grouped into origin and registration, document dates, and description. The registration timestamp includes Manila time. Tags link to the filtered document list. Attachments show the file count, combined size, readable file types, and individual sizes. Preview opens one PDF or image at a time; Close preview returns focus to its Preview button when opened from the list. Open in new tab uses the same protected file endpoint. Empty descriptions and attachment lists show explicit messages.

### S-09 Reports

The received-date range applies to the overview, selected log, and exports. The overview states its active dates and covers all document types within the user's scope. Outcome, document type, sender office, and month breakdowns form a two-column layout when space permits. The document log groups code, subject, type, and priority; received and letter dates share a column. Sender office, due date, and status remain visible. Office workload retains its separate measures, including zero counts. Narrow panels use cards. CSV and Excel retain the existing export columns, while print uses the grouped table with repeating headers.

---

## 7. Key flows
**F-1 Register a document.** S-00, S-02, S-03 attach, S-04 fill, Save, S-05. One transaction allocates the code, inserts the row and writes the files, so an abandoned form uploads nothing. Notification to each recipient office, audit row written.

**F-2 Approve or disapprove.** Bell (S-13) or S-06, then S-05. Approve or Disapprove with a mandatory reason on disapproval. Status rolls up to the chart bucket, audit row written, originator notified.

**F-3 Find a document.** S-02 search box: subject, code, sender, tag, date range, custom. Result, then S-05.

**F-4 QR lookup, the defense demo.** Three paths resolve to the same record screen: a 2D imager in keyboard-wedge mode types the code or record URL with Enter into `#global-search`, the in-app **Scan QR** camera/photo dialog decodes a label, or a phone camera scans a printed URL label (`<origin>/#/documents/<code>?preview=1`) and opens it after sign-in. **Auto-navigate only when the input resolves through `extractDocumentCode` to a complete match** for `^MAFAR-[A-Z]{2,4}-\d{4}-\d{5}$`, opening `S-05` with its first attachment preview expanded when files exist. One match opens the record, several open a filtered list, none shows a not-registered message and logs the attempt.

A keystroke-cadence heuristic was rejected in v1.1: fast typists trip it, and scanners configured with inter-character delays never fire it. The shared `extractDocumentCode` test in `src/shared/grammar.ts` is deterministic, and it degrades well. Someone typing "MAF" matches nothing and gets ordinary search results. A foreign QR code, a business card URL or a parcel label, fails the grammar and is treated as text (or rejected inside the camera dialog). That regular expression is one shared constant in `src/shared/grammar.ts`, read by the generator, by the server's answer to a scan, and by the client's navigation decision, so the three cannot disagree. The input is folded to upper case before the test; the pattern itself is never loosened.

**Scanning grants navigation only. It never changes a status.** Even when a QR carries a record URL, opening it requires an authenticated session and passes the same office-scope check, so no unauthenticated camera can read or alter a government document.

**F-5 Overdue alert.** In-process interval sweep selects documents whose bucket is still Pending and whose due date has passed **in Asia/Manila**, then notifies every active user of the holder office. Role-targeted escalation to Head and Director was cut in v1.1: it needed a parent-office hierarchy that no one had specified, and its day thresholds were unconfirmed (Q-3). Overdue items stay visible on the dashboard, which applies pressure without inventing an org chart. The sweep is idempotent and runs in one app instance only.

---

## 8. Your annotations, preserved
| On the sheet | Reading | Disposition |
|---|---|---|
| "Basicon Machine", left edge | **Barcode Machine**, the scanning device | S-03 and S-08. Settled as a USB keyboard-wedge 2D imager (Q-7 closed 2026-10-18) |
| "pagka-scan ug document, maga-ayog detalye" | After scanning, the details form follows | Kept: S-03 then S-04 |
| "Mga unsa?" beside Classification | "What are these?", the list is undecided | Split into **Type** and **Classification**. SRS §9 |
| "report 2, Completed" in a circle | A finished report | S-09, second report |
| "budget / travel / financial report, pen" | Still to be drawn | S-09, these are the COA docs tab |
| "1st Endorsements" and "2nd COA" circles | Endorsement stages | Statuses in §4. Confirm the numbering with the agency (Q-2) |
| "Mga docs: In-coming, Delivery, Contract" | Document categories | Type list, SRS §9 |
| "PMMO date, per year municipal officer" | **unclear** | Q-9 |
| "Manangaoj" sample subject | **unclear**, sample data only | Replace with a real sample before the demo |

---

## 9. Assumptions
- **[A1]** Office-scoped visibility for Municipal and Provincial officers; global for Record Officer, IT Personnel and Director.
- **[A2]** Login is username and password. Your BTA system uses RFID taps, which do not carry to a web app. QR identifies documents, not people.
- **[A3]** Alert delivery is in-app. E-mail waits on an agency mail host (Q-4).
- **[A4]** Updated from Q-7: both a USB keyboard-wedge 2D imager (with Enter suffix) and camera/phone scanning are supported. Printed QR labels encode the authenticated record URL (`<origin>/#/documents/<code>`, or the bare code when no origin is resolved), and the in-app **Scan QR** dialog reads both URL and bare-code labels via live camera (`https:`/`localhost`) or photo upload.
- **[A9]** A holder office is normally acted on by one person, so notifying every active user of that office is acceptable. This is an assumption about the agency, not a fact. If a municipal office has several staff and they report duplicate alerts, add a designated focal-person column then.

## 10. Cut from this version
Public unauthenticated QR verify page, saved named views, bulk operations, maintenance mode, notification preference screen, **role-targeted overdue escalation**, **Filipino morphological stemming and the trigram index**, and **the staging folder with its orphan sweep**. Each returns only when a real user or a real agency rule asks for it.
