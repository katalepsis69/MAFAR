import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireSession } from "./guards";
import { reportRows, breakdowns, toCsv, toExcelXml, REPORT_NAMES, type ReportKind } from "./reports";

const KINDS: ReportKind[] = ["incoming", "outgoing", "coa", "workload"];

/** S-09 Reports (FR-RPT-02, FR-RPT-04, FR-RPT-05). */
export function registerReportRoutes(app: Hono<AppEnv>) {
  app.get("/api/reports/:kind", requireSession, (c) => {
    const kind = c.req.param("kind") as ReportKind;
    if (!KINDS.includes(kind)) {
      return c.json({ error: `Unknown report. Choose one of: ${KINDS.join(", ")}.` }, 404);
    }
    const q = c.req.query();
    const rows = reportRows(c.get("db"), c.get("session")!, kind, q.from, q.to);
    if (q.format === "csv") {
      // CSV is a download, not a view, and the filename is fixed per report (FR-RPT-05).
      return new Response(toCsv(rows), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${REPORT_NAMES[kind]}.csv"`,
        },
      });
    }
    if (q.format === "excel") {
      return new Response(toExcelXml(rows, REPORT_NAMES[kind]), {
        headers: {
          "content-type": "application/vnd.ms-excel; charset=utf-8",
          "content-disposition": `attachment; filename="${REPORT_NAMES[kind]}.xls"`,
        },
      });
    }
    return c.json({ kind, rows });
  });

  app.get("/api/reports", requireSession, (c) => {
    const q = c.req.query();
    return c.json({ available: KINDS, ...breakdowns(c.get("db"), c.get("session")!, q.from, q.to) });
  });
}