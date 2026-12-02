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

  if (state.kind === "loading") {
    return (
      <Card>
        <CardContent className="p-0">
          <Loading what="Loading documents and status counts." />
        </CardContent>
      </Card>
    );
  }

  if (state.kind === "error") {
    return (
      <Card>
        <CardContent className="p-0">
          <Failed message={state.message} onRetry={load} />
        </CardContent>
      </Card>
    );
  }

  const board = state.data;
  const today = manilaToday();
  const overdue = board.queue.filter((r) => isOverdue(r.due_date, r.rollup_bucket, today));
  const waitingTotal = board.queueCounts?.waiting ?? board.queue.length;
  const overdueTotal = board.queueCounts?.overdue ?? overdue.length;
  const totalDocs = board.buckets.approved + board.buckets.pending + board.buckets.disapproved;
  const global = user.role === "R1" || user.role === "R2" || user.role === "R6";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {overdueTotal > 0 && (
              <>
                <span className="font-medium text-destructive tabular-nums">
                  {overdueTotal.toLocaleString()} overdue
                </span>
                {" · "}
              </>
            )}
            {waitingTotal === 0
              ? totalDocs > 0
                ? `${totalDocs.toLocaleString()} ${totalDocs === 1 ? "document" : "documents"} in scope, none waiting on your office.`
                : "Nothing waiting on your office."
              : `${waitingTotal.toLocaleString()} ${waitingTotal === 1 ? "document" : "documents"} waiting on your office.`}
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

      {/* Clickable rollup links: every status card opens the matching filtered list instead of
          stranding static counts above a chart. */}
      <section aria-label="Document status totals" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {BUCKETS.map((b) => {
          const count = board.buckets[b.key];
          const pct = totalDocs > 0 ? Math.round((count / totalDocs) * 100) : null;
          return (
            <a
              key={b.key}
              href={`#/documents?view=all&status=${b.key}`}
              className="group block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Card className="h-full py-0 hover:bg-muted/60">
                <CardContent className="space-y-1.5 px-4 py-3 sm:px-6 sm:py-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground sm:gap-2">
                      <span aria-hidden className={`size-2 shrink-0 rounded-full ${b.dot}`} />
                      {b.label}
                    </span>
                    <span className="text-2xl leading-none font-semibold tabular-nums sm:text-[28px]">
                      {count.toLocaleString()}
                    </span>
                  </div>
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
          className="group block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Card className="h-full py-0 hover:bg-muted/60">
            <CardContent className="space-y-1.5 px-4 py-3 sm:px-6 sm:py-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Waiting on office</span>
                <span className="text-2xl leading-none font-semibold tabular-nums sm:text-[28px]">
                  {waitingTotal.toLocaleString()}
                </span>
              </div>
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

      {/* Worklist leads on the primary track; the compact 12-month trend sits beside it so
          both stay visible above the fold on desktop. */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-6">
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
                className="text-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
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
                <ul className="divide-y border-t sm:hidden">
                  {board.queue.map((r) => (
                    <li key={r.id} className="space-y-1.5 px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <a
                          href={`#/documents/${r.doc_code}`}
                          className="font-mono text-xs font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          {r.doc_code}
                        </a>
                        <StatusBadge status={r.status} bucket={r.rollup_bucket} />
                      </div>
                      <p className="text-sm font-medium leading-snug">
                        <a
                          href={`#/documents/${r.doc_code}`}
                          className="outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          {r.title}
                        </a>
                        {r.priority !== "Usual" && (
                          <span className="ml-2 text-xs font-medium text-pending">{r.priority}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {r.sender ?? "unknown"} · Due {r.due_date ?? "none"}
                        {isOverdue(r.due_date, r.rollup_bucket, today) ? (
                          <span className="ml-1.5 font-medium text-destructive">· overdue</span>
                        ) : r.due_date === today && r.rollup_bucket === "pending" ? (
                          <span className="ml-1.5 font-medium text-pending">· due today</span>
                        ) : null}
                      </p>
                    </li>
                  ))}
                </ul>

                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Documents your office still owes action on</caption>
                    <thead>
                      <tr className="border-b text-left text-xs text-muted-foreground">
                        <th scope="col" className="w-px whitespace-nowrap py-2 pl-6 pr-3 font-medium">Doc. Code</th>
                        <th scope="col" className="py-2 px-3 font-medium">Subject</th>
                        <th scope="col" className="hidden py-2 px-3 font-medium xl:table-cell">From</th>
                        <th scope="col" className="w-px whitespace-nowrap py-2 px-3 font-medium">Due</th>
                        <th scope="col" className="w-px whitespace-nowrap py-2 pl-3 pr-6 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {board.queue.map((r) => (
                        <tr key={r.id} className="border-b last:border-0 hover:bg-muted">
                          <td className="py-2.5 pl-6 pr-3 font-mono text-xs whitespace-nowrap">
                            <a
                              href={`#/documents/${r.doc_code}`}
                              className="underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                            >
                              {r.doc_code}
                            </a>
                          </td>
                          <td className="max-w-[20rem] py-2.5 px-3">
                            <a
                              href={`#/documents/${r.doc_code}`}
                              title={r.title}
                              className="outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                            >
                              {r.title}
                            </a>
                            {r.priority !== "Usual" && (
                              <span className="ml-2 text-xs font-medium text-pending">{r.priority}</span>
                            )}
                          </td>
                          <td className="hidden py-2.5 px-3 text-muted-foreground xl:table-cell">{r.sender ?? "unknown"}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                            {r.due_date ?? <span className="text-muted-foreground">none</span>}
                            {isOverdue(r.due_date, r.rollup_bucket, today) ? (
                              <span className="ml-2 text-xs font-medium text-destructive">overdue</span>
                            ) : r.due_date === today && r.rollup_bucket === "pending" ? (
                              <span className="ml-2 text-xs font-medium text-pending">due today</span>
                            ) : null}
                          </td>
                          <td className="py-2.5 pl-3 pr-6 whitespace-nowrap">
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

        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-6">
            <div>
              <CardTitle>Registered per month</CardTitle>
              <CardDescription className="mt-1">
                Last twelve months, {global ? "all offices" : "your office only"}.
              </CardDescription>
            </div>
            <a
              href="#/reports"
              className="text-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              Reports
            </a>
          </CardHeader>
          <CardContent className="px-6">
            <MonthlyTrend data={board.trend} height={220} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
