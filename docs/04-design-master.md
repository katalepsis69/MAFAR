# MAFAR DMS - Design System MASTER

> Source of truth for all visual decisions (v1.0, 2026-10-14). Format adopted from the
> group's existing `cetc-portal/design-system/cetc-lsc/MASTER.md` per SRS §3.6. Its CSU
> maroon and gold are **not** adopted; those belong to the university, not the agency.
> Every session builds screens against this file (SRS §3.5, S-xx in `01-screen-flow.md`).
> **Authored by the agent, not the owner.** Antislop R-37 warns that agent-supplied
> direction tends toward default taste, so this file is the owner's to overrule. Anything
> the adviser or the agency changes here wins, and the change is recorded in the supersedes
> line at the bottom rather than silently.

## Brand essence

A records office: documents arrive on paper, leave as paper, and the system is the index.
The users are Record Officers typing all day and approving officials who scan a label and
press one button. Nothing here is consumer software and nothing should pretend to be.

**Calm, dense, accountable.** Hierarchy comes from spacing, type weight and column order,
never from elevation, gradient or decoration. The page should read like a well-kept ledger,
not a dashboard.

Design read: government records application for office staff on desktop and tablet, in an
institutional ledger language, dial **ENERGY 1 / RHYTHM 1 / MOTION 1**. Anchors used only
to judge the dial value: GOV.UK for restraint. RHYTHM 1 is deliberate, a records list that
varies its composition per screen is a defect, not a design.

## Identity motif: the document code is the interface

`MAFAR-END-2026-00042` appears in the global search field, as the first column of every
list, as the H1 of the record, and printed on the QR label. It is set in the mono stack at
every one of those places and never truncated. This is the one repeated gesture that makes
the product specific: the wireframe note in `01-screen-flow.md` §6 already says the code is
"the only field readable off a QR label", so the interface hands the user the same string
they can read off the paper in front of them.

Reason it passes the purpose test: it removes a translation step. An official holding a
labeled folder and a screen showing the same string needs no legend.

## Color tokens (shadcn v4 `index.css`, values in place, hex as listed)

| Token | Value | Use | Ratio against its background |
|---|---|---|---|
| `--background` | `#FAFAFA` | page canvas | - |
| `--card` | `#FFFFFF` | cards, tables, dialogs, wells | - |
| `--foreground` | `#18181B` | headings and body text | 16.97:1 on canvas |
| `--muted-foreground` | `#71717A` | secondary text, column headers | 4.83:1 on card, 4.63:1 on canvas |
| `--border` | `#E4E4E7` | 1px borders and dividers | decorative, never carries meaning alone |
| `--muted` | `#F4F4F5` | row hover, filter wells | - |
| `--primary` (accent) | `#1D4E73` | primary buttons, active nav, focus rings, selected row edge | 8.79:1 with white text on it |
| `--primary-foreground` | `#FFFFFF` | text on accent | 8.79:1 |
| `--ring` | `#1D4E73` | visible focus indicator, 2px | same as accent, never a different color |

**The accent carries no status meaning.** It means "you can act here". Status is the next
table's exclusive job. That separation is the reason the accent is blue rather than green:
green would collide with Approved and make a button look like a verdict.

### Status triple (MR-3 buckets, the only three meaning colors in the product)

| Meaning | Value | On white | White text on it |
|---|---|---|---|
| Approved | `#15803D` | 5.02:1 | 5.02:1 |
| Pending | `#B45309` | 5.02:1 | 5.02:1 |
| Disapproved | `#DC2626` | 4.83:1 | 4.83:1 |

Rules:
1. Never color alone. Every status mark ships with a text label, so the meaning survives
   greyscale printing and colour-blind users. This matters because the dashboard figures
   get printed for the COA and for file copies.
2. Chart fills pass 3:1 against the card (all three do, measured above).
3. The neutral grey `#A1A1AA` is **banned as a data fill**, measured at 2.56:1 on white it
   fails the 3:1 graphic bar. It stays legal for borders and dividers only. Use
   `#71717A` (4.83:1) for any fourth or reference series.
4. No gradients on any surface, no glow, no blurred background. Cards are flat with a 1px
   border. Shadow appears on exactly two things: the sticky header when scrolled, and
   overlays.

## Typography

**System stack, no webfont.** `--font-sans: ui-sans-serif, system-ui, "Segoe UI", Roboto,
Noto Sans, sans-serif`. `--font-mono: ui-monospace, "Cascadia Mono", Consolas, monospace`
for the document code, and for every number in a table or KPI (`tabular-nums`).

Reason, and it is a measured one: the app is read on office Windows PCs over a municipal
link, the previous font choice shipped 5 webfont files for alphabets nobody in the agency
types (Cyrillic, Vietnamese), and a system stack downloads nothing while rendering in the
face those users already read their email in. It also removes R-06's problem entirely: no
typeface was chosen because it is a fashionable default. Consequence to record: the
`@fontsource-variable/geist` dependency is deleted, and SRS §3.7's payload drops by the
whole font file set.

Scale, held everywhere: page title 24px/600, card and section title 16px/600, body and
table 14px/400, meta and column headers 12px/500, KPI value 28px/600 tabular. Line-height
1.5. No uppercase-with-wide-tracking labels anywhere (R-06).

## Layout and space

8px scale: 4, 8, 12, 16, 24, 32, 48. Content spans the full width beside the sidebar; there
is no centered max-width column. The §6.4 acceptance width stays the test: no horizontal
scrolling at 1280px on any screen. Gutters 24px desktop,
16px tablet. Section gap 24px, card padding 16px, table cell 12px x 16px.

RHYTHM 1 means every screen uses the same vertical grammar: page title row, one filter or
action row, then content. Consistency is the feature here, staff re-learn the interface
once and then use it for years.

Desktop density with tablet-safe touch points, stated precisely because the two pull in opposite directions.

| Context | Minimum height | Why |
|---|---|---|
| Header controls, primary actions, the queue toggle | 44px | reached by finger, and FR-QR-05 expects one-handed use at the scanner station |
| Table rows and list items | 36px | a records list is scanned with a keyboard and a mouse, not tapped |
| Inline chips and badges | 24px, and never the only target for an action | decorative or secondary by definition |

What is never done: a control below 36px, or a bare icon acting as the only target for an action.

## Tables

- First column is always the document code, mono, never truncated, and it is the link.
- Column order follows the decision being made: what it is, who owes action, when it is
  due. Dates use `YYYY-MM-DD` with `tabular-nums` so a column scans by magnitude.
- Header row is 12px/500 muted-foreground, sticky under the page header.
- Row hover fill `#F4F4F5`. Selected row gets a 2px left edge in the accent, the one place
  a left edge is allowed because it marks real state (SRS §7.4's holder-office selection).
- Pagination is numbered pages, not infinite scroll: records staff cite page numbers to
  each other, and a printed list must match the screen.
- Every table has an empty state, a loading state and an error state (§6.4, acceptance
  criterion 9).

## Empty, loading and error states

No skeleton shimmer and no spinner-only views. Each names the cause and the one next action.

| State | Copy pattern | Why |
|---|---|---|
| First run | "Nothing is waiting on your office." then "This list fills as documents are registered and routed." with a **Create File** button for R1 only | a new agency install genuinely has this state, and the panel sees it first. The button is rendered only for the role the server allows to register, because a button that gets a 403 is the dead control this rule forbids (R-26). S-03 and S-04 shipped on 2026-10-15, so this row changed with them, as promised |
| Filtered to nothing | "No documents match these filters. Clear filters." | distinguishes "archive empty" from "query wrong" |
| Permission denied | "This office's records are outside your scope." no button | FR-AUTH-04, and hiding the fact would look like a bug |
| Loading | "Loading documents." text line, table keeps its header and column widths | avoids layout jump |
| Error | "The server did not return the list. Try again, and if it persists tell IT." with Retry | names who to escalate to, which is what staff actually ask |

Numbers: a count is shown only when it is real data from the server. `0` is a real number
and prints as `0`. There is no placeholder metric anywhere in the product (R-17, R-38).

## Motion

MOTION 1: hover and focus transitions only, 120ms ease-out on background and border color.
No entrance animations, no loops, no parallax. `prefers-reduced-motion: reduce` disables
the transitions outright. Reason: this screen is used hundreds of times a day by one
person; motion that announces itself is friction, and §6.4 requires a keyboard-only path.

## Accessibility, hard requirements

1. Text contrast at or above 4.5:1 measured in the tables above, not estimated.
2. Full keyboard operability: Tab and Shift+Tab follow visual order, Enter or Space
   activates, Escape closes any overlay. FR-DOC requires a keyboard-only registration path.
3. Visible focus on everything interactive: 2px accent ring, offset 2px. Never `outline:
   none`.
4. One `h1` per screen. Table headers are real `th` with `scope`.
5. The scanner is a keyboard wedge (FR-QR-05): the global search input is focusable first
   and the code grammar decides navigation, so no pointer is needed to approve a document.
6. Charts carry a text equivalent: the same three numbers the bars depict are in the DOM as
   a visible KPI row, not hidden from screen readers.
7. Every form field has a real `label`, errors name the field and the fix (§6.4).

## Icons

Lucide is already in the dependency tree because shadcn components import it, so the set is
fixed by the working set, not chosen for its look. Rule: an icon appears only where the
glyph is literally relevant, and the count is kept small on purpose. Approved set for S-02
and the shell: `ScanLine` for the code search (it is a scanner target), `FilePlus2` for
Register/Create File (a document being added), `Bell` for notifications. Nothing else. No
sparkles, no orbs, no decorative icons next to headings, and none inside section titles.

## Components in the repo

`app/src/components/ui/`: `button`, `card`, `badge`, `table`. Deleted: `separator` (nothing
imported it), `chart` (it existed only to wrap recharts, cut per
`03-recharts-removal-plan.md`), and `tooltip` on 2026-10-14, when the fixture that imported
it was removed. Re-add a component with the screen that needs it, not before. Charts are
`app/src/components/charts.tsx`, hand-rolled SVG, no dependency.

Text inputs are not a component. `app/src/components/field.ts` exports the two class strings the
form controls use, `field` (block, full width) and `fieldInline` (same control where a row sizes
it), both 44 px tall with the focus ring this file requires. There is no shadcn `input` in the
repo, and no native `<input>` in a screen repeats the class list. That was the state until
2026-10-15, when the same string had been copied into five screens and four controls in S-05 had
lost their focus ring in the copying, which is exactly the failure a single source prevents. A
screen that needs a different height appends to the import (`cn(field, "min-h-20")`) instead of
writing a new one.

Identity: the header, login page, and browser tab icon use the agency-supplied MAFAR-BARMM seal (`app/public/mafar-seal.jpg`) beside the product name as text. No mark was invented by an agent (R-23).

## What this file supersedes

- The visual choices inside the §3.7 measurement fixture, which was labelled and has been
  removed as of 2026-10-14.
- The count in this file's earlier draft that assumed one screen. The shipped interface is
  the set numbered S-00 through S-14 in `01-screen-flow.md`: S-00 sign-in, S-01 shell,
  S-02 dashboard, S-03 and S-04 as the two steps of registration, S-05 record, the five list
  views reached as S-02 tabs and the S-06 and S-07 sidebar links, S-09 reports, S-10 accounts,
  S-11 maintenance, S-12 my account, S-13 notifications, and S-14 the audit trail. S-08 is not
  a page: it is the global search field on S-01. No count is asserted here because the range
  and the exceptions are the fact; an earlier draft of this file said "eleven" and then listed
  twelve items.
  Navigation lives in `app/src/nav.ts` as one role-filtered table, which is what makes an
  unreachable link structurally impossible rather than a thing someone remembers to remove.
- Any `ui-design-spec` or `pick-ui-library` recommendation of recharts for this project
  (SRS §3.3, cut on 2026-10-12).
- Any screen built before this file that shows invented counts (R-17).
- 2026-11-07, owner-directed UI conformance pass (dials unchanged, ENERGY 1 / RHYTHM 1 /
  MOTION 1): the dashboard's "Documents by status" bar chart is removed because it plotted
  the same three figures as the stat cards above it, so the status triple's readable-without-
  colour rule is carried by the stat cards and badges alone; charts with nothing to plot
  render one honest empty line instead of empty axes, and axis ticks use integer steps when
  the maximum is small so labels never repeat; audit and report tables carry human column
  names ("Signed in", "Subject") with the redundant raw columns hidden; stored UTC is shown
  as Asia/Manila wall-clock text in the audit trail, routing history, and notifications,
  matching the due-date rule; and card descriptions carry no requirement identifiers, which
  stay in the SRS. None of this touches a colour token or adds a dependency.

## Open, waiting on a person

- Whether the supplied MAFAR-BARMM seal is also required on the printed QR label (Q-2
  territory).
- Label stock dimensions, which decide FR-QR-04's print stylesheet, not this file.
- Whether the agency mandates an official colour scheme in its own documents. If it does,
  that wins over the accent here and this file records the override.
