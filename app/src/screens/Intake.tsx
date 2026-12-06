import { useState } from "react";
import {
  ApiError,
  createIntake,
  forwardIntake,
  listIntake,
  rejectIntake,
  type IntakeRequest,
  type SessionUser,
} from "@/api";
import { manilaStamp } from "@/clock";
import { go } from "@/router";
import { useResource } from "@/use-resource";
import { field } from "@/components/field";
import { Empty, Failed, Loading } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const STATUS_LABEL: Record<IntakeRequest["status"], string> = {
  r4_review: "At Municipal (R4)",
  forwarded_r1: "Forwarded to Central (R1)",
  registered: "Registered in DMS",
  rejected: "Returned",
};

const STATUS_BADGE: Record<IntakeRequest["status"], string> = {
  r4_review: "border-pending/40 bg-pending/10 text-pending",
  forwarded_r1: "border-primary/40 bg-primary/10 text-primary",
  registered: "border-approved/40 bg-approved/10 text-approved",
  rejected: "border-destructive/40 bg-destructive/10 text-destructive",
};

/**
 * Physical intake screen for R4 (log walk-in papers and forward to R1) and R1
 * (register forwarded requests into official MAFAR document tracking).
 */
export function Intake({ user }: { user: SessionUser }) {
  const isR4 = user.role === "R4";
  const isR1 = user.role === "R1";

  const [filter, setFilter] = useState<string>(() => (isR1 ? "forwarded_r1" : "all"));
  const [state, reload] = useResource(
    () => listIntake(filter === "all" ? undefined : filter),
    [filter],
    `intake:${filter}`,
  );

  // R4 walk-in form state
  const [requesterName, setRequesterName] = useState("");
  const [requesterPhone, setRequesterPhone] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [requestKind, setRequestKind] = useState<"Supplies" | "Documentation">("Documentation");
  const [subject, setSubject] = useState("");
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Printable claim slip + inline row actions
  const [slip, setSlip] = useState<IntakeRequest | null>(null);
  const [activeAction, setActiveAction] = useState<{
    code: string;
    mode: "forward" | "reject";
  } | null>(null);
  const [actionText, setActionText] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  async function submitIntake(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const res = await createIntake({
        requester_name: requesterName,
        requester_phone: requesterPhone,
        requester_email: requesterEmail,
        request_kind: requestKind,
        subject,
        details,
      });
      setSlip(res.request);
      setRequesterName("");
      setRequesterPhone("");
      setRequesterEmail("");
      setSubject("");
      setDetails("");
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        const mapped: Record<string, string> = {};
        for (const f of err.fields ?? []) mapped[f.path] = f.message;
        setFieldErrors(mapped);
      } else {
        setFormError("Could not log the physical request.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function runRowAction(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAction) return;
    setActionBusy(true);
    setActionError(null);
    try {
      if (activeAction.mode === "forward") {
        const res = await forwardIntake(activeAction.code, actionText);
        if (slip?.req_code === res.request.req_code) setSlip(res.request);
      } else {
        const res = await rejectIntake(activeAction.code, actionText);
        if (slip?.req_code === res.request.req_code) setSlip(res.request);
      }
      setActiveAction(null);
      setActionText("");
      reload();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Action failed.");
    } finally {
      setActionBusy(false);
    }
  }

  const rows = state.kind === "ready" ? state.data.requests : [];

  return (
    <div className="space-y-6">
      {isR4 && (
        <Card className="print:hidden">
          <CardHeader className="px-6">
            <h1 className="text-2xl font-semibold">Physical intake</h1>
            <CardDescription>
              Log a walk-in visitor&apos;s physical request for {user.office ?? "your office"}. No document files are uploaded here; forward screened requests to Central Records (R1).
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6">
            <form onSubmit={submitIntake} className="space-y-4">
              {formError && (
                <p className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive" role="alert">
                  {formError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <label htmlFor="intake-name" className="block space-y-1.5 text-sm font-medium">
                  Requester full name
                  <input
                    id="intake-name"
                    name="requester_name"
                    value={requesterName}
                    onChange={(e) => setRequesterName(e.target.value)}
                    required
                    className={field}
                    aria-invalid={Boolean(fieldErrors.requester_name)}
                  />
                  {fieldErrors.requester_name && (
                    <span className="block text-xs font-normal text-destructive" role="alert">
                      {fieldErrors.requester_name}
                    </span>
                  )}
                </label>

                <label htmlFor="intake-phone" className="block space-y-1.5 text-sm font-medium">
                  Phone number
                  <input
                    id="intake-phone"
                    name="requester_phone"
                    value={requesterPhone}
                    onChange={(e) => setRequesterPhone(e.target.value)}
                    placeholder="09171234567"
                    required
                    className={field}
                    aria-invalid={Boolean(fieldErrors.requester_phone)}
                  />
                  {fieldErrors.requester_phone && (
                    <span className="block text-xs font-normal text-destructive" role="alert">
                      {fieldErrors.requester_phone}
                    </span>
                  )}
                </label>

                <label htmlFor="intake-email" className="block space-y-1.5 text-sm font-medium">
                  Email (optional, for status updates)
                  <input
                    id="intake-email"
                    name="requester_email"
                    type="email"
                    value={requesterEmail}
                    onChange={(e) => setRequesterEmail(e.target.value)}
                    placeholder="requester@example.com"
                    className={field}
                    aria-invalid={Boolean(fieldErrors.requester_email)}
                  />
                  {fieldErrors.requester_email && (
                    <span className="block text-xs font-normal text-destructive" role="alert">
                      {fieldErrors.requester_email}
                    </span>
                  )}
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <label htmlFor="intake-kind" className="block space-y-1.5 text-sm font-medium">
                  Request kind
                  <select
                    id="intake-kind"
                    name="request_kind"
                    value={requestKind}
                    onChange={(e) => setRequestKind(e.target.value as "Supplies" | "Documentation")}
                    className={field}
                  >
                    <option value="Documentation">Documentation</option>
                    <option value="Supplies">Supplies</option>
                  </select>
                </label>

                <label htmlFor="intake-subject" className="block space-y-1.5 text-sm font-medium md:col-span-2">
                  Subject
                  <input
                    id="intake-subject"
                    name="subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Seedling allocation request / Certified land record"
                    required
                    className={field}
                    aria-invalid={Boolean(fieldErrors.subject)}
                  />
                  {fieldErrors.subject && (
                    <span className="block text-xs font-normal text-destructive" role="alert">
                      {fieldErrors.subject}
                    </span>
                  )}
                </label>
              </div>

              <label htmlFor="intake-details" className="block space-y-1.5 text-sm font-medium">
                Physical papers received / notes (optional)
                <textarea
                  id="intake-details"
                  name="details"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  rows={2}
                  className={field + " min-h-20 py-2"}
                />
              </label>

              <Button type="submit" disabled={saving} className="min-h-11">
                {saving ? "Logging intake" : "Issue tracking code"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {slip && (
        <Card className="border-primary/40">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 px-6">
            <div>
              <CardTitle className="text-base">Visitor Claim Slip</CardTitle>
              <CardDescription>
                Give this tracking code to the visitor so they can check progress at #/track.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-9" onClick={() => window.print()}>
                Print claim slip
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 sm:min-h-9"
                onClick={() => go(`/track?code=${encodeURIComponent(slip.req_code)}`)}
              >
                Open public tracker
              </Button>
              <Button type="button" size="sm" variant="ghost" className="min-h-11 sm:min-h-9" onClick={() => setSlip(null)}>
                Dismiss
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-6 px-6">
            <img
              src={`/api/intake/${encodeURIComponent(slip.req_code)}/qr`}
              alt={`Tracking QR for ${slip.req_code}`}
              className="size-28 rounded border bg-white p-1"
            />
            <div className="space-y-1 text-sm">
              <p className="font-mono text-xl font-bold">{slip.req_code}</p>
              <p className="font-medium">{slip.subject}</p>
              <p className="text-muted-foreground">
                {slip.requester_name} · {slip.request_kind} · {slip.office_name}
              </p>
              <p className="text-xs text-muted-foreground">Logged {manilaStamp(slip.created_at_utc)}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="print:hidden">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 px-6">
          <div>
            {!isR4 ? (
              <h1 className="text-2xl font-semibold">Physical intake queue</h1>
            ) : (
              <CardTitle className="text-lg">Office intake queue</CardTitle>
            )}
            <CardDescription>
              {isR1
                ? "Requests screened and forwarded by municipal offices (R4). Register each into official tracking and attach scanned pages."
                : "Requests logged at your office. Forward valid physical submissions to Central Records (R1) or return with a reason."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter intake status">
            {(
              [
                ["all", "All"],
                ["r4_review", "At Municipal (R4)"],
                ["forwarded_r1", "Waiting on R1"],
                ["registered", "Registered"],
                ["rejected", "Returned"],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                type="button"
                size="sm"
                variant={filter === val ? "default" : "outline"}
                className="min-h-11 sm:min-h-9"
                onClick={() => setFilter(val)}
                aria-pressed={filter === val}
              >
                {label}
              </Button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="px-0">
          {state.kind === "loading" && <Loading what="Loading intake requests." />}
          {state.kind === "error" && <Failed message={state.message} onRetry={reload} />}
          {state.kind === "ready" && rows.length === 0 && (
            <Empty
              title="No physical requests in this view."
              next={
                isR4
                  ? "Use the form above when a visitor submits physical papers at your office."
                  : "Requests forwarded by R4 municipal offices will appear here."
              }
            />
          )}
          {state.kind === "ready" && rows.length > 0 && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Tracking code</TableHead>
                    <TableHead scope="col">Subject &amp; requester</TableHead>
                    <TableHead scope="col">Office</TableHead>
                    <TableHead scope="col">Status</TableHead>
                    <TableHead scope="col">Logged</TableHead>
                    <TableHead scope="col">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs font-semibold whitespace-nowrap">
                        {r.req_code}
                        <span className="mt-0.5 block font-sans text-[11px] font-normal text-muted-foreground">
                          {r.request_kind}
                        </span>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{r.subject}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.requester_name} · {r.requester_phone}
                          {r.requester_email ? ` · ${r.requester_email}` : ""}
                        </p>
                        {r.r4_notes && (
                          <p className="mt-1 text-xs text-muted-foreground">R4 note: {r.r4_notes}</p>
                        )}
                        {r.rejection_reason && (
                          <p className="mt-1 text-xs text-destructive">Returned: {r.rejection_reason}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{r.office_name}</TableCell>
                      <TableCell>
                        <span
                          className={
                            "inline-flex rounded border px-2 py-0.5 text-xs font-medium " +
                            STATUS_BADGE[r.status]
                          }
                        >
                          {STATUS_LABEL[r.status]}
                        </span>
                        {r.doc_code && (
                          <a
                            href={`#/documents/${r.doc_code}`}
                            className="mt-1 block font-mono text-xs text-primary underline"
                          >
                            {r.doc_code}
                          </a>
                        )}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                        {manilaStamp(r.created_at_utc)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-2">
                          {isR4 && r.status === "r4_review" && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                className="min-h-11 sm:min-h-9"
                                onClick={() => {
                                  setActiveAction({ code: r.req_code, mode: "forward" });
                                  setActionText("");
                                  setActionError(null);
                                }}
                              >
                                Forward to R1
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="min-h-11 sm:min-h-9"
                                onClick={() => {
                                  setActiveAction({ code: r.req_code, mode: "reject" });
                                  setActionText("");
                                  setActionError(null);
                                }}
                              >
                                Return
                              </Button>
                            </>
                          )}
                          {isR1 && r.status === "forwarded_r1" && (
                            <Button
                              type="button"
                              size="sm"
                              className="min-h-11 sm:min-h-9"
                              onClick={() => go(`/create?intake=${encodeURIComponent(r.req_code)}`)}
                            >
                              Register into tracking
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-11 sm:min-h-9"
                            onClick={() => setSlip(r)}
                          >
                            Slip / QR
                          </Button>
                        </div>
                        {activeAction?.code === r.req_code && (
                          <form onSubmit={runRowAction} className="mt-3 space-y-2 rounded-md border bg-muted/30 p-3">
                            <label className="block space-y-1 text-xs font-medium">
                              {activeAction.mode === "forward"
                                ? "Screening note for Central Records (optional)"
                                : "Reason for returning (shown on public tracker)"}
                              <textarea
                                value={actionText}
                                onChange={(e) => setActionText(e.target.value)}
                                required={activeAction.mode === "reject"}
                                rows={2}
                                className={field + " min-h-16 py-1.5 text-sm"}
                              />
                            </label>
                            {actionError && (
                              <p className="text-xs text-destructive" role="alert">
                                {actionError}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <Button type="submit" size="sm" disabled={actionBusy} className="min-h-11 sm:min-h-9">
                                {actionBusy
                                  ? "Saving"
                                  : activeAction.mode === "forward"
                                    ? "Confirm forward"
                                    : "Confirm return"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="min-h-11 sm:min-h-9"
                                onClick={() => setActiveAction(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </form>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
