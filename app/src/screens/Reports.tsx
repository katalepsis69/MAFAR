import { useState } from "react";
import { report, reportsIndex, type ReportKind } from "@/api";
import { useResource } from "@/use-resource";
import { manilaToday } from "@/clock";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { ReportTable } from "@/components/report-table";
import { fieldInline } from "@/components/field";
import { RollupBars } from "@/components/charts";

const KINDS: { kind: ReportKind; label: string; why: string }[] = [
  { kind: "incoming", label: "Incoming log", why: "Documents registered with direction incoming." },
  { kind: "outgoing", label: "Outgoing log", why: "Documents registered with direction outgoing." },
  { kind: "coa", label: "COA documents", why: "The types marked for the Commission on Audit." },
  { kind: "workload", label: "Per-office workload", why: "Held, still owed, acted and returned, per office." },
];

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
      <Card className="@container min-w-0 print:border-0">
        <CardHeader className="px-4 sm:px-6">
          <h1 className="text-2xl font-semibold">Reports</h1>
          <CardDescription className="mt-1">
            Document outcomes and office activity in your scope. Use one received-date range for the overview and logs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 px-4 sm:px-6">
          <div className="flex flex-wrap items-end gap-4 border-y py-4 print:hidden">
            <div className="grid w-full grid-cols-1 gap-3 @lg:w-auto @lg:grid-cols-2">
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="block">Received from</span>
                <input
                  type="date"
                  name="from"
                  aria-label="Received from"
                  className={`${fieldInline} w-full min-w-0`}
                  value={period.from}
                  onChange={(e) => setPeriod({ ...period, from: e.target.value })}
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="block">Received to</span>
                <input
                  type="date"
                  name="to"
                  aria-label="Received to"
                  className={`${fieldInline} w-full min-w-0`}
                  value={period.to}
                  onChange={(e) => setPeriod({ ...period, to: e.target.value })}
                />
              </label>
              {(period.from || period.to) && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-11 justify-self-start @lg:col-span-2"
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
                    className="min-h-11"
                    onClick={() => setPeriod({ from: p.from, to: p.to })}
                  >
                    {p.label}
                  </Button>
                );
              })}
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            Received: <span className="font-medium text-foreground tabular-nums">{period.from || period.to ? `${period.from || "Any start date"} to ${period.to || "Any end date"}` : "All dates"}</span>
            {" · "}Overview includes all document types in your scope.
          </p>

          {index && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
                <a
                  href={`#/documents?${new URLSearchParams({ view: "all", ...periodParams() }).toString()}`}
                   className="block rounded-lg border px-4 py-3 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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
                       className="block rounded-lg border px-4 py-3 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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

              <div className="grid items-start gap-6 @3xl:grid-cols-2">
                <section className="min-w-0 border-t pt-4">
                  <h2 className="text-sm font-semibold">By outcome</h2>
                  <p className="text-xs text-muted-foreground">
                    {period.from || period.to
                      ? "Counted over the period above."
                      : "Every document in your scope."}
                  </p>
                  <div className="mt-2">
                    <RollupBars
                      height={200}
                      data={[
                        { key: "approved", label: "Approved", value: approvedN },
                        { key: "pending", label: "Pending", value: pendingN },
                        { key: "disapproved", label: "Disapproved", value: disapprovedN },
                      ]}
                    />
                  </div>
                </section>

                  <section className="min-w-0 border-t pt-4">
                    <h2 className="text-sm font-semibold">By document type</h2>
                    {typeRows.length > 0 ? (
                      <ul className="mt-3 space-y-2.5 text-sm">
                        {typeRows.map((t) => (
                          <li key={t.type_code} className="space-y-1">
                            <div className="flex justify-between gap-3">
                              <span className="min-w-0 wrap-anywhere">
                                {t.name} <span className="font-mono text-xs text-muted-foreground">{t.type_code}</span>
                              </span>
                               <span className="shrink-0 font-medium tabular-nums">{t.n}</span>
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
                  </section>

                  <section className="min-w-0 border-t pt-4">
                    <h2 className="text-sm font-semibold">By sender office</h2>
                    {officeRows.length > 0 ? (
                      <ul className="mt-3 space-y-2.5 text-sm">
                        {officeRows.map((o) => (
                          <li key={o.office} className="space-y-1">
                            <div className="flex justify-between gap-3">
                              <span className="min-w-0 wrap-anywhere">{o.office}</span>
                              <span className="shrink-0 font-medium tabular-nums">{o.n}</span>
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
                  </section>

                  <section className="min-w-0 border-t pt-4">
                    <h2 className="text-sm font-semibold">By month received</h2>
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
                  </section>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="@container min-w-0">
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
              <CardTitle><h2 className="font-semibold">{meta.label}</h2></CardTitle>
              <CardDescription className="mt-1">{meta.why}</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button asChild size="sm" variant="outline" className="min-h-11">
                <a href={`/api/reports/${kind}?${new URLSearchParams({ ...periodParams(), format: "csv" })}`} download>
                  Download CSV
                </a>
              </Button>
              <Button asChild size="sm" variant="outline" className="min-h-11">
                <a href={`/api/reports/${kind}?${new URLSearchParams({ ...periodParams(), format: "excel" })}`} download>
                  Download Excel
                </a>
              </Button>
              <Button size="sm" variant="outline" className="min-h-11" onClick={() => window.print()}>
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
                className="min-h-11"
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
              <ReportTable rows={active} columns={ready.columns} refreshing={state.kind === "ready" && state.refreshing} label={meta.label} />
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
