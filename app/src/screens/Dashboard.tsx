import { dashboard, type SessionUser } from "@/api";
import { useResource } from "@/use-resource";
import { MonthlyTrend } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { StatusBadge, isOverdue } from "@/components/status";
import { go } from "@/router";
import { manilaToday } from "@/clock";

const BUCKETS = [
  { key: "approved", label: "Approved", dot: "bg-approved" },
  { key: "pending", label: "Pending", dot: "bg-pending" },
  { key: "disapproved", label: "Disapproved", dot: "bg-disapproved" },
] as const;

/**
 * S-02, the landing screen. The decision it exists for is "what is overdue and mine to act
 * on", so the worklist leads and the rollup chart supports it (SRS §6.4). Every number here
 * is a real server aggregate: a zero is a zero, and there is no placeholder metric anywhere
 * on this screen.
 */
export function Dashboard({ user }: { user: SessionUser }) {
  const [state, load] = useResource(() => dashboard(), [], "dashboard");
  const global = user.role === "R1" || user.role === "R2" || user.role === "R6";
  const board = state.kind === "ready" ? state.data : null;
  const today = manilaToday();
  const overdue = board?.queue.filter((r) => isOverdue(r.due_date, r.rollup_bucket, today)) ?? [];
  const waitingTotal = board ? board.queueCounts?.waiting ?? board.queue.length : 0;
  const overdueTotal = board ? board.queueCounts?.overdue ?? overdue.length : 0;
  const totalDocs = board
    ? board.buckets.approved + board.buckets.pending + board.buckets.disapproved
    : 0;
  const scope = global ? "all offices" : user.office ?? "your office";

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {board ? (
              <>
                {overdueTotal > 0 && (
                  <>
                    <span className="font-medium text-destructive tabular-nums">
                      {overdueTotal.toLocaleString()} overdue
                    </span>
                    {" · "}
                  </>
                )}
                {waitingTotal === 0
                  ? "Nothing waiting on your office."
                  : `${waitingTotal.toLocaleString()} ${waitingTotal === 1 ? "document" : "documents"} waiting on your office.`}{" "}
                Status totals for {scope}.
              </>
            ) : state.kind === "loading" ? (
              "Loading office queue and status totals."
            ) : (
              "Office queue and status totals could not be loaded."
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => go("/documents?view=incoming")}>
            Incoming
          </Button>
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => go("/documents?view=outgoing")}>
            Outgoing
          </Button>
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => go("/documents?view=released")}>
            Released
          </Button>
          {["R1", "R2", "R3", "R6"].includes(user.role) && (
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => go("/documents?view=coa")}>
              COA
            </Button>
          )}
          {user.role === "R1" && (
            <Button size="sm" className="min-h-11" onClick={() => go("/create")}>
              Create File
            </Button>
          )}
        </div>
      </div>

      {board ? (
        <>
          {/* Every status total is scoped to the heading above; office obligations stay separate. */}
          <section aria-label="Document status totals and office workload" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {BUCKETS.map((b) => {
              const count = board.buckets[b.key];
              const pct = totalDocs > 0 ? Math.round((count / totalDocs) * 100) : null;
              return (
                <a
                  key={b.key}
                  href={`#/documents?view=all&status=${b.key}`}
                  className="group block rounded-xl focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Card className="h-full py-0 hover:bg-muted/60">
                    <CardContent className="space-y-1.5 px-4 py-3 sm:px-6 sm:py-4">
                      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <span aria-hidden className={`size-2 shrink-0 rounded-full ${b.dot}`} />
                        {b.label}
                      </span>
                      <span className="block text-2xl leading-none font-semibold tabular-nums sm:text-[28px]">
                        {count.toLocaleString()}
                      </span>
                      <p className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground tabular-nums">
                        <span>{pct != null ? `${pct}% of ${totalDocs.toLocaleString()}` : "No records yet"}</span>
                        <span className="group-hover:text-foreground">View list</span>
                      </p>
                    </CardContent>
                  </Card>
                </a>
              );
            })}

            <a
              href="#/documents?view=incoming"
              className="group block rounded-xl focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full py-0 hover:bg-muted/60">
                <CardContent className="space-y-1.5 px-4 py-3 sm:px-6 sm:py-4">
                  <span className="block text-xs font-medium text-muted-foreground">Waiting on office</span>
                  <span className="block text-2xl leading-none font-semibold tabular-nums sm:text-[28px]">
                    {waitingTotal.toLocaleString()}
                  </span>
                  <p className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground tabular-nums">
                    <span className={overdueTotal > 0 ? "font-medium text-destructive" : undefined}>
                      {overdueTotal > 0 ? `${overdueTotal.toLocaleString()} overdue` : "None past due"}
                    </span>
                    <span className="group-hover:text-foreground">Open incoming</span>
                  </p>
                </CardContent>
              </Card>
            </a>
          </section>

          <div className="grid min-w-0 items-start gap-6 2xl:grid-cols-12">
            <Card className="@container min-w-0 2xl:col-span-7">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-4 sm:px-6">
                <div>
                  <CardTitle>Waiting on your office</CardTitle>
                  <CardDescription className="mt-1">
                    {overdueTotal > 0
                      ? `${overdueTotal.toLocaleString()} ${overdueTotal === 1 ? "document" : "documents"} past the due date.`
                      : "Nothing past its due date."}
                    {waitingTotal > board.queue.length
                      ? ` Showing the first ${board.queue.length} due soonest.`
                      : ""}
                  </CardDescription>
                </div>
                {board.queue.length > 0 && (
                  <a
                    href="#/documents?view=incoming"
                    className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Open incoming
                  </a>
                )}
              </CardHeader>

              <CardContent className="px-0">
                {board.queue.length === 0 ? (
                  <Empty
                    title="Nothing is waiting on your office."
                    next={
                      board.buckets.pending > 0
                        ? `${board.buckets.pending.toLocaleString()} pending ${board.buckets.pending === 1 ? "document is" : "documents are"} currently held by other offices.`
                        : "When a document is routed to your office and still needs action from it, the record shows up here."
                    }
                    action={
                      board.buckets.pending > 0
                        ? { label: "View pending documents", onClick: () => go("/documents?view=all&status=pending") }
                        : user.role === "R1"
                          ? { label: "Create File", onClick: () => go("/create") }
                          : undefined
                    }
                  />
                ) : (
                  <>
                    <ul className="divide-y border-t @4xl:hidden">
                      {board.queue.map((r) => (
                        <li key={r.id} className="space-y-1.5 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <a
                              href={`#/documents/${r.doc_code}`}
                              className="inline-flex min-h-11 items-center font-mono text-xs font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {r.doc_code}
                            </a>
                            <StatusBadge status={r.status} bucket={r.rollup_bucket} />
                          </div>
                          <p className="wrap-anywhere text-sm leading-snug font-medium">
                            <a
                              href={`#/documents/${r.doc_code}`}
                              className="hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {r.title}
                            </a>
                            {r.priority !== "Usual" && (
                              <span className="ml-2 text-xs font-medium text-pending">{r.priority}</span>
                            )}
                          </p>
                          <p className="wrap-anywhere text-xs text-muted-foreground tabular-nums">
                            {r.sender ?? "unknown office"} · Due {r.due_date ?? "no due date"}
                            {isOverdue(r.due_date, r.rollup_bucket, today) ? (
                              <span className="ml-1.5 font-medium text-destructive">· overdue</span>
                            ) : r.due_date === today && r.rollup_bucket === "pending" ? (
                              <span className="ml-1.5 font-medium text-pending">· due today</span>
                            ) : null}
                          </p>
                        </li>
                      ))}
                    </ul>

                    <div className="hidden overflow-x-auto @4xl:block">
                      <table className="w-full table-fixed text-sm">
                        <caption className="sr-only">Documents your office still owes action on</caption>
                        <thead>
                          <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                            <th scope="col" className="w-[48%] py-2 pl-4 pr-3 font-medium sm:pl-6">Document</th>
                            <th scope="col" className="hidden w-[22%] py-2 px-3 font-medium @5xl:table-cell">From</th>
                            <th scope="col" className="w-[24%] py-2 px-3 font-medium @5xl:w-[16%]">Due</th>
                            <th scope="col" className="w-[28%] py-2 pl-3 pr-4 font-medium sm:pr-6 @5xl:w-[14%]">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {board.queue.map((r) => (
                            <tr key={r.id} className="border-b last:border-0 hover:bg-muted">
                              <td className="py-2.5 pl-4 pr-3 sm:pl-6">
                                <a
                                  href={`#/documents/${r.doc_code}`}
                                  className="flex min-h-11 flex-col items-start justify-center underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <span className="font-mono text-xs font-medium whitespace-nowrap">{r.doc_code}</span>
                                  <span className="wrap-anywhere text-sm leading-snug">
                                    {r.title}
                                    {r.priority !== "Usual" && (
                                      <span className="ml-2 text-xs font-medium text-pending">{r.priority}</span>
                                    )}
                                  </span>
                                </a>
                              </td>
                              <td className="hidden wrap-anywhere py-2.5 px-3 text-muted-foreground @5xl:table-cell">
                                {r.sender ?? "unknown office"}
                              </td>
                              <td className="wrap-anywhere py-2.5 px-3 text-xs tabular-nums">
                                {r.due_date ?? <span className="text-muted-foreground">No due date</span>}
                                {isOverdue(r.due_date, r.rollup_bucket, today) ? (
                                  <span className="mt-1 block font-medium text-destructive">Overdue</span>
                                ) : r.due_date === today && r.rollup_bucket === "pending" ? (
                                  <span className="mt-1 block font-medium text-pending">Due today</span>
                                ) : null}
                              </td>
                              <td className="py-2.5 pl-3 pr-4 sm:pr-6">
                                <StatusBadge status={r.status} bucket={r.rollup_bucket} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="min-w-0 2xl:col-span-5">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-4 sm:px-6">
                <div>
                  <CardTitle>Registered per month</CardTitle>
                  <CardDescription className="mt-1">
                    Last twelve months, {global ? "all offices" : "your office"}. Lines use current status.
                  </CardDescription>
                </div>
                <a
                  href="#/reports"
                  className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Reports
                </a>
              </CardHeader>
              <CardContent className="min-w-0 px-4 sm:px-6">
                <MonthlyTrend data={board.trend} height={220} />
              </CardContent>
            </Card>
          </div>
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Waiting on your office</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {state.kind === "loading" ? (
              <Loading what="Loading documents and status counts." />
            ) : state.kind === "error" ? (
              <Failed message={state.message} onRetry={load} />
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
