# Agency visit question sheet

Working material for the owner's visit to MAFAR. Not part of the graded document set
(it lives outside `docs/`). Each question says why it is asked so the answers can be
recorded against the right requirement. After the visit, fold each answer into
`docs/02-srs.md` section 10 and mark the question closed with its date.

Q-8 (visibility rule) goes to the adviser, Q-9 (PMMO) goes to the thesis group, not here.

---

## A. Documents

**1. (Q-2) Official document-type registry.** Can we see the official 2026 list of
document types your office registers? We currently start with nine: Letter,
Memorandum, Office Order, Endorsement, Transmittal, plus four accounting types
(Budget Report, Travel Report, Financial Report, Contract of Service).
Which are real, which are missing, which should go?

*Why:* the list is frozen into the system as seed data, drives the COA tab, and
fixes the prefix inside every document code (for example MAFAR-END-2026-00042).

Answer:

**2. (Q-10) What "COA documents" means.** When you say COA documents, do you mean
only those four accounting types, or any document that has something to do with
COA, even a plain Letter routed to them?

*Why:* the two readings need different database queries, and the Finance tab
shows different things under each.

Answer:

**3. (Q-15) What the Finance Officer account can see.** Should the Admin-Finance
Officer see accounting documents from every office in the ministry, or only from
their own office?

*Why:* this is a security rule applied to every query. It is currently
implemented as own-office-only because that choice cannot leak another office's
records; the wider reading needs the agency to say so out loud.

Answer:

## B. Where it runs, who keeps it alive

**4. (Q-12) Host machine and attachment size.** Where will the system run: a
ministry server, a server in this office, or one desktop PC? And how big is a
typical scanned attachment, one page or many?

*Why:* our storage arithmetic assumes 1.5 MB per scan and two attachments per
document, which puts 50,000 documents near 150 GB and 500,000 near 1.5 TB. Your
real figure replaces our guess. A desktop host changes the backup answer below,
not just the numbers.

Answer:

**5. (Q-13) Backup destination.** Is there a second drive, network share, or
external disk where automatic backup copies can be written each night, and who
is accountable for checking it?

*Why:* a nightly backup written beside the thing it protects dies with the same
disk. Without a second destination the daily-snapshot promise cannot be
delivered as written.

Answer:

**6. (Q-14) Network security.** Does the agency have IT staff who manage network
security and certificates (a proxy or HTTPS setup in front of servers), or will
the computer running the system handle that itself?

*Why:* it decides two settings on defense day, and whether the audit trail
records the real user address or the proxy's address for every action.

Answer:

**7. (Q-5) Volume and computer spec.** Roughly how many documents does the
office register in a year, and what computer would the system run on (age,
memory, disk space)?

*Why:* performance targets were set against 50,000 documents total, which is a
test fixture, not an agency statistic.

Answer:

## C. Day to day

**8. (Q-3) Overdue escalation rule.** When a document passes its due date, is
there a rule about who is notified next: a supervisor, the provincial office,
the Director? Is it written down anywhere?

*Why:* automatic escalation to a chain of superiors was cut from version 1
because no rule was known. If one exists, it comes back as one feature.

Answer:

**9. (Q-4) E-mail.** Does the agency have its own e-mail server the system could
use to send notices?

*Why:* notices are shown inside the app for now. A mail host would add e-mail
delivery.

Answer:

**10. (Q-6) Municipal connectivity.** How reliable is the internet at the
municipal offices: always on, or does it drop for hours at a time?

*Why:* it decides whether the system needs an offline mode for capturing
documents when the link is down.

Answer:

**11. (Q-11) Label stock.** What sticker labels do you use for folders, and can
we take a sample sheet? Each label will carry a QR code and the document code.

*Why:* label size decides the print layout and whether the QR code scans from
arm's length. We test-print on the real stock before the walkthrough.

Answer:

## Practical notes for the visit

- Ask who the agency IT contact is (Q-14's follow-ups may need them directly).
- If the document-type registry exists on paper or in a spreadsheet, photograph
  it or ask for a copy. That closes Q-2 on the spot.
- Take one sheet of the actual label stock home for the Q-11 test print.
- Record the date and the name/role of whoever answers; the SRS closes each
  question with the date and source.

## Not on this sheet

- **Q-8** (is the visibility rule correct?): confirm with the adviser.
- **Q-9** (what is PMMO on the requirements sheet?): ask the thesis group.
- **Q-7** is closed (2026-10-18): scanner is a USB keyboard-wedge 2D imager.
  Remember before the defense: confirm the unit reads 2D QR, and set its wedge
  suffix to Enter.
