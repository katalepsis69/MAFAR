import { useState } from "react";
import { report, reportsIndex, type ReportKind } from "@/api";
import { useResource } from "@/use-resource";
import { manilaToday } from "@/clock";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { StatusBadge } from "@/components/status";
import { fieldInline } from "@/components/field";
import { RollupBars } from "@/components/charts";

const KINDS: { kind: ReportKind; label: string; why: string }[] = [
  { kind: "incoming", label: "Incoming log", why: "Documents registered with direction incoming." },
  { kind: "outgoing", label: "Outgoing log", why: "Documents registered with direction outgoing." },
  { kind: "coa", label: "COA documents", why: "The types marked for the Commission on Audit." },
  { kind: "workload", label: "Per-office workload", why: "Held, still owed, acted and returned, per office." },
];

/** Human headers for the log columns; anything not listed falls back to its field name. */
const COLUMN_LABELS: Record<string, string> = {
  doc_code: "Doc. code",
  title: "Subject",
  priority: "Priority",
  received_date: "Received",
  due_date: "Due",
  date_of_letter: "Letter date",
  status: "Status",
  type_name: "Type",
  sender: "Sender office",
  office: "Office",
  level: "Level",
  documents_held: "Documents held",
  still_owed: "Still owed",
  acted: "Acted",
  returned: "Returned",
};

/** Columns that repeat another column or carry a raw flag: dropped from the screen. */
const HIDDEN_COLUMNS = new Set(["rollup_bucket", "type_code", "is_coa"]);

function shiftDays(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/**
 * S-09 Reports (FR-RPT-01 to 05). The figures come from the same scoped repository function
 * the lists use, and each table is downloadable, because staff hand printed lists to each
 * other and the screen has to match the paper.
 */
export function Reports() {
  const [kind, setKind] = useState<ReportKind>("incoming");
  const [period, setPeriod] = useState({ from: "", to: "" });

  // The period is one piece of state shared by the table, the CSV link and the three breakdown
  // panels, so a printed page cannot show a chart that answers a different question than the
  // list under it (FR-RPT-02).
  const periodParams = () => {
    const p: Record<string, string> = {};
    if (period.from) p.from = period.from;
    if (period.to) p.to = period.to;
    return p;
  };

  const [state, reload] = useResource(async () => {
    const p = periodParams();
    const [r, i] = await Promise.all([report(kind, p), reportsIndex(p)]);
    return {
      rows: r.rows as Record<string, string | number | null>[],
      columns: r.rows.length ? Object.keys(r.rows[0]) : [],
      index: i,
    };
  }, [kind, period.from, period.to], `reports:${kind}:${period.from}:${period.to}`);

  const meta = KINDS.find((k) => k.kind === kind)!;
  const ready = state.kind === "ready" ? state.data : null;
  const active = ready ? ready.rows : [];
  const index = ready ? ready.index : null;
  const today = manilaToday();
  const presets = [
    { label: "All time", from: "", to: "" },
    { label: "This month", from: `${today.slice(0, 7)}-01`, to: today },
    { label: "Last 30 days", from: shiftDays(today, -29), to: today },
    { label: "This year", from: `${today.slice(0, 4)}-01-01`, to: today },
  ];
  const approvedN = index ? (index.buckets.approved ?? 0) : 0;
  const pendingN = index ? (index.buckets.pending ?? 0) : 0;
  const disapprovedN = index ? (index.buckets.disapproved ?? 0) : 0;
  const totalN = approvedN + pendingN + disapprovedN;
  const typeRows = index ? index.byType.filter((t) => t.n > 0) : [];
  const typeMax = Math.max(1, ...typeRows.map((t) => t.n));
  const officeRows = index ? index.byOffice.filter((o) => o.n > 0) : [];
  const officeMax = Math.max(1, ...officeRows.map((o) => o.n));
  const monthMax = index ? Math.max(1, ...index.byMonth.map((m) => m.n)) : 1;

  return (
    <div className="space-y-6">
      <Card className="print:border-0">
        <CardHeader className="px-4 sm:px-6">
          <h1 className="text-2xl font-semibold">Reports</h1>
          <CardDescription className="mt-1">
            Counts and logs for your scope. Export as CSV or Excel, or print to PDF.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
            <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:flex-wrap sm:items-end">
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="block">From</span>
                <input
                  type="date"
                  name="from"
                  aria-label="Received from"
                  className={`${fieldInline} w-full sm:w-auto`}
                  value={period.from}
                  onChange={(e) => setPeriod({ ...period, from: e.target.value })}
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="block">To</span>
                <input
                  type="date"
                  name="to"
                  aria-label="Received to"
                  className={`${fieldInline} w-full sm:w-auto`}
                  value={period.to}
                  onChange={(e) => setPeriod({ ...period, to: e.target.value })}
                />
              </label>
              {(period.from || period.to) && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="col-span-2 min-h-11 sm:col-span-1"
                  onClick={() => setPeriod({ from: "", to: "" })}
                >
                  Clear
                </Button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period presets">
              {presets.map((p) => {
                const activePreset = period.from === p.from && period.to === p.to;
                return (
                  <Button
                    key={p.label}
                    size="sm"
                    variant={activePreset ? "default" : "outline"}
                    aria-pressed={activePreset}
                    className="min-h-11 sm:min-h-9"
                    onClick={() => setPeriod({ from: p.from, to: p.to })}
                  >
                    {p.label}
                  </Button>
                );
              })}
            </div>
          </div>

          {index && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <a
                  href={`#/documents?${new URLSearchParams({ view: "all", ...periodParams() }).toString()}`}
                  className="block rounded-lg border px-4 py-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <p className="text-xs font-medium text-muted-foreground">Total in period</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{totalN.toLocaleString()}</p>
                </a>
                {(
                  [
                    { key: "approved", label: "Approved", dot: "bg-approved", n: approvedN },
                    { key: "pending", label: "Pending", dot: "bg-pending", n: pendingN },
                    { key: "disapproved", label: "Disapproved", dot: "bg-disapproved", n: disapprovedN },
                  ] as const
                ).map((b) => {
                  const qs = new URLSearchParams({ view: "all", status: b.key, ...periodParams() });
                  return (
                    <a
                      key={b.key}
                      href={`#/documents?${qs.toString()}`}
                      className="block rounded-lg border px-4 py-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <span aria-hidden className={`size-2 rounded-full ${b.dot}`} />
                        {b.label}
                      </p>
                      <p className="mt-1 flex items-baseline justify-between gap-2">
                        <span className="text-2xl font-semibold tabular-nums">{b.n.toLocaleString()}</span>
                        {totalN > 0 && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {Math.round((b.n / totalN) * 100)}%
                          </span>
                        )}
                      </p>
                    </a>
                  );
                })}
              </div>

              <div className="grid items-start gap-6 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <p className="text-sm font-medium">By outcome</p>
                  <p className="text-xs text-muted-foreground">
                    {period.from || period.to
                      ? "Counted over the period above."
                      : "Every document in your scope."}
                  </p>
                  <div className="mt-2">
                    <RollupBars
                      height={180}
                      data={[
                        { key: "approved", label: "Approved", value: approvedN },
                        { key: "pending", label: "Pending", value: pendingN },
                        { key: "disapproved", label: "Disapproved", value: disapprovedN },
                      ]}
                    />
                  </div>
                </div>

                <div className="grid gap-6 md:grid-cols-3 lg:col-span-7">
                  <div>
                    <p className="text-sm font-medium">By document type</p>
                    {typeRows.length > 0 ? (
                      <ul className="mt-3 space-y-2.5 text-sm">
                        {typeRows.map((t) => (
                          <li key={t.type_code} className="space-y-1">
                            <div className="flex justify-between gap-2">
                              <span>
                                {t.name} <span className="font-mono text-xs text-muted-foreground">{t.type_code}</span>
                              </span>
                              <span className="font-medium tabular-nums">{t.n}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div className="h-full bg-primary" style={{ width: `${(t.n / typeMax) * 100}%` }} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        {index.byType.length === 0
                          ? "No document types exist yet. Add them under Maintenance."
                          : "Nothing was received in this period."}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-sm font-medium">By office</p>
                    {officeRows.length > 0 ? (
                      <ul className="mt-3 space-y-2.5 text-sm">
                        {officeRows.map((o) => (
                          <li key={o.office} className="space-y-1">
                            <div className="flex justify-between gap-2">
                              <span>{o.office}</span>
                              <span className="font-medium tabular-nums">{o.n}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div className="h-full bg-primary" style={{ width: `${(o.n / officeMax) * 100}%` }} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        Nothing was raised by an office in this period.
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-sm font-medium">By month received</p>
                    {index.byMonth.length > 0 ? (
                      <ul className="mt-3 space-y-2.5 text-sm">
                        {index.byMonth.map((m) => (
                          <li key={m.ym} className="space-y-1">
                            <div className="flex justify-between gap-2">
                              <span className="font-mono text-xs">{m.ym}</span>
                              <span className="font-medium tabular-nums">{m.n}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div className="h-full bg-primary" style={{ width: `${(m.n / monthMax) * 100}%` }} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">Nothing received in this period.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-4 px-4 sm:px-6">
          <div className="hidden border-b pb-2 text-xs text-muted-foreground print:block">
            MAFAR Document Management · {meta.label} ·{" "}
            {period.from || period.to
              ? `Period ${period.from || "start"} to ${period.to || today}`
              : "All dates"}{" "}
            · Printed {today}
          </div>

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle>{meta.label}</CardTitle>
              <CardDescription className="mt-1">{meta.why}</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button asChild size="sm" variant="outline" className="min-h-11 sm:min-h-9">
                <a href={`/api/reports/${kind}?${new URLSearchParams({ ...periodParams(), format: "csv" })}`} download>
                  Download CSV
                </a>
              </Button>
              <Button asChild size="sm" variant="outline" className="min-h-11 sm:min-h-9">
                <a href={`/api/reports/${kind}?${new URLSearchParams({ ...periodParams(), format: "excel" })}`} download>
                  Download Excel
                </a>
              </Button>
              <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" onClick={() => window.print()}>
                Print / Save PDF
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b pb-3 print:hidden" role="group" aria-label="Report type">
            {KINDS.map((k) => (
              <Button
                key={k.kind}
                size="sm"
                variant={k.kind === kind ? "default" : "outline"}
                aria-pressed={k.kind === kind}
                className="min-h-11 sm:min-h-9"
                onClick={() => setKind(k.kind)}
              >
                {k.label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="px-0">
          {state.kind === "loading" && <Loading what="Building the report." />}
          {state.kind === "error" && <Failed message={state.message} onRetry={reload} />}
          {ready && active.length === 0 && (
            <Empty
              title={period.from || period.to
                ? "No document was received in this period."
                : "This report has no rows yet."}
              next={
                period.from || period.to
                  ? "Widen the period, or clear it above."
                  : "It fills as documents are registered and routed. The CSV download is empty for the same reason."
              }
            />
          )}
          {ready && active.length > 0 && (
            <>
              <ul
                className="divide-y border-t sm:hidden print:hidden"
                aria-busy={(state.kind === "ready" && state.refreshing) || undefined}
              >
                {active.map((row, i) => {
                  const cols = ready.columns.filter((c) => !HIDDEN_COLUMNS.has(c));
                  if ("doc_code" in row && row.doc_code != null) {
                    const code = String(row.doc_code);
                    const subject = row.title ?? row.subject ?? "";
                    const statusVal = row.status != null ? String(row.status) : null;
                    const bucketVal = typeof row.rollup_bucket === "string" ? row.rollup_bucket : null;
                    const metaCols = cols.filter((c) => c !== "doc_code" && c !== "title" && c !== "subject" && c !== "status");
                    return (
                      <li key={i} className="space-y-1.5 px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href={`#/documents/${code}`}
                            className="font-mono text-xs font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                          >
                            {code}
                          </a>
                          {statusVal && bucketVal && <StatusBadge status={statusVal} bucket={bucketVal} />}
                        </div>
                        {subject !== "" && (
                          <p className="text-sm font-medium leading-snug">
                            <a
                              href={`#/documents/${code}`}
                              className="outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                            >
                              {String(subject)}
                            </a>
                          </p>
                        )}
                        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                          {metaCols.map((c) => (
                            <div key={c} className="min-w-0">
                              <dt className="text-muted-foreground">{COLUMN_LABELS[c] ?? c.replace(/_/g, " ")}</dt>
                              <dd className="truncate tabular-nums">
                                {row[c] == null || row[c] === "" ? "none" : String(row[c])}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </li>
                    );
                  }
                  const lead = cols[0];
                  const rest = cols.slice(1);
                  return (
                    <li key={i} className="space-y-1.5 px-4 py-3">
                      {lead && (
                        <p className="text-sm font-medium">
                          {row[lead] == null || row[lead] === "" ? "none" : String(row[lead])}
                        </p>
                      )}
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                        {rest.map((c) => (
                          <div key={c}>
                            <dt className="text-muted-foreground">{COLUMN_LABELS[c] ?? c.replace(/_/g, " ")}</dt>
                            <dd className="font-medium tabular-nums">
                              {row[c] == null || row[c] === "" ? "none" : String(row[c])}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  );
                })}
              </ul>

              <div
                className="hidden overflow-x-auto px-6 sm:block print:block"
                aria-busy={(state.kind === "ready" && state.refreshing) || undefined}
              >
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      {ready.columns.filter((c) => !HIDDEN_COLUMNS.has(c)).map((c) => (
                        <th key={c} scope="col" className="py-2 pr-4 font-medium whitespace-nowrap">
                          {COLUMN_LABELS[c] ?? c.replace(/_/g, " ")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {active.map((row, i) => (
                      <tr key={i} className="border-b last:border-0 hover:bg-muted">
                        {ready.columns.filter((c) => !HIDDEN_COLUMNS.has(c)).map((c) => (
                          <td
                            key={c}
                            className={
                              "py-2.5 pr-4 " +
                              (c === "doc_code" ? "font-mono text-xs whitespace-nowrap" : "tabular-nums")
                            }
                          >
                            {c === "doc_code" && row[c] != null ? (
                              <a
                                href={`#/documents/${String(row[c])}`}
                                className="underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                              >
                                {String(row[c])}
                              </a>
                            ) : c === "status" && row[c] != null && typeof row.rollup_bucket === "string" ? (
                              <StatusBadge status={String(row[c])} bucket={row.rollup_bucket} />
                            ) : c === "priority" && row[c] !== "Usual" ? (
                              <span className="font-medium text-pending">{String(row[c])}</span>
                            ) : c === "still_owed" && Number(row[c]) > 0 ? (
                              <span className="font-medium text-pending">{String(row[c])}</span>
                            ) : row[c] == null || row[c] === "" ? (
                              <span className="text-muted-foreground">none</span>
                            ) : (
                              String(row[c])
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="px-4 py-3 text-xs text-muted-foreground sm:px-6" role="status">
                {state.kind === "ready" && state.refreshing
                  ? "Updating report."
                  : `${active.length} ${active.length === 1 ? "row" : "rows"}. Download CSV exports exactly this list.`}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
