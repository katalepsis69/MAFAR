import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import "./src/index.css";
import { DocumentList } from "./src/screens/DocumentList";
import { Reports } from "./src/screens/Reports";
import type { SessionUser } from "./src/api";
import { VIEWS, type View } from "./src/nav";
import { reportFixtures } from "./test/fixtures/reports";

const params = new URLSearchParams(location.search);
const screen = params.get("__screen") === "reports" ? "reports" : "documents";
const scenario = params.get("__state") ?? "ready";
const width = Number(params.get("__width")) || 1280;
const fixtureRows = scenario === "empty" ? [] : reportFixtures(scenario === "long-content");
const offices = [
  { id: 1, name: "Provincial Office, Maguindanao del Norte", code: "PROV", level: "provincial", is_active: 1 },
  { id: 2, name: "Ministry, Finance Division", code: "FIN", level: "ministry", is_active: 1 },
  { id: 3, name: "MAFAR Shariff Sayk", code: "MO", level: "municipal", is_active: 1 },
];
const user: SessionUser = { id: 1, username: "fixture", full_name: "UI fixture", role: "R1", office_id: 1, office: offices[0].name, avatar_url: null, is_active: 1 };

// Fixture-only transport: no requests from these screens reach the live API.
Object.defineProperty(window, "fetch", { value: async (input: RequestInfo | URL) => {
  if (scenario === "loading") return new Promise<Response>(() => {});
  if (scenario === "error") return Response.json({ error: "Fixture error: the report service did not answer." }, { status: 503 });
  const url = new URL(String(input), location.origin);
  const p = url.searchParams;
  const rows = fixtureRows.filter((r) =>
    (!p.get("from") || r.received_date >= p.get("from")!) &&
    (!p.get("to") || r.received_date <= p.get("to")!) &&
    (!p.get("status") || r.rollup_bucket === p.get("status")) &&
    (!p.get("priority") || r.priority === p.get("priority")) &&
    (!p.get("q") || `${r.doc_code} ${r.title} ${r.sender}`.toLowerCase().includes(p.get("q")!.toLowerCase())) &&
    (!p.get("type") || r.type_code === p.get("type")) &&
    (!p.get("coa") || r.is_coa === 1) &&
    (!p.get("status_code") || r.status === p.get("status_code")),
  );
  if (url.pathname === "/api/reference") return Response.json({ offices, types: [{ id: 1, type_code: "LTR", name: "Letter", prefix: "LTR", is_coa: 0, is_active: 1, sort_order: 1 }], sequences: [], statuses: [] });
  if (url.pathname === "/api/documents") return Response.json({ documents: rows, limit: 50, offset: 0 });
  if (url.pathname === "/api/reports") return Response.json({
    available: ["incoming", "outgoing", "coa", "workload"],
    buckets: Object.fromEntries(["approved", "pending", "disapproved"].map((key) => [key, rows.filter((r) => r.rollup_bucket === key).length])),
    byType: [{ type_code: "LTR", name: "Letter", n: rows.length }],
    byOffice: [...new Set(rows.map((r) => r.sender))].map((office) => ({ office, n: rows.filter((r) => r.sender === office).length })),
    byMonth: [...new Set(rows.map((r) => r.received_date.slice(0, 7)))].sort().map((ym) => ({ ym, n: rows.filter((r) => r.received_date.startsWith(ym)).length })),
  });
  if (url.pathname.startsWith("/api/reports/")) return Response.json({
    kind: url.pathname.split("/").at(-1),
    rows: url.pathname.endsWith("workload")
      ? offices.map((o) => ({ office: o.name, level: o.level, documents_held: rows.filter((r) => r.sender === o.name).length, still_owed: rows.filter((r) => r.sender === o.name && r.rollup_bucket === "pending").length, acted: 0, returned: 0 }))
      : url.pathname.endsWith("coa") ? [] : rows,
  });
  return Response.json({ error: "This fixture does not call live endpoints." }, { status: 404 });
} });

export function ScreensPreview() {
  const [hash, setHash] = useState(location.hash);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const route = new URLSearchParams(hash.split("?")[1]);
  const view = VIEWS.includes(route.get("view") as View) ? route.get("view") as View : "all";
  const bucket = route.get("status");
  const status = bucket === "pending" || bucket === "approved" || bucket === "disapproved" ? bucket : undefined;
  return (
    <main style={{ maxWidth: width }} className="mx-auto space-y-4 p-4 sm:p-6" onClickCapture={(e) => {
      const anchor = (e.target as HTMLElement).closest("a");
      if (anchor?.getAttribute("href")?.startsWith("/api/")) {
        e.preventDefault();
        setNotice("Fixture exports are disabled. Download real reports from the signed-in application.");
      }
    }}>
      <div className="space-y-2 print:hidden">
        <p className="font-semibold">Development fixtures: {screen}</p>
        <p className="text-sm text-muted-foreground">All displayed records and counts are fixtures. Live API calls and exports are disabled. Scope and export verification requires the signed-in application.</p>
        {notice && <p role="status" className="text-sm">{notice}</p>}
      </div>
      {screen === "reports" ? <Reports /> : <DocumentList user={user} view={view} q={route.get("q") ?? ""} status={status}
        from={route.get("from") ?? ""} to={route.get("to") ?? ""} tag={route.get("tag") ?? ""}
        typeCode={route.get("type") ?? ""} classification={route.get("classification") ?? ""}
        officeId={route.get("office_id") ?? ""} nav={0} />}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<ScreensPreview />);
