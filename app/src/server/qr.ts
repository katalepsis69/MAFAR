import QRCode from "qrcode";

/**
 * Build the QR payload for a document record (FR-QR-01, FR-QR-06).
 *
 * Encodes `<origin>/#/documents/<code>` when an origin is known so phone cameras open the
 * record route directly, falling back to the bare code when no origin exists. Scanning
 * grants navigation only; the record and its files remain behind login and office scope.
 */
export function qrPayload(code: string, origin?: string | null): string {
  if (!origin) return code;
  return `${origin.replace(/\/+$/, "")}/#/documents/${code}?preview=1`;
}

/**
 * Render a document's QR image (FR-QR-01).
 */
export async function qrPng(payload: string, size = 220): Promise<Buffer> {
  const buf = await QRCode.toBuffer(payload, {
    type: "png",
    width: size,
    margin: 1,
    errorCorrectionLevel: "M",
  });
  return Buffer.from(buf);
}

/**
 * The printable label (FR-QR-04): code, a truncated subject and the QR, sized by the page
 * CSS rather than by anything invented here. The real stock is Q-11, which is why the size
 * is a variable the hand-over sets, and the print stylesheet warns rather than guesses.
 */
export function labelHtml(input: { code: string; title: string; type: string; qrDataUrl: string; stock: string }): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
  const parts = input.stock.trim().split(/\s+/);
  const widthCss = parts[0] || "50mm";
  const heightCss = parts[1] || "25mm";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Label ${esc(input.code)}</title>
<style>
  /* Stock is Q-11: 50 x 25 mm is the common thermal size and the plan's own warning is that
     it is tight for code plus subject plus QR together. Test-print before trusting it. */
  @page { size: ${esc(input.stock)}; margin: 0; }
  html, body { margin: 0; padding: 0; }
  body { font-family: system-ui, sans-serif; }
  .label { width: ${esc(widthCss)}; height: ${esc(heightCss)}; display: flex; align-items: center; gap: 2mm;
           padding: 1.5mm; box-sizing: border-box; overflow: hidden; }
  body { display: block; }
  .label img { width: 20mm; height: 20mm; }
  .code { font-family: ui-monospace, Consolas, monospace; font-size: 2.6mm; letter-spacing: 0; }
  .subject { font-size: 2.2mm; line-height: 1.25; overflow: hidden;
             display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
  .type { font-size: 2mm; text-transform: uppercase; color: #444; }
  .bar { padding: 8px; font: 14px system-ui, sans-serif; }
  /* The button is for the person holding the label roll, not part of the label. */
  @media print { .bar { display: none; } body { margin: 0; } }
</style></head>
<body>
<div class="bar"><button onclick="window.print()">Print label</button>
<span>If the sizes look wrong, set the printer dialog to the stock: ${esc(input.stock)}, 100% scale, no margins (Q-11).</span></div>
<div class="label">
  <img src="${esc(input.qrDataUrl)}" alt="QR code for ${esc(input.code)}">
  <div>
    <div class="code">${esc(input.code)}</div>
    <div class="subject">${esc(input.title)}</div>
    <div class="type">${esc(input.type)}</div>
  </div>
</div>
</body></html>`;
}
