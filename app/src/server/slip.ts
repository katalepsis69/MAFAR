import type { Database } from "bun:sqlite";
import { parseUtc } from "./time";

/**
 * The routing slip a records office writes by hand, generated from the registry instead.
 * Nothing here is new data: every line is a row the document already left behind as it moved,
 * which is why the slip can be printed at any point and cannot disagree with the screen.
 */

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

function stamp(value: string | null): string {
  if (!value) return "";
  const ms = parseUtc(value);
  if (Number.isNaN(ms)) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

const COPY_STATE: Record<string, string> = {
  pending: "For action",
  information: "For information",
  acted: "Acted",
  noted: "Noted",
  returned: "Returned",
};

/** Reads only, so a slip can be printed from the scan path without touching the record. */
export function slipRows(db: Database, docId: number) {
  const holders = db
    .query<
      { office: string; action_state: string; acted_at_utc: string | null; actor: string | null; remarks: string | null },
      [number]
    >(
      `SELECT o.name AS office, dr.action_state, dr.acted_at_utc, u.full_name AS actor, dr.remarks
         FROM document_recipients dr
         JOIN offices o ON o.id = dr.office_id
         LEFT JOIN users u ON u.id = dr.acted_by_user_id
        WHERE dr.document_id = ? ORDER BY o.name`,
    )
    .all(docId);

  const chain = db
    .query<
      { from_status: string | null; to_status: string; acted_at_utc: string; actor: string; actor_role: string; from_office: string | null; to_office: string | null; remarks: string | null },
      [number]
    >(
      `SELECT r.from_status, r.to_status, r.acted_at_utc, u.full_name AS actor, r.actor_role,
              fo.name AS from_office, to_o.name AS to_office, r.remarks
         FROM routing_logs r
         JOIN users u ON u.id = r.actor_user_id
         LEFT JOIN offices fo ON fo.id = r.from_office_id
         LEFT JOIN offices to_o ON to_o.id = r.to_office_id
        WHERE r.document_id = ? ORDER BY r.acted_at_utc, r.id`,
    )
    .all(docId);

  return { holders, chain };
}

/** The same phrasing the record screen uses, so the paper and the screen tell one story. */
function eventWords(from: string | null, to: string): string {
  if (from === to) return "Office response";
  if (from === "logged" && to === "pending") return "Routed";
  if (to === "endorsed") return "Endorsed";
  if (to === "returned") return "Returned";
  if (from === "returned" && to === "pending") return "Re-routed";
  return to.charAt(0).toUpperCase() + to.slice(1);
}

export function slipHtml(input: {
  code: string;
  title: string;
  type: string;
  classification: string;
  priority: string;
  sender: string | null;
  dateOfLetter: string | null;
  receivedDate: string;
  dueDate: string | null;
  registeredByName: string;
  holders: { office: string; action_state: string; acted_at_utc: string | null; actor: string | null; remarks: string | null }[];
  chain: { from_status: string | null; to_status: string; acted_at_utc: string; actor: string; actor_role: string; from_office: string | null; to_office: string | null; remarks: string | null }[];
  qrDataUrl: string | null;
}): string {
  const holderRows = input.holders.length
    ? input.holders
        .map(
          (h) => `<tr>
  <td>${esc(h.office)}</td>
  <td>${COPY_STATE[h.action_state] ?? esc(h.action_state)}</td>
  <td>${esc(stamp(h.acted_at_utc))}</td>
  <td>${esc(h.actor ?? "")}</td>
  <td>${esc(h.remarks ?? "")}</td>
</tr>`,
        )
        .join("\n")
    : `<tr><td colspan="5" class="none">No copy has been issued yet. This record is still Logged.</td></tr>`;

  const chainRows = input.chain.length
    ? input.chain
        .map(
          (r) => `<tr>
  <td>${esc(stamp(r.acted_at_utc))}</td>
  <td>${esc(eventWords(r.from_status, r.to_status))}</td>
  <td>${esc(r.from_office ?? "")}</td>
  <td>${esc(r.to_office ?? "")}</td>
  <td>${esc(r.actor)} <span class="role">(${esc(r.actor_role)})</span></td>
  <td>${esc(r.remarks ?? "")}</td>
</tr>`,
        )
        .join("\n")
    : `<tr><td colspan="6" class="none">Nothing has been routed yet.</td></tr>`;

  const qr = input.qrDataUrl
    ? `<div class="qr"><img src="${esc(input.qrDataUrl)}" alt="QR code for ${esc(input.code)}"><span>${esc(input.code)}</span></div>`
    : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Routing slip ${esc(input.code)}</title>
<style>
  /* Black on white with no colour carrying meaning: this sheet gets printed for the file copy
     and photocopied, so it has to survive both (status triple rule, 04-design-master.md). */
  @page { size: A4 portrait; margin: 14mm; }
  html, body { margin: 0; padding: 0; }
  body { font: 11pt/1.45 system-ui, sans-serif; color: #000; }
  h1 { font-size: 14pt; margin: 0; letter-spacing: .01em; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm;
          border-bottom: 2pt solid #000; padding-bottom: 3mm; }
  .sub { font-size: 9.5pt; color: #333; margin-top: 1mm; }
  .qr { text-align: right; font-size: 9pt; }
  .qr img { width: 24mm; height: 24mm; display: block; margin-left: auto; }
  h2 { font-size: 10.5pt; margin: 6mm 0 2mm; text-transform: uppercase; letter-spacing: .06em; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5pt; }
  th, td { border: .5pt solid #666; padding: 1.6mm 2mm; text-align: left; vertical-align: top; }
  th { background: #eee; font-weight: 600; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .none { color: #444; font-style: italic; }
  .role { color: #444; font-size: 9.5pt; }
  dl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm 5mm; margin: 0; font-size: 10.5pt; }
  dt { font-size: 9pt; text-transform: uppercase; letter-spacing: .05em; color: #444; }
  dd { margin: .5mm 0 0; }
  .subject { grid-column: 1 / -1; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; margin-top: 8mm; }
  .box { border-top: .5pt solid #000; padding-top: 2mm; font-size: 9.5pt; }
  .line { display: block; height: 12mm; border-bottom: .5pt solid #999; margin-bottom: 1.5mm; }
  .bar { padding: 8px; font: 14px system-ui, sans-serif; background: #f4f4f5; }
  .foot { margin-top: 6mm; font-size: 9pt; color: #444; border-top: .5pt solid #999; padding-top: 2mm; }
  @media print { .bar { display: none; } }
</style></head>
<body>
<div class="bar"><button onclick="window.print()">Print routing slip</button>
<span>A4 portrait, 100% scale, no margins in the printer dialog.</span></div>
<div class="head">
  <div>
    <h1>Routing slip</h1>
    <div class="sub">MAFAR Document Management System &middot; control number ${esc(input.code)}</div>
  </div>
  ${qr}
</div>
<h2>The document</h2>
<dl>
  <div class="subject"><dt>Subject</dt><dd>${esc(input.title)}</dd></div>
  <div><dt>Type</dt><dd>${esc(input.type)}</dd></div>
  <div><dt>Classification</dt><dd>${esc(input.classification)}</dd></div>
  <div><dt>Priority</dt><dd>${esc(input.priority)}</dd></div>
  <div><dt>From</dt><dd>${esc(input.sender ?? "not recorded")}</dd></div>
  <div><dt>Date of letter</dt><dd>${esc(input.dateOfLetter ?? "not recorded")}</dd></div>
  <div><dt>Received</dt><dd>${esc(input.receivedDate)}</dd></div>
  <div><dt>Due</dt><dd>${esc(input.dueDate ?? "no due date")}</dd></div>
  <div><dt>Registered by</dt><dd>${esc(input.registeredByName)}</dd></div>
</dl>
<h2>Copies issued</h2>
<table>
  <thead><tr><th>Office</th><th>Copy</th><th>Answered</th><th>By</th><th>Remarks</th></tr></thead>
  <tbody>
${holderRows}
  </tbody>
</table>
<h2>Chain of handling</h2>
<table>
  <thead><tr><th>When</th><th>What</th><th>From</th><th>To</th><th>Who</th><th>Remarks</th></tr></thead>
  <tbody>
${chainRows}
  </tbody>
</table>
<h2>Hand-over</h2>
<div class="sign">
  <div class="box"><span class="line"></span>Released by / date signed</div>
  <div class="box"><span class="line"></span>Received by / date received</div>
</div>
<p class="foot">Times are Philippine standard time. This sheet is generated from the registry at
${esc(stamp(new Date().toISOString()))} and changes nothing when printed.</p>
</body></html>`;
}
