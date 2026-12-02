import type { Database } from "bun:sqlite";
import type { SessionUser } from "./sessions";
import { buildScope } from "./documents";

// Reads for S-09 Reports (FR-RPT-02, FR-RPT-04, FR-RPT-05). Every document report starts from
// the same [A1] scope predicate the list uses (buildScope in documents.ts), so a report cannot
// leak another office's records just because it is a report. This was a leak in the first cut.

export type ReportKind = "incoming" | "outgoing" | "coa" | "workload";

/** The four committed tabular reports. */
export function reportRows(
  db: Database,
  user: SessionUser,
  kind: ReportKind,
  from?: string,
  to?: string,
): Record<string, string | number | null>[] {
  const scope = buildScope(user);
  const where: string[] = ["d.is_withdrawn = 0", scope.clause];
  const params: (string | number)[] = [...scope.params];

  if (from) {
    where.push("d.received_date >= ?");
    params.push(from);
  }
  if (to) {
    where.push("d.received_date <= ?");
    params.push(to);
  }

  // `recipient` is deliberately absent: a document can be addressed to several offices, so
  // one recipient column would multiply the rows of a log report. Per-office figures live in
  // the workload report, which counts from document_recipients (FR-RPT-04).
  const base = `
    SELECT d.doc_code, d.title, d.priority, d.received_date, d.due_date, d.date_of_letter,
           ds.name AS status, ds.rollup_bucket, dt.type_code, dt.name AS type_name,
           dt.is_coa, o.name AS sender
      FROM documents d
      JOIN document_statuses ds ON ds.id = d.status_id
      JOIN document_types dt ON dt.id = d.document_type_id
      LEFT JOIN offices o ON o.id = d.sender_office_id`;

  switch (kind) {
    case "incoming":
      return db
        .query<Record<string, string | number | null>, (string | number)[]>(
          `${base} WHERE ${where.join(" AND ")} AND d.direction = 'incoming' ORDER BY d.received_date DESC`,
        )
        .all(...params);
    case "outgoing":
      return db
        .query<Record<string, string | number | null>, (string | number)[]>(
          `${base} WHERE ${where.join(" AND ")} AND d.direction = 'outgoing' ORDER BY d.received_date DESC`,
        )
        .all(...params);
    case "coa":
      return db
        .query<Record<string, string | number | null>, (string | number)[]>(
          `${base} WHERE ${where.join(" AND ")} AND dt.is_coa = 1 ORDER BY d.received_date DESC`,
        )
        .all(...params);
    case "workload": {
      // Per-office counts come from routing evidence rather than a cached number, so every
      // figure in this report can be reproduced from rows the panel can inspect (FR-RPT-06).
      // The [A1] scope and the period ride on the documents join, and every aggregate is gated on
      // `d.id`, so an office outside the caller's scope reports zero instead of its real queue
      // (FR-AUTH-04). The office rows themselves stay: the directory is public, the counts are not.
      return db
        .query<Record<string, string | number | null>, (string | number)[]>(
          `SELECT o.name AS office, o.level AS level,
                  COUNT(DISTINCT d.id) AS documents_held,
                  SUM(CASE WHEN d.id IS NOT NULL AND dr.action_state = 'pending' THEN 1 ELSE 0 END) AS still_owed,
                  SUM(CASE WHEN d.id IS NOT NULL AND dr.action_state IN ('acted', 'noted') THEN 1 ELSE 0 END) AS acted,
                  SUM(CASE WHEN d.id IS NOT NULL AND dr.action_state = 'returned' THEN 1 ELSE 0 END) AS returned
             FROM offices o
             LEFT JOIN document_recipients dr ON dr.office_id = o.id
             LEFT JOIN documents d ON d.id = dr.document_id AND ${where.join(" AND ")}
            GROUP BY o.id ORDER BY documents_held DESC, o.name`,
        )
        .all(...params);
    }
  }
}

/**
 * The three breakdown panels above the report tables (FR-RPT-02). Two rules they both follow:
 * the period filter is applied here rather than ignored, because a chart that disagrees with
 * the table under it is worse than no chart, and every read starts from `buildScope`, because
 * an agency-wide count shown to a municipal officer is still a leak of another office's
 * record volume (FR-AUTH-04).
 */
export function breakdowns(db: Database, user: SessionUser, from?: string, to?: string) {
  const scope = buildScope(user);
  const where = ["d.is_withdrawn = 0", scope.clause];
  const params = [...scope.params];
  if (from) {
    where.push("d.received_date >= ?");
    params.push(from);
  }
  if (to) {
    where.push("d.received_date <= ?");
    params.push(to);
  }
  const clause = where.join(" AND ");
  const P = params as (string | number)[];

  const byType = db
    .query<{ type_code: string; name: string; n: number }, (string | number)[]>(
      `SELECT dt.type_code, dt.name,
              COUNT(CASE WHEN ${clause} THEN d.id END) n
         FROM document_types dt
         LEFT JOIN documents d ON d.document_type_id = dt.id
        GROUP BY dt.id ORDER BY n DESC, dt.sort_order`,
    )
    .all(...P);

  const byOffice = db
    .query<{ office: string; n: number }, (string | number)[]>(
      `SELECT o.name AS office,
              COUNT(CASE WHEN ${clause} THEN d.id END) n
         FROM offices o LEFT JOIN documents d ON d.sender_office_id = o.id
        GROUP BY o.id ORDER BY n DESC, o.name`,
    )
    .all(...P);

  const byMonth = db
    .query<{ ym: string; n: number }, (string | number)[]>(
      `SELECT substr(d.received_date, 1, 7) AS ym, COUNT(*) n
         FROM documents d WHERE ${clause}
        GROUP BY ym ORDER BY ym DESC LIMIT 12`,
    )
    .all(...P);

  // The rollup chart on this screen is computed here rather than borrowed from the dashboard,
  // because the dashboard has no period and this one does. Two numbers for one question would
  // otherwise appear on the same printed page.
  const byBucket = db
    .query<{ rollup_bucket: string; n: number }, (string | number)[]>(
      `SELECT ds.rollup_bucket AS rollup_bucket, COUNT(*) n
         FROM documents d JOIN document_statuses ds ON ds.id = d.status_id
        WHERE ${clause}
        GROUP BY ds.rollup_bucket`,
    )
    .all(...P);
  const buckets = { pending: 0, approved: 0, disapproved: 0 } as Record<string, number>;
  for (const r of byBucket) buckets[r.rollup_bucket] = r.n;

  return { byType, byOffice, byMonth, buckets };
}

/**
 * CSV for download (FR-RPT-05). Escaping is the RFC 4180 rule: quotes double, and a field
 * starting with a formula character is prefixed, otherwise a report opened in Excel becomes
 * a formula injection point.
 */
export function toCsv(rows: Record<string, string | number | null>[]): string {
  if (rows.length === 0) return "";
  const cols = Object.keys(rows[0]);
  const cell = (v: string | number | null): string => {
    const s = v == null ? "" : String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = cols.join(",");
  const body = rows.map((r) => cols.map((c) => cell(r[c] ?? null)).join(",")).join("\r\n");
  return `${head}\r\n${body}\r\n`;
}

export const REPORT_NAMES: Record<ReportKind, string> = {
  incoming: "incoming-log",
  outgoing: "outgoing-log",
  coa: "coa-documents",
  workload: "office-workload",
};

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Excel SpreadsheetML (.xls) export with formula-injection protection matching `toCsv`. */
export function toExcelXml(rows: Record<string, string | number | null>[], sheetName = "Report"): string {
  const safeSheet = xmlEscape(sheetName.replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || "Report");
  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];
  const header = cols.length
    ? `<Row>${cols.map((c) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`).join("")}</Row>`
    : "";
  const body = rows
    .map(
      (r) =>
        `<Row>${cols
          .map((c) => {
            const v = r[c] ?? null;
            if (typeof v === "number" && Number.isFinite(v)) {
              return `<Cell><Data ss:Type="Number">${v}</Data></Cell>`;
            }
            const raw = v == null ? "" : String(v);
            const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
            return `<Cell><Data ss:Type="String">${xmlEscape(safe)}</Data></Cell>`;
          })
          .join("")}</Row>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="hdr"><Font ss:Bold="1"/></Style></Styles><Worksheet ss:Name="${safeSheet}"><Table>${header}${body}</Table></Worksheet></Workbook>\n`;
}
