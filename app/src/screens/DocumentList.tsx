import { useEffect, useRef, useState } from "react";
import { useResource } from "@/use-resource";
import { manilaToday } from "@/clock";
import { listDocuments, reference, type SessionUser } from "@/api";
import { QUICK, VIEWS, type View } from "@/nav";
import { go } from "@/router";
import { fieldInline } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { StatusBadge, isOverdue } from "@/components/status";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PAGE = 50;
const CLASSIFICATIONS = ["Public", "Confidential", "Restricted", "For Official Use Only"] as const;

const VIEW_TITLE: Record<View, { title: string; why: string }> = {
  all: { title: "All documents", why: "Every record your office may see." },
  incoming: {
    title: "Incoming",
    why: "Documents addressed to your office, whether or not you have acted on them.",
  },
  outgoing: { title: "Outgoing", why: "Documents raised by your office." },
  released: {
    title: "Released",
    why: "Approved documents that have physically left the office.",
  },
  coa: {
    title: "COA documents",
    why: "Budget, travel and financial reports, and contracts of service.",
  },
};

function docsHref(
  view: View,
  q: string,
  status?: string,
  from?: string,
  to?: string,
  tag?: string,
  typeCode?: string,
  classification?: string,
  officeId?: string,
) {
  const p = new URLSearchParams({ view });
  if (q) p.set("q", q);
  if (status) p.set("status", status);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (tag) p.set("tag", tag);
  if (typeCode) p.set("type", typeCode);
  if (classification) p.set("classification", classification);
  if (officeId) p.set("office_id", officeId);
  return `/documents?${p.toString()}`;
}

/**
 * S-02's four tabs and S-06 and S-07 are one component: four views of one table, not four
 * screens (01-screen-flow.md §6). Every query goes through the one scoped repository
 * function on the server, so this component cannot widen a user's reach by changing a
 * parameter (FR-AUTH-04, §7.6).
 */
export function DocumentList({
  user,
  view,
  q,
  status,
  from: initialFrom = "",
  to: initialTo = "",
  tag: initialTag = "",
  typeCode: initialType = "",
  classification: initialClassification = "",
  officeId: initialOfficeId = "",
  nav,
}: {
  user: SessionUser;
  view: View;
  q: string;
  status?: "pending" | "approved" | "disapproved";
  from?: string;
  to?: string;
  tag?: string;
  typeCode?: string;
  classification?: string;
  officeId?: string;
  /** The router's navigation counter: a re-submitted search re-navigates to the same
   *  address, and this is what makes the list reload instead of silently doing nothing. */
  nav: number;
}) {
  const [refs] = useResource(() => reference(), [], "reference");
  const [quick, setQuick] = useState<(typeof QUICK)[number]>("All");
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [rangeOwner, setRangeOwner] = useState({ from: initialFrom, to: initialTo });
  if (rangeOwner.from !== initialFrom || rangeOwner.to !== initialTo) {
    setRangeOwner({ from: initialFrom, to: initialTo });
    setFrom(initialFrom);
    setTo(initialTo);
  }
  const [qDraft, setQDraft] = useState(q);
  const [qOwner, setQOwner] = useState(q);
  if (qOwner !== q) {
    setQOwner(q);
    setQDraft(q);
  }
  const qTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tagDraft, setTagDraft] = useState(initialTag);
  const [tag, setTag] = useState(initialTag);
  const [tagOwner, setTagOwner] = useState(initialTag);
  if (tagOwner !== initialTag) {
    setTagOwner(initialTag);
    setTagDraft(initialTag);
    setTag(initialTag);
  }
  const [typeCode, setTypeCode] = useState(initialType);
  const [typeOwner, setTypeOwner] = useState(initialType);
  if (typeOwner !== initialType) {
    setTypeOwner(initialType);
    setTypeCode(initialType);
  }
  const [classification, setClassification] = useState(initialClassification);
  const [classOwner, setClassOwner] = useState(initialClassification);
  if (classOwner !== initialClassification) {
    setClassOwner(initialClassification);
    setClassification(initialClassification);
  }
  const [officeId, setOfficeId] = useState(initialOfficeId);
  const [officeOwner, setOfficeOwner] = useState(initialOfficeId);
  if (officeOwner !== initialOfficeId) {
    setOfficeOwner(initialOfficeId);
    setOfficeId(initialOfficeId);
  }
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (tagDraft === tag) return;
    const t = setTimeout(() => {
      setTag(tagDraft);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [tagDraft, tag]);
  useEffect(() => () => {
    if (qTimer.current) clearTimeout(qTimer.current);
  }, []);
  // The view, status, or search term can change while this component stays mounted; keeping
  // the old page would fetch offset 150 of a result set the new term may not even have. Reset
  // during render, the pattern for state that tracks a prop, so no effect is involved.
  const [pageOwner, setPageOwner] = useState({
    view,
    q,
    status,
    initialFrom,
    initialTo,
    initialTag,
    initialType,
    initialClassification,
    initialOfficeId,
  });
  if (
    pageOwner.view !== view ||
    pageOwner.q !== q ||
    pageOwner.status !== status ||
    pageOwner.initialFrom !== initialFrom ||
    pageOwner.initialTo !== initialTo ||
    pageOwner.initialTag !== initialTag ||
    pageOwner.initialType !== initialType ||
    pageOwner.initialClassification !== initialClassification ||
    pageOwner.initialOfficeId !== initialOfficeId
  ) {
    setPageOwner({
      view,
      q,
      status,
      initialFrom,
      initialTo,
      initialTag,
      initialType,
      initialClassification,
      initialOfficeId,
    });
    setPage(0);
  }
  // The server accepts withdrawn=1 only from IT Personnel and the Director and ignores it
  // from everyone else, so the control is rendered for the two roles it can serve.
  const [withdrawn, setWithdrawn] = useState(false);
  const maySeeWithdrawn = user.role === "R2" || user.role === "R6";

  const cacheKey = `docs:${view}:${status ?? ""}:${q}:${from}:${to}:${tag.trim()}:${typeCode}:${classification}:${officeId}:${quick}:${withdrawn}:${page}`;
  const [state, load] = useResource(async () => {
    const params: Record<string, string> = { limit: String(PAGE), offset: String(page * PAGE) };
    if (q) params.q = q;
    if (status) params.status = status;
    if (from) params.from = from;
    if (to) params.to = to;
    if (tag.trim()) params.tag = tag.trim();
    if (typeCode) params.type = typeCode;
    if (classification) params.classification = classification;
    if (officeId) params.office_id = officeId;
    if (view === "incoming") params.to_me = "1";
    if (view === "outgoing") params.from_me = "1";
    if (view === "released") params.status_code = "released";
    if (view === "coa") params.coa = "1";
    if (quick !== "All") params.priority = quick;
    if (withdrawn) params.withdrawn = "1";
    return (await listDocuments(params)).documents;
  }, [view, q, status, from, to, tag, typeCode, classification, officeId, quick, page, withdrawn, nav], cacheKey);

  const meta = VIEW_TITLE[view];
  const rows = state.kind === "ready" ? state.data : [];
  const today = manilaToday();
  const hasFilters = Boolean(
    qDraft.trim() ||
      status ||
      from ||
      to ||
      tagDraft.trim() ||
      typeCode ||
      classification ||
      officeId ||
      quick !== "All" ||
      withdrawn,
  );
  const currentUrl = (nextQ = q, nextStatus: string | undefined = status) =>
    docsHref(view, nextQ, nextStatus, from, to, tag.trim(), typeCode, classification, officeId);

  function resetLocalFilters() {
    if (qTimer.current) clearTimeout(qTimer.current);
    setQuick("All");
    setFrom("");
    setTo("");
    setQDraft("");
    setTagDraft("");
    setTag("");
    setTypeCode("");
    setClassification("");
    setOfficeId("");
    setWithdrawn(false);
    setPage(0);
  }

  function clearAll() {
    resetLocalFilters();
    if (
      q ||
      status ||
      initialFrom ||
      initialTo ||
      initialTag ||
      initialType ||
      initialClassification ||
      initialOfficeId
    ) {
      go(docsHref(view, "", undefined));
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 px-4 sm:px-6">
        {/* The views are tabs of one table (docs/01 §6), reached here instead of five sidebar
            rows; the COA tab hides from the two roles the old nav entry hid it from. */}
        <nav aria-label="Document views" className="flex flex-wrap gap-1.5 border-b pb-3 print:hidden">
          {VIEWS.filter((v) => v !== "coa" || ["R1", "R2", "R3", "R6"].includes(user.role)).map((v) => (
            <a
              key={v}
              href={`#${docsHref(v, "", undefined)}`}
              aria-current={v === view ? "true" : undefined}
              onClick={() => resetLocalFilters()}
              className={
                "inline-flex min-h-11 items-center rounded-md px-2.5 py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:px-3 sm:text-sm " +
                (v === view
                  ? "bg-primary font-medium text-primary-foreground"
                  : "border border-transparent hover:bg-muted")
              }
            >
              {VIEW_TITLE[v].title}
            </a>
          ))}
        </nav>

        <div className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">{meta.title}</h1>
            <CardDescription className="mt-1">{meta.why}</CardDescription>
            {q && (
              <CardDescription className="mt-1">
                Matching '{q}'.{" "}
                <a href={`#${currentUrl("", status)}`} className="underline">
                  Clear the search
                </a>
              </CardDescription>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 print:hidden">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Priority filter">
              {QUICK.map((p) => (
                <Button
                  key={p}
                  size="sm"
                  variant={quick === p ? "default" : "outline"}
                  aria-pressed={quick === p}
                  className="min-h-11 sm:min-h-9"
                  onClick={() => {
                    setQuick(p);
                    setPage(0);
                  }}
                >
                  {p}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {maySeeWithdrawn && (
                <Button
                  size="sm"
                  variant={withdrawn ? "default" : "outline"}
                  aria-pressed={withdrawn}
                  className="min-h-11 sm:min-h-9"
                  onClick={() => {
                    setWithdrawn((v) => !v);
                    setPage(0);
                  }}
                >
                  Include withdrawn
                </Button>
              )}
              <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" onClick={() => window.print()}>
                Print this list
              </Button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end print:hidden">
          <label className="block min-w-0 flex-1 space-y-1 text-xs text-muted-foreground sm:min-w-48 sm:max-w-64">
            <span className="block">Keyword or code</span>
            <input
              type="text"
              aria-label="Filter by keyword or code"
              placeholder="Subject, office, date, or code"
              className={`${fieldInline} w-full`}
              value={qDraft}
              onChange={(e) => {
                const next = e.target.value;
                setQDraft(next);
                if (qTimer.current) clearTimeout(qTimer.current);
                qTimer.current = setTimeout(() => go(currentUrl(next.trim(), status)), 300);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (qTimer.current) clearTimeout(qTimer.current);
                  go(currentUrl(qDraft.trim(), status));
                }
              }}
            />
          </label>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Status</span>
            <select
              aria-label="Status"
              className={`${fieldInline} w-full sm:w-auto`}
              value={status ?? ""}
              onChange={(e) => go(currentUrl(q, e.target.value || undefined))}
            >
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="disapproved">Disapproved</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Type</span>
            <select
              aria-label="Document type"
              className={`${fieldInline} w-full sm:w-auto`}
              value={typeCode}
              onChange={(e) => {
                setTypeCode(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All types</option>
              {(refs.kind === "ready" ? refs.data.types : []).map((t) => (
                <option key={t.type_code} value={t.type_code}>
                  {t.name} ({t.prefix})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Classification</span>
            <select
              aria-label="Classification"
              className={`${fieldInline} w-full sm:w-auto`}
              value={classification}
              onChange={(e) => {
                setClassification(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All classifications</option>
              {CLASSIFICATIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Office</span>
            <select
              aria-label="Office"
              className={`${fieldInline} w-full sm:max-w-52`}
              value={officeId}
              onChange={(e) => {
                setOfficeId(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All offices</option>
              {(refs.kind === "ready" ? refs.data.offices : []).map((o) => (
                <option key={o.id} value={String(o.id)}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3 sm:contents">
            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">Received from</span>
              <input
                type="date"
                aria-label="Received from"
                className={`${fieldInline} w-full sm:w-auto`}
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(0);
                }}
              />
            </label>

            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">Received to</span>
              <input
                type="date"
                aria-label="Received to"
                className={`${fieldInline} w-full sm:w-auto`}
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(0);
                }}
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Tag</span>
            <input
              type="text"
              aria-label="Tag"
              placeholder="e.g. budget"
              className={`${fieldInline} w-full sm:w-auto`}
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setTag(tagDraft);
                  setPage(0);
                }
              }}
            />
          </label>

          {hasFilters && (
            <Button size="sm" variant="ghost" className="min-h-11" onClick={clearAll}>
              Clear filters
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="px-0">
        {state.kind === "loading" && <Loading what="Loading documents." />}
        {state.kind === "error" && <Failed message={state.message} onRetry={load} />}
        {state.kind === "ready" && rows.length === 0 && (
          <Empty
            title={hasFilters ? "No documents match these filters." : "Nothing in this view yet."}
            next={
              hasFilters
                ? "Clear the search or filters, or switch to another view."
                : "This list fills as documents are registered and routed."
            }
            action={
              hasFilters
                ? { label: "Clear filters", onClick: clearAll }
                : user.role === "R1"
                  ? { label: "Create File", onClick: () => go("/create") }
                  : undefined
            }
          />
        )}

        {state.kind === "ready" && rows.length > 0 && (
          <>
            <ul className="divide-y border-t sm:hidden print:hidden" aria-busy={state.refreshing || undefined}>
              {rows.map((r) => (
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
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {r.sender ?? "unknown office"} · Received {r.received_date}
                    {r.due_date ? ` · Due ${r.due_date}` : ""}
                    {r.priority !== "Usual" && <span className="ml-1.5 font-medium text-pending">· {r.priority}</span>}
                    {r.is_withdrawn === 1 && <span className="ml-1.5 font-medium text-destructive">· withdrawn</span>}
                    {isOverdue(r.due_date, r.rollup_bucket, today) ? (
                      <span className="ml-1.5 font-medium text-destructive">· overdue</span>
                    ) : r.due_date === today && r.rollup_bucket === "pending" ? (
                      <span className="ml-1.5 font-medium text-pending">· due today</span>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto sm:block print:block" aria-busy={state.refreshing || undefined}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-px pl-6">Doc. Code</TableHead>
                    <TableHead className="min-w-52">Subject</TableHead>
                    <TableHead className="hidden md:table-cell print:table-cell">From</TableHead>
                    <TableHead className="hidden w-px lg:table-cell print:table-cell">Received</TableHead>
                    <TableHead className="w-px">Due</TableHead>
                    <TableHead className="w-px pr-6">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="pl-6 font-mono text-xs whitespace-nowrap">
                        <a
                          href={`#/documents/${r.doc_code}`}
                          className="underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          {r.doc_code}
                        </a>
                      </TableCell>
                      <TableCell className="max-w-[26rem] whitespace-normal">
                        <a
                          href={`#/documents/${r.doc_code}`}
                          title={r.title}
                          className="outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          {r.title}
                        </a>
                        {r.priority !== "Usual" && (
                          <span className="ml-2 text-xs text-pending">{r.priority}</span>
                        )}
                        {r.is_withdrawn === 1 && (
                          <span className="ml-2 text-xs text-destructive">withdrawn</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden md:table-cell print:table-cell text-muted-foreground">
                        {r.sender ?? "unknown office"}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell print:table-cell tabular-nums">{r.received_date}</TableCell>
                      <TableCell className="tabular-nums">
                        {r.due_date ?? <span className="text-muted-foreground">none</span>}
                        {isOverdue(r.due_date, r.rollup_bucket, today) ? (
                          <span className="ml-2 text-xs font-medium text-destructive">overdue</span>
                        ) : r.due_date === today && r.rollup_bucket === "pending" ? (
                          <span className="ml-2 text-xs font-medium text-pending">due today</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="pr-6">
                        <StatusBadge status={r.status} bucket={r.rollup_bucket} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 print:hidden">
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 sm:min-h-9"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </Button>
                <span className="text-sm tabular-nums text-muted-foreground">Page {page + 1}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 sm:min-h-9"
                  disabled={rows.length < PAGE}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
              {/* Numbered pages rather than infinite scroll, because staff cite page numbers
                  to each other and a printed list must match the screen. */}
              <span className="text-xs tabular-nums text-muted-foreground" role="status">
                {state.refreshing
                  ? "Updating list."
                  : `${rows.length} ${rows.length === 1 ? "document" : "documents"} on this page${rows.length === PAGE ? " (more may follow)" : ""}`}
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
