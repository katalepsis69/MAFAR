# DEVELOPMENT OF THE MAFAR DOCUMENT MANAGEMENT SYSTEM WITH QR CODE

*Title wording follows Thesis Writing Form 1 as approved on 09/12/2026. Confirm the exact registered string against the form before printing.*

Republic of the Philippines
COTABATO STATE UNIVERSITY
COLLEGE OF ENGINEERING, TECHNOLOGY AND COMPUTING
BS COMPUTER SCIENCE

Thesis Proposal Manuscript (Chapters 1 to 3)

---

## CHAPTER 1: INTRODUCTION

### 1.1 Project Context

An endorsement letter that leaves a municipal office in Maguindanao del Norte and arrives at a provincial office three weeks later is not lost. It is sitting in a folder, in a queue, behind four other folders, and nobody between the two desks can say where. The ministry office that issued it knows only that no reply came. This is the condition the proponents observed in the offices of the Ministry of Agriculture, Fisheries, and Agrarian Reform, and it is the condition the logbook was never designed to describe.

The paper system in use is not absent or careless. A records officer writes each incoming document into a logbook, assigns a number by hand, files the page, and passes it to an office. What the paper cannot do is answer the two questions that actually get asked. The first is where the document is now, which requires a phone call to whichever office might be holding it. The second is how many are still owed, which requires someone to read the book. A third problem is quieter and becomes expensive later: when a Commission on Audit reviewer asks for the budget report that was endorsed in the second quarter of a given year, the answer depends on whether the person with the key to the cabinet is present.

The cost of the alternative has fallen enough to make this worth building. A single process on a modest host, an embedded database that is one file rather than a service, and a browser that every office already has together replace the logbook without adding anything for the agency to install per workstation. A two-dimensional code reader that costs less than a printer and behaves like a keyboard puts a document's own identifier into a search field in under a second, which is what makes the physical folder and the electronic record the same object rather than two things that have to be reconciled by hand.

This study is situated in that gap. It responds to the panel-approved title and to the six roles named on the approved form, and it is scoped to document control: registration, routing, approval, retrieval, notification, and reporting. It does not attempt payroll, inventory, project accounting, or case management, which are separate systems with separate owners.

### 1.2 Purpose and Description

#### 1.2.1 Purpose

The proponents set out to build a web-based Document Management System with QR Code for the Ministry of Agriculture, Fisheries, and Agrarian Reform, replacing physical logbook routing with a role-scoped electronic record. In that record every document carries a generated identifier and a visible holder, its approval chain is auditable without a second register being kept for the purpose, and one search field reaches it at municipal, provincial, and ministry level.

#### 1.2.2 Description

The proponents built a three-tier web application on TypeScript running on the Bun runtime, using Hono for the HTTP layer and SQLite in write-ahead logging mode for persistence, with a React single-page client served through Vite and styled with Tailwind CSS. One deployable process holds the routes, the workflow policy, and the alert sweep. There is no database server to install, start, or repair during a demonstration.

The application serves six authenticated roles drawn from the approved form:

1. **Record Officer (R1):** Registers documents, allocates codes, routes to holder offices, releases, closes, archives, and cancels. This is the high-volume path and it is designed to be completed without a mouse.
2. **IT Personnel (R2):** Maintains accounts, offices, document types and prefixes, sequences, and snapshots. Reads the audit trail.
3. **Admin-Finance Officer (R3):** Works the COA document set, meaning budget, travel, and financial reports and contracts of service, which are the types retained for Commission on Audit review.
4. **MAFAR Municipal Officer (R4):** Receives and acts at municipal level, seeing only documents addressed to, raised by, or acted on by the own office.
5. **Head of Provincial Office (R5):** Endorses upward, returns with remarks, or elevates for approval.
6. **Director of MAFAR (R6):** Approves or disapproves finally and reads the dashboard and the reports.

Functionally the system groups into five areas. Registration captures the scanned pages first and the metadata second, in the order the hand-drawn sheets specified, and it writes the code, the row, the recipient offices, the tags, and the files in a single transaction. Routing applies a transition matrix that names, for every status, which role may move it where and what input is required. Retrieval offers one search field that serves both a keyword query and a scanned code. Notification alerts the office that owes action, and again when a due date passes in Philippine time. Reporting plots approved, disapproved, and pending counts and exports the underlying tables.

The interface comprises the screens numbered S-00 through S-14 in the companion screen-flow document, the persistent shell among them, so that the specification, this manuscript, and the demonstration script all point at the same object.

### 1.3 Statement of the Problem

Physical routing between three administrative levels fails in specific, observable ways. The proponents address the following problems.

1. **Unanswerable custody:** How can an agency determine which office currently owes action on a given document when the logbook records only where it was sent?
2. **Manual identifiers:** How can document numbers be allocated without duplication when several officers register simultaneously and the number is written by hand?
3. **Undifferentiated visibility:** How can municipal and provincial officers be prevented from reading another office's records while a director, an IT officer, and a records officer retain the whole view, when the same query path serves all of them?
4. **Retrieval against accumulation:** How can a records office find a document by subject, sender, recipient, tag, or date range within two seconds once the archive reaches tens of thousands of items?
5. **Silent deadlines and absent evidence:** How can the office that owes action be alerted before a due date passes, and how can the resulting approval history be reproduced later in a form an auditor will accept?

### 1.4 Objectives

#### 1.4.1 General Objective

Taken as a whole, the study delivers a web-based Document Management System with QR Code for MAFAR, providing role-based access, automatic document numbering, QR identification, routing and approval with deadline alerts, tag and keyword retrieval, and a graphical representation of approved, disapproved, and pending documents.

#### 1.4.2 Specific Objectives

Specifically, the study aims to:

1. Implement authentication for the six approved roles with server-side authorisation on every route, so that hiding a control is never the mechanism of access control (MR-1).
2. Present a dashboard that leads with the acting user's own overdue and pending queue, and a graphical representation of the three rollup buckets by office, by document type, and by month within a chosen period (MR-2, MR-3).
3. Generate in-app notifications for pending approvals and approaching deadlines, computed in Asia/Manila, and deliver status changes to the originating officer (MR-4).
4. Allocate each document code by a single atomic statement per type per year, render it as a QR label, and resolve a scanned label to its record in one step without altering it (MR-5).
5. Accept registration of a document with scanned attachments, and retrieve it by tag, keyword, date range, or a combination of filters, within the stated performance budget (MR-6).
6. Maintain offices, document types, prefixes, and sequences, and keep an append-only audit trail that no role can edit or delete (MR-1, MR-6).
7. Evaluate the built system against a published software quality model and report the measured result rather than an assertion.

### 1.5 Scope and Limitation

#### 1.5.1 Scope

The study covers document control for MAFAR offices at municipal, provincial, and ministry level: registration of incoming and outgoing correspondence with scanned images, automatic numbering, QR labelling and scanning, role-based routing and approval, deadline and status alerts, tag and keyword search, tabular and graphical reporting with export, account and reference-data administration, and an audit trail. The deliverable is a hosted web application with a single deployable process, an attached storage folder, and the documentation set required by the panel.

Six roles, ten document statuses, three rollup buckets, and the five list views, the four committed dashboard tabs plus the outgoing view the wireframes number S-07, are fixed for this study. The specification lists sixteen candidate document types, of which four carry the COA flag, and the database migration seeds nine of them pending confirmation of the agency's actual registry.

#### 1.5.2 Limitations

The system does not provide digital signatures, optical character recognition of attachment contents, offline capture with later promotion, short-message or electronic-mail delivery, a public verification page, or a mobile application. Camera-based decoding of a QR symbol is excluded because the input device is a USB two-dimensional imager in keyboard-wedge mode, which types into the focused field; no device driver is written and no phone path exists. Role-targeted escalation of overdue documents to a provincial head and then to a director was removed from the earlier design because it required a parent-office hierarchy that the agency has not specified. Runtime-configurable permissions are excluded: six fixed roles are named on the approved form, and a four-table authorisation model would be configuration for a value that does not change.

Fifteen open decisions remain the agency's to close, among them the authoritative document-type registry, the confirmation of the visibility rule stated as an assumption, the label stock dimensions, and where the system will actually run and who terminates its encryption. These are recorded in the specification with the effect each one has, and the implementation carries a conservative choice for each so that none of them blocks the build.

Two figures used in the performance argument are assumptions rather than measurements, and the proponents state them as such rather than letting them read as findings. The shared link speed of roughly 1.6 megabits per second, on which the payload budget rests, was not verified on site, and a slower link would change the first-paint time although not the interface. The average attachment size used in the disk estimate is a guess the agency has not yet replaced with its own figure, so the storage projection is arithmetic on an unconfirmed input and may be wrong by a wide margin. Neither was tested on agency hardware either, since the scanner and the label stock had not been procured at the time of writing.

### 1.6 Significance of the Study

**To the records and section staff.** The officer who registers a document no longer writes an identifier that another officer may later duplicate, and no longer keeps a paper copy of a routing decision in memory. Registration is completable from the keyboard, which is the difference between a system used and a system worked around.

**To municipal and provincial officers.** An officer sees the documents that office owes, and nothing else. The visibility rule is enforced where a request is answered rather than where a menu is drawn, so a shared workstation in a small office does not become a disclosure.

**To the Director and the ministry.** The approval chain is visible as data. A disapproval cannot be recorded without a reason, and the reason is stored with the actor, the role held at that moment, and the time.

**To the administrative and finance function.** The documents that a Commission on Audit reviewer asks for are the ones flagged at registration, not the ones someone remembers to search for. A report can be printed or exported with the same numbers the screen shows.

**To the agency.** The system produces, as a by-product of ordinary use, an evidence trail that answers who moved what and when without anyone maintaining a second record for that purpose.

**To future researchers.** The proponents kept in the repository the scripts that produced every measured figure in this manuscript, so a later study can re-run them against a different host instead of trusting them, and the recorded trade-offs state what was deliberately not built and the condition that would justify building it.

### 1.7 Definition of Terms

The following terms are defined as used in this study, operationally rather than by dictionary.

**Append-only audit trail.** A record of events to which no update or delete path is exposed by the application, written with the session identifier, actor, role at the time, entity, action, and the values before and after.

**COA document.** A document whose type is flagged as retained for Commission on Audit review, namely budget, travel, and financial reports and contracts of service. The flag, not a search term, populates the COA view.

**Document.** One item of official correspondence carrying one generated code, one subject, and one lifecycle.

**Document code.** The system-generated identifier matching the grammar MAFAR, a two to four letter type prefix, a four-digit year, and a five-digit sequence, for example MAFAR-END-2026-00042. It is never typed by a user and never reused after withdrawal.

**Endorsement.** The act of forwarding a document to a higher office for decision, which records the acting office as having done its part without ending the obligation of the receiving office.

**Holder.** The office currently obligated to act, expressed as a recipient row whose action state is not terminal. A holder is never a person.

**Keyboard wedge.** A scanning device that presents itself to the computer as a keyboard and emits the decoded text followed by Enter, so that the application receives characters and never addresses hardware.

**Rollup bucket.** One of the three chart states, approved, disapproved, or pending, mapped from each of the ten statuses by a column on the status row rather than by scattered conditionals.

**Scoped visibility.** The rule that municipal and provincial officers see only documents addressed to, raised by, or acted on by their own office, while the records officer, IT personnel, and the director see all.

**Session.** A random token held by the browser in an HttpOnly cookie, stored on the server only as its SHA-256 hash, validated against live account state on every request, and expired after fifteen idle minutes.

**Two-dimensional imager.** A barcode reader able to decode a QR symbol, as distinct from a one-dimensional reader, which cannot read one at all.

---

## CHAPTER II: REVIEW OF RELATED LITERATURE AND STUDIES

### 2.1 Conceptual Literature

#### 2.1.1 Electronic Records Management in the Public Sector

A review of electronic records management systems conducted by John et al. (2026) found that research in the field is concentrated in public-sector institutions, and that the recurring determinants of success are administrative rather than technical: defined retention schedules, assigned responsibility for disposition, and the integration of the register into the workflow that produces the record. The distinction that matters for this study is between a document repository, which stores files, and a records system, which knows who owes action on a document and for how long it must be kept.

Philippine practice supplies the second half of that requirement. Republic Act No. 9470 (2007) places public records under the General Records Disposition Schedule issued by the National Archives of the Philippines, which prescribes retention periods common to all agencies. A system that hard-deletes a document therefore conflicts with an obligation the agency already carries, which is why the design under review forbids deletion outright: withdrawal sets a flag with a mandatory reason, the code is permanently retired because it may already be printed on a physical label, and the withdrawn record remains readable to IT personnel and the Director.

#### 2.1.2 Document Routing and Workflow Control

The control-flow patterns collected by Russell et al. (2016) describe the recurring shapes of process movement, among them sequential routing, optional steps, and the termination of an instance. The relevant lesson for a correspondence system is the one those patterns make explicit: a transition is not a field update but a change of state with an owner, a precondition, and an effect. Where that distinction is ignored, a status column becomes writable from any screen that can reach it.

The design consequence adopted here is that the permitted transitions are held as data in one module, twelve rows naming the from-state, the to-state, the roles allowed to make the move, and the input required, and that nothing outside that module decides whether an action is legal. The same module answers a second question at the moment a screen is drawn, namely which controls this user should be offered, so the interface cannot present a button the server would refuse.

#### 2.1.3 QR Identification and Keyboard-Wedge Capture

ISO/IEC 18004:2024 is the published specification for the QR Code symbol: how data is encoded into one, how large the resulting mark may be, and how much of it can be damaged before it stops reading. That the specification is public is what allows a label generated here to be read by any conforming device rather than only by the system that printed it. The payload question is a design choice rather than a standard: a label may encode a uniform resource locator, which any phone camera can act on, or an identifier, which only the issuing system can resolve. The second option was selected deliberately, because encoding a locator publishes the host to anyone who reads a label on a desk and turns a scanning requirement into an exposure.

Acedo et al. (2025) reached the same operational conclusion from the records side. Their system gives each document a code that no two documents share, so the state of a letter is looked up rather than chased down, and the gain they report is in transcription: the number that used to be typed by hand is read off the page instead. Suethanuwong and Sukkasame (2023) use a QR code inside an access-control device at a Thai university, but for enrolment rather than for entry: the symbol carries the identifier of a card, the system resolves it against a user record, and what opens the turnstile is the card together with a face match. The code names a thing and grants nothing on its own. The same status attaches to a document label here, which is why scanning one can never authorise a change.

The capture device itself is treated as an input peripheral. A keyboard-wedge imager emits decoded characters followed by a terminator, so the application reads text from a focused field and never communicates with hardware. The design decision that follows is the one that determines whether the feature works in a real office: navigation is triggered only when the complete input matches the code grammar and Enter terminates it. A keystroke-cadence heuristic, which infers a scanner from typing speed, was rejected because fast human typists trip it and imagers configured with an inter-character delay never fire it.

#### 2.1.4 Access Control and Evidentiary Integrity

The role-based access control model formalised by Sandhu et al. (1996) associates permissions with roles rather than with individuals, and makes the role the unit of policy. That is the structure this study uses, with one deliberate reduction: the six roles are fixed by the approved form, so permissions are expressed as a constrained column value plus the transition matrix, not as a runtime-configurable relation. The trade-off is recorded rather than hidden, and the upgrade path if the agency later demands custom roles is the same matrix plus three tables.

Republic Act No. 10173 (2012) requires that personal information in an information system be protected by reasonable and appropriate measures, and it makes the entity that decides the purpose of processing accountable for them. In a correspondence system the personal data are the names of officers and the content of letters, and the measures adopted are least-privilege scoping, opaque storage names served only through an authorising endpoint, and a session that re-reads live account state on every request so that a deactivated officer's existing tab stops working immediately.

An audit trail is only evidence if it cannot be quietly rewritten. Two properties carry that here: the application exposes no update or delete path for audit rows, and the session identifier stored in each row is the same SHA-256 hash the session table uses rather than the raw cookie token, because a raw token in a table readable by IT personnel would be a reusable credential.

#### 2.1.5 Retrieval at Scale and Quality Evaluation

The inverted index, which maps each term to the documents containing it, is the structure that makes keyword search independent of collection size, and Zobel and Moffat (2006) survey its construction, its compression, and its behaviour under phrase and proximity queries. The survey is twenty years old and is cited as the standard reference on the structure rather than as current research: the index SQLite builds is that structure, so the older source describes what the tool implements. Their analysis frames the decision taken here: an embedded full-text index maintained by database triggers is sufficient at the volumes a records office accumulates, and an external search service becomes justified only when a measured latency target is missed, not when the collection reaches some round number.

ISO/IEC 25010:2023 supplies the product quality model against which the built system is evaluated, covering functional suitability, performance efficiency, compatibility, usability, reliability, security, maintainability, and portability. Its use here is concrete rather than nominal: each characteristic is answered by an artefact the project already produces, and where no artefact exists yet the gap is named in Section 3.1E rather than scored anyway.

### 2.2 Local Literature

#### 2.2.1 Web-Based Document Management in a Philippine City Office

Nagrama et al. (2024) built a web-based document management system for an office in Pagadian City, Zamboanga del Sur, replacing that office's paper-based document management with a web-based electronic system. Of the local work reviewed, it is the closest match to a municipal records office, and it is used here as the baseline for what digitisation on its own does and does not achieve.

#### 2.2.2 Document Routing in a Philippine Government Agency

Wong (2025) developed an integrated system for document routing, Freedom of Information requests, and data security for the Philippine Reclamation Authority, and evaluated it with ISO/IEC 25010 questionnaires. The reported turnaround for processed documents fell from 47.83 to 30.81 hours. This study is the closest precedent available in three respects: it is a Philippine government agency, its primary object is routing rather than storage, and it demonstrates the evaluation design that this manuscript adopts, namely a quality-model instrument applied to the delivered system with before-and-after measurement.

#### 2.2.3 QR Identification and Route Recording in Philippine Institutions

Acedo et al. (2025) built a web-based document tracking system for Catanduanes State University with QR-code technology, reporting that the code removes transcription error and that a requester can see what has gone out and what has come in without asking the desk that sent it. Forca et al. (2026) developed a Document Route Recording System to address the same custody gap across departments in Philippine universities. Both confirm that the routing problem in Philippine institutions is documented rather than hypothetical, and both stop short of the two features this study adds: an enforceable multi-level approval chain with role-gated transitions, and per-office visibility enforced inside the query.

### 2.3 Foreign Literature

#### 2.3.1 Physical Document Tracking with Tagged Identifiers

Zainal Abidin et al. (2019) enhanced physical document management using near-field communication tags with verification for security and privacy, achieving real-time monitoring of a document's physical location. Their work isolates the distinction this study depends on: the identifier locates the record, while authority to change it is decided separately. It also supplies the counterfactual, since a tag that can be read by anyone is a locator, not a credential.

#### 2.3.2 Government Web Systems in the Region

Assyifaurrohmah et al. (2025) developed a web-based attendance system for government agencies at an Indonesian ministry, reporting that the operational value came from validation and history rather than from novelty of technology. Intal et al. (2026) designed a web-based management system for trucking logistics using a design-thinking approach and evaluated it for functional suitability, which is the same methodological shape as the Philippine study by Wong (2025) and supports the choice of a structured instrument over an opinion survey.

### 2.4 Synthesis and Comparative Analysis

The proponents read the reviewed work as converging on three findings and diverging on one. It converges first on the diagnosis: paper or spreadsheet registers fail at custody visibility and transcription accuracy rather than at storage capacity. It converges second on the mechanism: a generated identifier, scanned rather than typed, is what closes the gap between the physical folder and the electronic record. It converges third on the evaluation: Philippine agency systems have been accepted after assessment against ISO/IEC 25010 with measured before-and-after figures.

They diverge on what happens after a document is found. The tracking studies stop at status visibility, the repository studies stop at retrieval, and the tagged-identifier study stops at location. None of the reviewed systems enforces, in the server, both a role-gated approval chain and a per-office visibility predicate applied to aggregate reports as well as to lists. That is the gap this study occupies, and it is the reason the two mechanisms are described in Chapter 3 with their measured cost.

| Dimension | Physical logbook and folder | Shared drive or file server | Commercial electronic document management | Reviewed Philippine systems | Proposed MAFAR system |
|---|---|---|---|---|---|
| Custody of a document | Not recorded after dispatch | Not modelled | Recorded | Recorded | Recorded per recipient office, with an action state per holder |
| Identifier | Handwritten, reusable, error-prone | Filename | Generated | Generated and QR-labelled | Generated per type per year by one atomic statement, never reused |
| Approval chain | Not modelled | Not modelled | Configurable | Status tracking only | Twelve-row transition matrix enforced on the server |
| Row-level visibility | None | Folder permissions | Role policies | Rarely scoped per office | One predicate applied to every list, search, and report |
| Retrieval | Manual reading of the book | Filename search | Full-text search | Keyword search | Full-text index kept current by triggers, measured at 0.1 ms p95 |
| Deadline awareness | Personal memory | None | Workflow timers | Status alerts | Bounded sweep computed in Asia/Manila, idempotent |
| Evidentiary trail | The book itself, alterable | Modification timestamps | Audit module | Not reported | Append-only, hashed session reference, indefinite retention |
| Hosting burden | None | File service | Application server plus database server | Server plus database | One process plus one database file |

---

## CHAPTER III: TECHNICALITY OF THE PROJECT

### 3.1 Technicality of the Project

#### A. Type of System

The proponents designed the MAFAR Document Management System as a web-based, three-tier, multi-user application for document control across three administrative levels. It is a transactional system rather than a repository: every write is a state transition with an authorised actor, and every read is filtered by the office the session belongs to. Six authenticated roles share one interface whose controls differ by role, and one unauthenticated path exists only to sign in.

#### B. System Architecture

The proponents made the architecture deliberately shallow, because the number of moving parts is the operational risk in an agency that has no dedicated database administrator. A single Bun process serves the built client, the thirty-one HTTP endpoints, the authorisation decisions, and the alert sweep. It reads and writes one SQLite file opened in write-ahead logging mode with a busy timeout, and it stores attachment bytes in a folder outside the web root. Figure 1 shows the arrangement.

[[FIGURE 1 HERE]]

A request enters at the routes, is authorised there, and then either reads through the scope function or writes through the policy matrix. The sweep is the one component that writes notification rows on its own, with no user request behind it. In development Vite proxies the API path to this same process, and the decision about who terminates HTTPS remains the open question recorded as Q-14.

Three properties follow from this shape and are the reason it was chosen over a conventional application server with a database service.

**One process, one file.** There is no database service to install, start, configure, or fail. Recovery is the copy of one file plus the attachment folder, and the snapshot is taken online with a statement that produces a consistent copy while writes continue.

**Authorisation before data.** Every route resolves the session, re-reads the account's active and lock state, and only then reaches data. The scope predicate that decides which documents a user may see is built in exactly one function, and every read of documents starts from it, including the aggregate reports, so a count cannot be wider than the rows the caller is permitted to list.

**Policy as data.** The transition matrix lives in one module and is read twice: by the route that applies a transition, and by the endpoint that tells the client which controls to draw. A button the server would refuse is therefore never rendered, which is the difference between an interface that respects the rules and an interface that merely agrees with them today.

The client is one JavaScript bundle with no route splitting, which is a decision about the network rather than about code organisation. A municipal office is assumed to have a shared connection in the order of 1.6 megabits per second, and the payload was measured against that assumption: 109.6 kilobytes gzipped for the first paint of the whole application, which is 0.55 seconds on the worst assumed link.

#### C. Technical Components

| Component | Technology and version | Operational role |
|---|---|---|
| Runtime and server | Bun 1.4.2 with `Bun.serve` | One process; the port bind is also the single-instance guard for the alert sweep |
| HTTP framework | Hono 4.13 | Routing, secure headers, cross-origin request-forgery protection, middleware |
| Persistence | `bun:sqlite`, SQLite 3.53, write-ahead logging | Fourteen tables plus one external-content full-text index, applied by one numbered migration |
| Validation | Zod 4 | Parses every request body and query at the boundary, with length caps |
| Client | React 19 with Vite 8, Tailwind CSS 4, shadcn primitives | Single-page interface, hash routing, one bundle |
| Code generation and scanning | `qrcode`, `jsqr` | `qrcode` renders the document QR PNG and printable label; `jsqr` is lazy-loaded only when the in-app camera scanner opens and the browser lacks `BarcodeDetector` |
| Password storage | `Bun.password`, argon2id | Hash on write, verify on login; plaintext is never stored or logged |
| Session | Random 32-byte token, SHA-256 row key, HttpOnly SameSite=Strict cookie | Idle expiry after fifteen minutes, lockout after five failures |
| Static analysis | TypeScript 6 in strict mode for the server, oxlint | Type check across three project configurations plus lint |
| Test harness | `bun:test` | Fifty-six tests over four files against the real schema and the real routes |

The proponents declared eight runtime dependencies and no others: `hono`, `zod`, `qrcode`, `jsqr` (lazy-loaded on scanner open), `react`, `react-dom`, `cn`, and `tw-animate-css`. Everything else is either standard library or a development-time tool. The exclusion of an object-relational mapper, an authentication library, a client state manager, and a charting library is recorded in the specification with the condition that would justify each one.

#### D. Verification and Quality Assurance Results

The proponents split verification between automated tests that exercise the delivered routes and measurements that produce the figures quoted in this manuscript. Both are reproducible from the repository, and both were re-run on the machine used for the demonstration rather than carried forward from an earlier pass.

| Test module | Tests | Verification objective |
|---|---|---|
| `app.test.ts` | 6 | Migration applies; write-ahead logging and foreign keys are on; the full-text index stays current through insert and update; health and unauthenticated paths answer correctly |
| `documents.test.ts` | 14 | Registration end to end, the date-order refusal, content sniffing and the 20 MB limit, the abandoned-save rule leaving no file on disk, office and attachment scope including a stranger office seeing zero rows, dashboard aggregates, combined search, and a routed recipient reaching the index |
| `workflow.test.ts` | 24 | Every permitted transition and every refusal in the matrix, audit and routing-log agreement, overdue alerts and their idempotency, the poll route not extending the session, report scope and period, CSV formula guarding, QR and label output, withdrawal, and metadata editing with its refusals |
| `audit.test.ts` | 12 | Login and logout rows with success state, lockout, the audit trail holding no raw token, forwarded address ignored unless a proxy is declared, idle expiry, deactivation mid-session, office rename repairing search text, closed-office refusals, code grammar, and the session cookie flags |

The suite runs 56 tests with 289 assertions in 5.7 to 9.2 seconds, with no failures, and it drives the real schema and the real HTTP routes rather than mocks, so a test that passes corresponds to behaviour a panel can reproduce by hand. Static analysis reports no errors. The build type-checks three project configurations, one of which is strict, and produces one JavaScript chunk of 102.0 kilobytes gzipped and one stylesheet of 7.5, a first paint of 109.6 kilobytes against a stated ceiling of 250.

Performance figures come from six probe scripts kept with the source. The measurements that changed a design decision are these. Four, twelve, and thirty separate processes each registering 250 documents against one write-ahead-logging database produced 3,000 rows with zero duplicate codes, zero missing sequences, and audit and index row counts equal to the document count, at between 3,603 and 4,749 registrations per second, rising to 7,518 when the transaction opens in immediate mode, which is why the specification names that mode. At 500,000 documents, every keyword, tag, date-range, and substring path measured 0.1 milliseconds at the ninety-fifth percentile against a 2,000 millisecond budget, which retired the planned trigger for adopting an external search engine. Two queries did scale linearly and both were corrected rather than indexed around: the office worklist measured 70.2 milliseconds at 500,000 rows and 0.1 milliseconds once a queue index existed, although the index the probe measured assumed holder office, bucket, and due date on one row, which the normalised schema does not have, so the shipped form indexes the recipient queue and the due date separately and leaves a residual sort bounded by one office's open worklist rather than by the archive; and the overdue sweep, which had been returning all 125,001 pending candidates in 460 milliseconds on every tick, was bounded to the rows crossing a date boundary since the last run. The dashboard count was left as a live query at 22.0 milliseconds because a maintained counter table, although measured faster, would contradict the requirement that report figures be reproducible from evidence.

#### E. Quality Evaluation Against ISO/IEC 25010

The objective stated in §1.4.2 is to evaluate the built system against a published quality model and report the measured result. That model has eight characteristics. Each is answered below by something that exists in this repository, and the two that are not yet answered say so instead of being scored on assertion.

| Characteristic | Artefact in this build | Result or status |
|---|---|---|
| Functional suitability | The test suite and the traceability table in the specification | 56 tests across four files covering the requirement modules of §4; every committed minimum requirement has a screen that demonstrates it |
| Performance efficiency | The probe scripts re-run on this machine | Keyword search at 0.1 ms p95 over 500,000 documents against a 2,000 ms budget; dashboard count 22.0 ms; first-paint payload 109.6 kB gzipped |
| Reliability | The transaction boundaries and the snapshot endpoint | Registration is one transaction, a refused save leaves no file, snapshots are taken online and a restored file was opened and checked |
| Security | The guards, the scope function, and the audit tests | Role checked on every route before data, argon2id hashing, hashed session key, one office predicate, no raw token in the trail, uploads sniffed by content |
| Maintainability | The build configuration and the dependency list | Seven runtime dependencies, one migration, strict typing on the server, no lint errors, workflow policy held as data |
| Portability | The hand-over paths in the specification | One process plus one database file plus one folder; the compiled-binary path is documented and has not been re-run for this manuscript |
| Compatibility | The layout breakpoints only | Verified at 1280 px and 768 px; the model asks for cross-browser and cross-device confirmation, which has not been run on agency machines |
| Usability | The interface states and the keyboard path | Every data view renders empty, loading, and error states and registration is completable without a mouse; the questionnaire with real agency respondents is outstanding and belongs to the final evaluation, not to this proposal |

Stating the last two as outstanding is the point of the exercise. A quality model scored entirely in the affirmative is not an evaluation, and the panel is entitled to ask which characteristic was never actually tested.

### 3.2 Details of Technology to be Used

Section 3.1C states what each component does. This table answers the other question, which is what the alternative was and what would make the choice wrong. Every exclusion named here is recorded in the specification with the condition that reopens it, so the decision is dated rather than permanent.

| Technology | Chosen over | The condition that would change the answer |
|---|---|---|
| TypeScript on Bun | Node with a separate database service, or a Next.js server-rendered framework | Never for this project: a Node server plus an external database breaks the single-file hand-over in §6.5 |
| Hono | A larger framework with the same middleware needs | A requirement Hono's router cannot express, which none of the thirty-one endpoints needed |
| SQLite in write-ahead logging | A client-server database such as PostgreSQL or MySQL | More than one host writing to the same archive, which the agency has not asked for and Q-12 does not describe |
| No object-relational mapper | A query builder or ORM with codegen | Migrations or row mapping costing more than the raw prepared statements they would replace |
| SQLite FTS5, external content | An external search service | A measured latency target being missed. The earlier trigger of "around 500,000 documents" was withdrawn once 500,000 was measured and the index did not move |
| Zod | Hand-written checks at each route | A single boundary needing validation the schema language cannot state |
| React with Vite and Tailwind, shadcn primitives copied in | A full component suite or a server-rendered app | A screen complex enough to need routing state shared across views, which the hash router does not carry |
| Hand-rolled SVG charts | A charting library, which was in and then removed | A screen needing interactive drilldown, brushing, or zoom, and then per screen behind a dynamic import, not globally |
| `qrcode`, `jsqr`, keyboard-wedge imager, and URL QR payload | External native scanner SDK or public unauthenticated QR lookup | Requiring a dedicated imager only without phone fallback, or opening records without sign-in |
| Session table with `Bun.password` | An authentication library | Sign-in against an agency identity provider through OpenID Connect |
| In-process interval sweep | A cron package or the operating-system scheduler | A second application instance running, which would double-fire every alert |

### 3.3 How the Project Will Work

**Step 1: Sign-in and session.** A user submits a username and password. The stored argon2id hash is verified, the failure counter and lock state are cleared on success or incremented on failure, and five consecutive failures lock the account for fifteen minutes and answer 423. On success the server mints 32 random bytes, stores their SHA-256 hash as the session key, and sets an HttpOnly, SameSite=Strict cookie carrying the raw token. Every later request re-reads the account's active flag and lock state, so deactivation takes effect on the next request rather than when the cookie lapses. Idle expiry is decided from a server-side activity column, and the notification poll is deliberately excluded from the routes that refresh it, because a background poll would otherwise keep an abandoned tab alive forever. The cookie additionally carries the Secure attribute when the operator declares that encryption is terminated in front of the process.

**Step 2: Registration.** The record officer opens the create-file flow, which asks for the scanned pages first and the metadata second, in the order the hand-drawn sheets specified. Files are held in the browser and are uploaded only on save, inside the same transaction that allocates the code and inserts the row, so an abandoned form uploads nothing and leaves nothing on disk. Each file is checked against a 20 megabyte limit and against its own leading bytes, so a file that claims to be a PDF but is not is refused regardless of its name, and it is stored under a random hexadecimal name outside the web root. The code is composed from the chosen type's prefix, the year, and the next sequence value, allocated by a single update-and-return statement inside an immediate transaction. A received date earlier than the letter date is refused, naming both fields, because records offices produce that transposition constantly.

**Step 3: Routing and approval.** Registration with at least one recipient office moves the document from logged to pending and creates one recipient row per office. Every later move is decided by the transition matrix, shown in Figure 2: a provincial head endorses or returns, the director approves or disapproves, the record officer releases, closes, archives, or cancels. A disapproval or return without a written reason is refused with 422 before anything is written. Approval and disapproval close the pending obligations of the recipient offices, because the chain decision has been made.

[[FIGURE 2 HERE]]

The navy edges are the approval chain, written only by R1, R5 and R6 through the transition matrix. The grey edges are the moves that carry a mandatory reason, namely Disapprove, Return, and Cancel, each of which answers 422 until that reason is supplied. Closed is terminal, and nothing in the matrix leaves it. Archived sits in the approved band rather than the disapproved one because archiving is a retention state that leaves the rollup unchanged, which is the reading the specification settled in §4.4.1.

The mechanism the panel should be shown here is the separation of two facts. The document's status column records its position in the approval chain and is written only by the three roles the matrix names. Each recipient row carries its own action state and is written only by users of that office. A document addressed to four offices is therefore legitimately pending at two, endorsed at one, and closed at one, and the dashboard shows the chart from the first field and the personal worklist from the second. Deriving the overall status as the worst obligation across recipients was rejected, because it would let an unopened municipal copy overrule a director's decision.

**Step 4: QR scan to record.** Three scan paths resolve to the same record screen with its first attachment preview open (`?preview=1`). First, the shell's search field is focused on load, and a two-dimensional imager in keyboard-wedge mode types either the bare code or the record link and Enter into it. Second, the Scan QR dialog opens a live camera stream on secure origins (or a photo-capture fallback on plain HTTP) and decodes either payload shape using `BarcodeDetector` with a lazy-loaded `jsqr` fallback. Third, printed labels encode `<origin>/#/documents/<code>?preview=1` when a valid origin is resolved, so a phone camera opens the record route and attachment preview after sign-in. Figure 3 traces the outcomes through `extractDocumentCode`. If the input resolves to the grammar completely, the browser navigates straight to the record. If it matches the shape but no document carries it, the server answers not-found and writes a scan-of-unregistered-code audit row, which is the only way an unlabelled or unsynchronised physical document becomes visible in the record. If it matches nothing, a search input is treated as ordinary search text and a foreign QR code from a business card or unrelated link degrades to a keyword query (or shows a non-MAFAR notice in the camera dialog) rather than producing an error.

[[FIGURE 3 HERE]]

The grammar tested in the browser is the same object the generator uses, read from one shared module, and the input is folded to upper case before the test rather than the pattern being loosened to match either case.

No branch of that flow changes a status. Even with a URL-encoded label, the link carries navigation only and no authority: opening it still requires an authenticated session and passes office-scope checks before any metadata or attachment is returned.

**Step 5: Alerts.** An interval job in the same process selects documents whose rollup bucket is still pending and whose due date has passed or falls within the window since the last run, computing the boundary in Asia/Manila while storing every timestamp in coordinated universal time. It notifies every active user of the holder office, which rests on the assumption that a municipal office is normally acted on by one person at a time; if several staff are on duty the same alert may reach each of them, and the agency has not yet supplied the designated-focal-person rule that would avoid it. The sweep is idempotent, so a document cannot alert twice within the same day. Overdue items also stay visible on the dashboard, which supplies pressure without inventing an organisational hierarchy the agency has not specified.

**Step 6: Retrieval.** One search field answers both a keyword query and a complete code. Keywords go to the full-text index; a code-shaped input goes to the unique index. Sender and recipient names are denormalised into a text column so that a search for an office finds the documents it holds without a join. That denormalisation is the one place where the schema's elegance has a cost, and the proponents documented the cost rather than the benefit alone: the index is external-content, so its triggers republish the text column but cannot repair a stale value. Every write that changes a sender, a recipient, or a tag recomputes the column, and renaming an office recomputes it for every document that mentions the office. A missing recompute throws no error and leaves the document simply unfindable, which is why the behaviour is covered by a test rather than by a comment.

**Step 7: Reports and scope.** Four tabular reports and three breakdown panels are produced by the same scoped query with the same period, so a printed page cannot carry two answers to one question. The period and the office predicate reach the table, the export link, and every panel from one server function. Comma-separated export quotes a field that would otherwise open as a formula in a spreadsheet. The printable page is the screen itself, with navigation, filters, and controls removed and the header row repeating on each page.

**Step 8: Administration and evidence.** IT personnel create accounts, assign role and office, deactivate and restore, and maintain offices and document types including the code prefix and the COA flag. A closed office is refused as a sender, a recipient, an endorsement target, and the office of a new account, each with a message naming the field. Snapshots are taken online into a configured destination and the endpoint refuses when that destination is the folder holding the database. Every administrative change, login, transition, and file access appends one audit row carrying the hashed session reference, the actor's role at that moment, and the values before and after. Notification history is pruned at ninety days; the audit trail is not, because a prunable trail is not evidence.

### 3.4 Benefits of the System

#### 3.4.1 Records Officers

The officer stops being the system's memory. Codes are allocated without risk of collision, the routing decision is recorded at the moment it is made, and a document that has been endorsed is visibly the receiving office's responsibility rather than an open question.

#### 3.4.2 Municipal and Provincial Officers

Each office sees its own queue and nothing else, and the officer can see which of the documents in that queue are owed by the office as an institution rather than by a colleague. The visibility rule is enforced in the query, so a shared workstation does not become an unintended disclosure.

#### 3.4.3 The Director

The approval load becomes countable. A disapproval carries a reason because the system will not accept one without it, and the history of any single document can be reproduced row for row from the audit trail and matched against its routing log, which is what an answer to a complaint looks like.

#### 3.4.4 Administrative and Finance Staff and the Audit Function

The documents a Commission on Audit reviewer asks for are flagged at registration rather than reconstructed later, and the report that lists them can be exported or printed with the same figures the screen shows. Retention is respected because deletion does not exist.

#### 3.4.5 The Agency and Future Researchers

The agency receives one file, one folder, and one process, with a documented restore. Future researchers receive a specification that states what was measured, what was deliberately not built, and the condition that would justify building it, together with the scripts that produced every number quoted here.

---

## REFERENCES

Acedo, G. G., Bola, J. G. M., & Morales, A. S. (2025). Web-based document tracking system for Catanduanes State University with QR-code technology. *Journal of Information Systems Engineering and Management, 10*(6s). https://doi.org/10.52783/jisem.v10i6s.745

Assyifaurrohmah, F., Mubin, A. F., & Tabrani, A. (2025). Development of a web-based teacher attendance system in government agencies: A case study at the Ministry of Religious Affairs. *Intechno Journal (Information Technology Journal), 7*(1), 24-33. https://doi.org/10.24076/intechnojournal.2025v7i1.2233

Forca, A., Ga, J. R., Gallos, L., & Blancia, G. V. (2026). Document route recording system: Tool for tracking documents in Philippine universities. *Engineering Proceedings, 143*(1), Article 34. https://doi.org/10.3390/engproc2026143034

Intal, G. L., Lorzano, E. R., & Artes, A. (2026). Prototype design of a web-based management system for trucking logistics using a design thinking approach. In *Proceedings of the 2026 11th International Conference on Intelligent Information Technology* (pp. 288-298). ACM. https://doi.org/10.1145/3805862.3805907

International Organization for Standardization. (2023). *ISO/IEC 25010:2023 Systems and software engineering -- Systems and software quality requirements and evaluation (SQuaRE) -- Product quality model*. https://www.iso.org/standard/78176.html

International Organization for Standardization. (2024). *ISO/IEC 18004:2024 Information technology -- Barcode -- QR Code bar code symbology specification*.

John, D. R., Hsu, F.-M., & Chen, Y.-J. (2026). Electronic records management systems: A literature review. *Information, 17*(7), Article 629. https://doi.org/10.3390/info17070629

Nagrama, [full author list to be copied from page 1 of the article PDF], & [fifth author]. (2024). Web-based document management system. *International Journal of Science and Applied Information Technology, 13*(3), 16-21. https://doi.org/10.30534/ijsait/2024/031332024 *[Six authors; the DOI resolves to warse.org/IJSAIT/static/pdf/file/ijsait031332024.pdf. Verify against the print copy before submission: this is the one entry in this list whose author names are not yet recorded here.]*

Republic Act No. 8792. (2000). *Electronic Commerce Act of 2000*. Congress of the Philippines. https://www.lawphil.net/statutes/repacts/ra2000/ra_8792_2000.html

Republic Act No. 9470. (2007). *National Archives of the Philippines Act of 2007*. Congress of the Philippines. https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/19575

Republic Act No. 10173. (2012). *Data Privacy Act of 2012*. Congress of the Philippines. https://privacy.gov.ph/data-privacy-act/

Russell, N., van der Aalst, W. M. P., & ter Hofstede, A. H. M. (2016). *Workflow patterns*. MIT Press. https://doi.org/10.7551/mitpress/8085.001.0001

Sandhu, R. S., Coyne, E. J., Feinstein, H. L., & Youman, C. L. (1996). Role-based access control models. *IEEE Computer, 29*(2), 38-47. https://doi.org/10.1109/2.485845

Suethanuwong, T., & Sukkasame, S. (2023). An access control system using RFID and face verification with QR code-based enrollment. *Information Technology Journal (KMUTNB), 19*(2), 15-31. https://doi.org/10.14416/j.it.2023.v2.002

Wong, W. J. B. (2025). Development of an integrated system for document routing, Freedom of Information (FOI) system and data security for Philippine Reclamation Authority (PRA). *International Journal of Research, 12*(4), 55-74. https://zenodo.org/records/15208775

Zainal Abidin, Z., Zakaria, N. A., Abal, Z., Anuar, A. A., Harum, N., Baharon, M. R., & Ayop, Z. (2019). Enhanced physical document management using NFC with verification for security and privacy. *International Journal of Advanced Computer Science and Applications, 10*(3). https://doi.org/10.14569/IJACSA.2019.0100322

Zobel, J., & Moffat, A. (2006). Inverted files for text search engines. *ACM Computing Surveys, 38*(2), Article 6. https://doi.org/10.1145/1132956.1132959
