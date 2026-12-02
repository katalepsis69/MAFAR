import { useState } from "react";
import { auditLog } from "@/api";
import { useResource } from "@/use-resource";
import { manilaStamp } from "@/clock";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { fieldInline } from "@/components/field";
import { cn } from "cn";

/** The columns the screen shows, in order, under human names. The raw row carries more. */
const COLUMNS: { key: string; label: string }[] = [
  { key: "id", label: "#" },
  { key: "event_at_utc", label: "When" },
  { key: "username", label: "User" },
  { key: "role_snapshot", label: "Role" },
  { key: "action_type", label: "Action" },
  { key: "doc_code", label: "Doc. code" },
  { key: "ip", label: "IP address" },
  { key: "success", label: "Result" },
];

const ACTION_LABELS: Record<string, string> = {
  LOGIN: "Signed in",
  LOGIN_DEACTIVATED: "Sign in refused, account deactivated",
  LOGIN_LOCKED_OUT: "Sign in refused, locked out",
  LOGOUT: "Signed out",
  DOCUMENT_CREATE: "Registered a document",
  DOCUMENT_EDIT: "Edited details",
  DOCUMENT_TRANSITION: "Changed status",
  DOCUMENT_WITHDRAW: "Withdrew record",
  ATTACHMENT_ADD: "Added attachments",
  FILE_ACCESS: "Opened an attachment",
  NOTIFICATION_SEND: "Sent a notification",
  NOTIFICATION_SWEEP: "Sent due-date alerts",
  ACCOUNT_CREATE: "Created an account",
  ACCOUNT_UPDATE: "Updated an account",
  ACCOUNT_DEACTIVATE: "Deactivated an account",
  ACCOUNT_REACTIVATE: "Reactivated an account",
  OFFICE_SAVE: "Saved an office",
  TYPE_CREATE: "Added a document type",
  TYPE_UPDATE: "Updated a document type",
  PASSWORD_CHANGE: "Changed password",
  BACKUP_SNAPSHOT: "Wrote a backup snapshot",
  SCAN_UNREGISTERED: "Scanned an unknown code",
};

function cell(r: Record<string, string | number | null>, key: string): string {
  const v = r[key];
  if (v == null) return "";
  if (key === "event_at_utc") return manilaStamp(String(v));
  if (key === "action_type") return ACTION_LABELS[String(v)] ?? String(v);
  if (key === "success") return v === 1 ? "ok" : "refused";
  return String(v);
}

/**
 * The audit trail view (FR-ADM-03). Read and filter only: no route in this application can
 * update or delete an audit row, which is the whole point of keeping one (FR-AUD-02,
 * FR-AUD-04). Session identifiers appear as the stored hash, never as a usable token (§6.2).
 */
export function Audit() {
  const [draft, setDraft] = useState({ doc_code: "", action: "", from: "", to: "" });
  const [applied, setApplied] = useState({ doc_code: "", action: "", from: "", to: "" });
  const [page, setPage] = useState(0);

  const cacheKey = `audit:${applied.doc_code}:${applied.action}:${applied.from}:${applied.to}:${page}`;
  const [state, reload] = useResource(async () => {
    const params: Record<string, string> = { limit: "100", offset: String(page * 100) };
    for (const [k, v] of Object.entries(applied)) if (v) params[k] = v;
    return (await auditLog(params)).rows;
  }, [applied, page], cacheKey);

  const rows = state.kind === "ready" ? state.data : [];

  return (
    <Card>
      <CardHeader className="px-4 sm:px-6">
        <h1 className="text-2xl font-semibold">Audit trail</h1>
        <CardDescription className="mt-1">
          Every sign-in, registration, status change and administrative action, newest first.
          Rows here can never be edited or deleted.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4 px-4 sm:px-6">
        <form
          className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            setApplied(draft);
          }}
        >
          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Document code</span>
            <input
              className={cn(fieldInline, "w-full font-mono text-xs sm:w-56")}
              type="text"
              name="doc_code"
              placeholder="MAFAR-..."
              value={draft.doc_code}
              onChange={(e) => setDraft({ ...draft, doc_code: e.target.value })}
            />
          </label>

          <label className="block space-y-1 text-xs text-muted-foreground">
            <span className="block">Action type</span>
            <select
              className={cn(fieldInline, "w-full sm:w-56")}
              name="action"
              value={draft.action}
              onChange={(e) => {
                const next = { ...draft, action: e.target.value };
                setDraft(next);
                setApplied(next);
                setPage(0);
              }}
            >
              <option value="">All actions</option>
              {Object.entries(ACTION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3 sm:contents">
            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">From date</span>
              <input
                className={cn(fieldInline, "w-full sm:w-40")}
                type="date"
                name="from"
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </label>

            <label className="block space-y-1 text-xs text-muted-foreground">
              <span className="block">To date</span>
              <input
                className={cn(fieldInline, "w-full sm:w-40")}
                type="date"
                name="to"
                value={draft.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:contents">
            <Button type="submit" className="min-h-11">
              Filter
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => {
                const empty = { doc_code: "", action: "", from: "", to: "" };
                setDraft(empty);
                setApplied(empty);
                setPage(0);
              }}
            >
              Clear
            </Button>
          </div>
        </form>

        {state.kind === "loading" && <Loading what="Loading the audit trail." />}
        {state.kind === "error" && <Failed message={state.message} onRetry={reload} />}
        {state.kind === "ready" && rows.length === 0 && (
          <Empty
            title="No audit rows match this filter."
            next="Clear it to see the most recent hundred events."
          />
        )}
        {state.kind === "ready" && rows.length > 0 && (
          <>
            <ul className="divide-y rounded-md border sm:hidden" aria-busy={state.refreshing || undefined}>
              {rows.map((r, i) => (
                <li key={String(r.id) || i} className="space-y-1 px-3 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="tabular-nums text-muted-foreground">
                      #{cell(r, "id")} · {cell(r, "event_at_utc")}
                    </span>
                    <span className={r.success === 1 ? "font-medium text-approved" : "font-medium text-destructive"}>
                      {cell(r, "success")}
                    </span>
                  </div>
                  <p className="font-medium">
                    {cell(r, "action_type")}
                    {r.doc_code && (
                      <>
                        {" · "}
                        <a
                          href={`#/documents/${String(r.doc_code)}`}
                          className="font-mono text-xs font-normal underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                        >
                          {String(r.doc_code)}
                        </a>
                      </>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {cell(r, "username") || "unknown"}
                    {r.role_snapshot ? ` (${cell(r, "role_snapshot")})` : ""}
                    {r.ip ? ` · ${cell(r, "ip")}` : ""}
                  </p>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto rounded-md border sm:block" aria-busy={state.refreshing || undefined}>
              <table className="w-full text-sm">
                <caption className="sr-only">Audit events, newest first</caption>
                <thead>
                  <tr className="border-b bg-muted text-left text-xs text-muted-foreground">
                    {COLUMNS.map((c) => (
                      <th key={c.key} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={String(r.id) || i} className="border-b last:border-0 hover:bg-muted">
                      {COLUMNS.map((c) => (
                        <td
                          key={c.key}
                          className={
                            "px-3 py-2 align-top " +
                            (c.key === "doc_code"
                              ? "font-mono text-xs whitespace-nowrap"
                              : c.key === "username" || c.key === "ip"
                                ? "whitespace-nowrap"
                                : "tabular-nums")
                          }
                        >
                          {c.key === "doc_code" && r.doc_code ? (
                            <a
                              href={`#/documents/${String(r.doc_code)}`}
                              className="underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40"
                            >
                              {String(r.doc_code)}
                            </a>
                          ) : c.key === "success" ? (
                            <span className={r.success === 1 ? "text-approved" : "font-medium text-destructive"}>
                              {cell(r, c.key)}
                            </span>
                          ) : (
                            cell(r, c.key)
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  disabled={rows.length < 100}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
              <span className="text-xs tabular-nums text-muted-foreground" role="status">
                {state.refreshing
                  ? "Updating audit trail."
                  : `${rows.length} ${rows.length === 1 ? "row" : "rows"} on this page`}
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
