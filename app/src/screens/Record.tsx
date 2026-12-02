import { useRef, useState } from "react";
import {
  addAttachments,
  documentActions,
  reference,
  respondDocument,
  type Office,
  editDocument,
  getDocument,
  transition,
  withdrawDocument,
  type ActionOption,
  type DocumentDetail,
  type SessionUser,
} from "@/api";
import { useResource } from "@/use-resource";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { StatusBadge, isOverdue } from "@/components/status";
import { field, fieldInline } from "@/components/field";
import { cn } from "cn";
import { go } from "@/router";
import { manilaToday, manilaStamp } from "@/clock";
import { ROLE_NAMES } from "@/nav";
import { recordLists } from "@/shared/record";

/**
 * S-05, the document record: what the paper says, who holds it, what has happened to it, and
 * the actions this user is actually permitted to take (FR-QR-01, FR-WF-01 to 06, UC-02).
 *
 * The action list comes from the server's policy module rather than a client-side guess, so
 * a button that the matrix would refuse cannot be rendered in the first place (FR-WF-03).
 * Scanning a code lands here and changes nothing on its own (FR-QR-06).
 */
export function Record({ user, code, autoPreview = false }: { user: SessionUser; code: string; autoPreview?: boolean }) {
  const [state, load] = useResource(async () => {
    const [doc, acts, refs] = await Promise.all([
      getDocument(code),
      documentActions(code),
      reference(),
    ]);
    return {
      doc: doc.document,
      actions: acts.actions,
      offices: refs.offices.filter((o) => (o.is_active ?? 1) === 1),
    };
  }, [code], `record:${code}`);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [copied, setCopied] = useState<"idle" | "copied" | "unsupported">("idle");

  /** Runs one transition. Returns true when it succeeded, so the dialog that gathered
   *  its input knows whether to close and clear or keep the officer's entries for a retry. */
  async function run(action: ActionOption, input: Record<string, unknown> = {}): Promise<boolean> {
    setPending(action.action);
    setNotice(null);
    try {
      await transition(code, { action: action.action, ...input });
      load();
      return true;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The server refused that action.");
      return false;
    } finally {
      setPending(null);
    }
  }

  if (state.kind === "loading") {
    return (
      <Card>
        <CardContent className="p-0">
          <Loading what="Loading the record." />
        </CardContent>
      </Card>
    );
  }

  if (state.kind === "error") {
    if (state.message.toLowerCase().includes("visible to you")) {
      return (
        <Card>
          <CardHeader className="px-6">
            <p className="font-mono text-sm text-muted-foreground">{code.toUpperCase()}</p>
            <h1 className="text-2xl font-semibold">Document not found or outside your scope</h1>
          </CardHeader>
          <CardContent className="px-0">
            <Empty
              title="No document with that code is visible to you."
              next="The code may not be registered yet, or it belongs to another office."
              action={{ label: "Back to dashboard", onClick: () => go("/") }}
            />
          </CardContent>
        </Card>
      );
    }
    return (
      <Card>
        <CardContent className="py-8">
          <Failed message={state.message} onRetry={load} />
        </CardContent>
      </Card>
    );
  }

  if (!state.data?.doc) {
    return (
      <Card>
        <CardContent className="py-8">
          <Failed message="The server returned an incomplete record." onRetry={load} />
        </CardContent>
      </Card>
    );
  }

  const { doc, actions = [], offices = [] } = state.data;
  const { tags, recipients, attachments, history } = recordLists(doc);
  const today = manilaToday();
  const canEdit = doc.status === "logged" && doc.registered_by === user.id && doc.is_withdrawn === 0;
  const canAttachMore =
    (doc.status === "logged" || doc.status === "returned") &&
    doc.registered_by === user.id &&
    doc.is_withdrawn === 0;
  const pendingHolders = recipients.filter((r) => r.action_state === "pending").map((r) => r.office);
  const myPendingOffice =
    user.office_id != null &&
    (doc.status === "pending" || doc.status === "endorsed") &&
    doc.is_withdrawn === 0
      ? recipients.find((r) => r.office_id === user.office_id && r.action_state === "pending") ?? null
      : null;
  // null means the user has not toggled preview yet; "" means explicitly closed.
  const activePreview = preview ?? (autoPreview ? (attachments[0]?.stored_name ?? null) : null);
  const previewFile = attachments.find((a) => a.stored_name === activePreview) ?? null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 px-6">
          <div className="min-w-0">
            <p className="font-mono text-sm text-muted-foreground">{doc.doc_code}</p>
            <h1 className="mt-1 text-2xl font-semibold">{doc.title}</h1>
            <CardDescription className="mt-1">
              {doc.type_name} · {doc.classification} · {doc.priority} · {doc.direction}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={doc.status} bucket={doc.rollup_bucket} />
            {isOverdue(doc.due_date, doc.rollup_bucket, today) && (
              <span className="text-sm font-medium text-destructive">Overdue since {doc.due_date}</span>
            )}
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={() => go("/documents?view=all")}>
              Back to list
            </Button>
          </div>
        </CardHeader>
        {doc.withdrawn_reason && (
          <CardContent className="px-6 pt-0">
            <p className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive">
              Withdrawn {doc.withdrawn_at_utc ? manilaStamp(doc.withdrawn_at_utc).slice(0, 10) : ""}: {doc.withdrawn_reason}
            </p>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader className="px-6">
          <CardTitle>Document tracking</CardTitle>
          <CardDescription>
            {trackingSummary(doc.status, pendingHolders, recipients.length)}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 px-6">
          <TrackingProgress status={doc.status} />

          <div className="grid gap-6 border-t pt-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <p className="text-sm font-medium">Tracking timeline</p>
              <TrackingTimeline doc={doc} history={history} />
            </div>

            <div className="space-y-3 lg:col-span-5">
              <p className="text-sm font-medium">Held by</p>
              {recipients.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Not routed yet. It stays Logged until a Record Officer routes it.
                </p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {recipients.map((r) => (
                    <li
                      key={r.office}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2.5"
                    >
                      <span className="font-medium">{r.office}</span>
                      <span
                        className={
                          "text-xs font-medium " +
                          (r.action_state === "pending"
                            ? "text-pending"
                            : r.action_state === "returned"
                              ? "text-destructive"
                              : "text-approved")
                        }
                      >
                        {r.action_state === "pending" ? "owes action" : r.action_state}
                        {r.remarks ? ` · ${r.remarks}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <CardHeader className="px-6">
              <CardTitle>Details &amp; attachments</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6 px-6">
              <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ["Received", doc.received_date],
                  ["Date of letter", doc.date_of_letter ?? "not recorded"],
                  ["Due", doc.due_date ?? "no due date"],
                  ["From", doc.sender_name ?? "unknown office"],
                  ["Registered by", doc.registered_by_name],
                  ["Registered at", manilaStamp(doc.created_at_utc).slice(0, 10)],
                ].map(([k, v]) => (
                  <div key={k as string}>
                    <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
                    <dd className="mt-0.5 tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>

              {doc.description && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Description</p>
                  <p className="text-sm">{doc.description}</p>
                </div>
              )}

              {tags.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">Tags</p>
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((t) => (
                      <a
                        key={t}
                        href={`#/documents?view=all&tag=${encodeURIComponent(t)}`}
                        className="rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {t}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {attachments.length > 0 && (
                <div className="space-y-2 border-t pt-5">
                  <p className="text-sm font-medium">Attachments</p>
                  <ul className="space-y-2 text-sm">
                    {attachments.map((a) => {
                      const isOpen = activePreview === a.stored_name;
                      return (
                        <li key={a.stored_name} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
                          <div className="min-w-0">
                            <span className="font-medium">{a.original_name}</span>{" "}
                            <span className="tabular-nums text-xs text-muted-foreground">
                              {a.bytes < 1024 ? `${a.bytes} B` : `${(a.bytes / 1024).toFixed(0)} kB`} · {a.mime}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={isOpen ? "default" : "outline"}
                              className="min-h-11 sm:min-h-9"
                              onClick={() => setPreview(isOpen ? "" : a.stored_name)}
                            >
                              {isOpen ? "Hide preview" : "Preview"}
                            </Button>
                            <Button asChild type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-9">
                              <a href={`/api/attachments/${a.stored_name}`} target="_blank" rel="noreferrer">
                                Open tab
                              </a>
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {previewFile && (
                    <div className="mt-3 overflow-hidden rounded-md border bg-card">
                      <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate pr-2">Preview: {previewFile.original_name}</span>
                        <Button type="button" size="sm" variant="ghost" className="min-h-11 shrink-0 px-3 sm:min-h-8 sm:px-2" onClick={() => setPreview("")}>
                          Close
                        </Button>
                      </div>
                      {previewFile.mime === "application/pdf" ? (
                        <iframe
                          title={`Preview of ${previewFile.original_name}`}
                          src={`/api/attachments/${previewFile.stored_name}`}
                          className="h-96 w-full"
                        />
                      ) : (
                        <img
                          src={`/api/attachments/${previewFile.stored_name}`}
                          alt={previewFile.original_name}
                          className="max-h-96 w-full object-contain p-2"
                        />
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Files can be opened only by people who can open this record.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-6">
              <CardTitle>Actions</CardTitle>
              <CardDescription>
                What your role may do with this document while it is {doc.status}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 px-6">
              {notice && (
                // No tinted fill behind error text: destructive red on the 5% tint measures
                // 4.41:1, under the 4.5 AA bar. The border marks the box; the text sits on the
                // canvas at full contrast (docs/04 measures the status colors against white).
                <p className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive" role="alert">
                  {notice}
                </p>
              )}

              {myPendingOffice && (
                <OfficeResponseBox
                  code={doc.doc_code}
                  officeName={myPendingOffice.office}
                  hasRoleActions={actions.length > 0}
                  disabled={pending !== null}
                  onDone={load}
                  onError={setNotice}
                />
              )}

              {actions.length === 0 && !myPendingOffice ? (
                <p className="rounded-md border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                  No action is available to your role while this document is {doc.status}.
                  {pendingHolders.length > 0 ? ` Waiting on ${pendingHolders.join(", ")}.` : ""}
                </p>
              ) : actions.length > 0 ? (
                <div className="flex flex-wrap gap-3">
                  {actions.map((a) => (
                    <ActionButton
                      key={a.action + a.to}
                      action={a}
                      offices={offices}
                      busy={pending === a.action}
                      onRun={(input) => run(a, input)}
                    />
                  ))}
                </div>
              ) : null}

              {canEdit && <EditFields doc={doc} onSaved={load} />}

              {canAttachMore && <AttachMore code={doc.doc_code} onSaved={load} />}

              {["R2", "R6"].includes(user.role) && doc.is_withdrawn === 0 && (
                <WithdrawButton code={doc.doc_code} onDone={load} />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-4">
          <Card>
            <CardHeader className="px-6">
              <CardTitle>QR code</CardTitle>
              <CardDescription>
                Scanning this label opens this record after sign-in. Scanning grants no access on its own.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center space-y-4 px-6">
              <div className="inline-flex flex-col items-center rounded-md border bg-card p-3">
                <img
                  src={`/api/documents/${doc.doc_code}/qr.png`}
                  alt={`QR code for ${doc.doc_code}`}
                  width={200}
                  height={200}
                />
                <span className="mt-2 font-mono text-xs text-muted-foreground">{doc.doc_code}</span>
              </div>
              <div className="flex w-full flex-wrap justify-center gap-2">
                <Button asChild variant="outline" className="min-h-11">
                  <a href={`/api/documents/${doc.doc_code}/label`} target="_blank" rel="noreferrer">
                    Print QR label
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={async () => {
                    try {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(doc.doc_code);
                      } else {
                        const el = document.createElement("textarea");
                        el.value = doc.doc_code;
                        el.setAttribute("readonly", "");
                        el.style.position = "fixed";
                        el.style.opacity = "0";
                        document.body.appendChild(el);
                        el.select();
                        const ok = document.execCommand("copy");
                        document.body.removeChild(el);
                        if (!ok) throw new Error("copy unavailable");
                      }
                      setCopied("copied");
                    } catch {
                      setCopied("unsupported");
                    }
                    setTimeout(() => setCopied("idle"), 2000);
                  }}
                >
                  {copied === "copied" ? "Copied" : copied === "unsupported" ? "Select code above" : "Copy code"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function actionVariant(action: string): "default" | "outline" | "destructive" {
  if (action === "disapprove" || action === "cancel") return "destructive";
  if (action === "return" || action === "archive") return "outline";
  return "default";
}

function ActionButton({
  action,
  offices,
  busy,
  onRun,
}: {
  action: ActionOption;
  offices: Office[];
  busy: boolean;
  onRun: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [recipients, setRecipients] = useState<number[]>([]);
  const [endorseTo, setEndorseTo] = useState<number | null>(null);
  const needsInput = action.requires.length > 0;
  const variant = actionVariant(action.action);
  const ready =
    (!action.requires.includes("reason") || remarks.trim().length > 0) &&
    (!action.requires.includes("recipients") || recipients.length > 0) &&
    (!action.requires.includes("endorse_to") || endorseTo != null);

  if (!needsInput) {
    return (
      <Button
        className="min-h-11"
        variant={variant}
        disabled={busy}
        onClick={() => void onRun({})}
      >
        {busy ? "Working" : action.label}
      </Button>
    );
  }

  return (
    <div className={open ? "w-full space-y-2" : undefined}>
      <Button
        className="min-h-11"
        variant={variant}
        disabled={busy}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {action.label}
      </Button>
      {open && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
          {action.requires.includes("recipients") && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Route to which offices</legend>
              <div className="max-h-40 space-y-1 overflow-y-auto overscroll-contain rounded-md border bg-card p-2">
                {offices.map((o) => (
                  <label key={o.id} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
                    <input
                      type="checkbox"
                      checked={recipients.includes(o.id)}
                      onChange={(e) =>
                        setRecipients(
                          e.target.checked ? [...recipients, o.id] : recipients.filter((x) => x !== o.id),
                        )
                      }
                    />
                    {o.name}
                  </label>
                ))}
              </div>
              {recipients.length === 0 && (
                <span className="text-xs text-muted-foreground">Pick at least one holder office.</span>
              )}
            </fieldset>
          )}

          {action.requires.includes("endorse_to") && (
            <label className="block space-y-1.5 text-sm">
              Endorse to
              <select
                className={field}
                value={endorseTo ?? ""}
                onChange={(e) => setEndorseTo(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Choose an office</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block space-y-1.5 text-sm">
            {action.requires.includes("reason")
              ? `Reason, required for ${action.label.toLowerCase()}`
              : "Remarks (optional)"}
            <textarea
              className={cn(field, "min-h-20")}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </label>
          <Button
            className="min-h-11"
            disabled={busy || !ready}
            onClick={async () => {
              // Only a successful transition closes the panel and clears the entries: a
              // refusal (a closed office, a rule that rejects) keeps the officer's picks
              // and the reason on screen above the error notice.
              const ok = await onRun({
                remarks,
                ...(recipients.length ? { recipient_office_ids: recipients } : {}),
                ...(endorseTo != null ? { endorse_to_office_id: endorseTo } : {}),
              });
              if (!ok) return;
              setOpen(false);
              setRemarks("");
              setRecipients([]);
              setEndorseTo(null);
            }}
          >
            Confirm {action.label}
          </Button>
        </div>
      )}
    </div>
  );
}

function OfficeResponseBox({
  code,
  officeName,
  hasRoleActions,
  disabled,
  onDone,
  onError,
}: {
  code: string;
  officeName: string;
  hasRoleActions: boolean;
  disabled: boolean;
  onDone: () => void;
  onError: (msg: string | null) => void;
}) {
  const [remarks, setRemarks] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"acted" | "noted" | "returned" | null>(null);
  const remarksRef = useRef<HTMLTextAreaElement>(null);

  async function submit(response: "acted" | "noted" | "returned") {
    if (response === "returned" && remarks.trim().length === 0) {
      setReasonError("Enter a reason before returning this document.");
      remarksRef.current?.focus();
      return;
    }
    setReasonError(null);
    onError(null);
    setSaving(response);
    try {
      await respondDocument(code, { response, remarks: remarks.trim() || undefined });
      setRemarks("");
      onDone();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not record your office response.");
    } finally {
      setSaving(null);
    }
  }

  const busy = disabled || saving !== null;

  return (
    <div className={hasRoleActions ? "space-y-3 border-b pb-4" : "space-y-3"}>
      <div>
        <p className="text-sm font-medium">Assigned office action ({officeName})</p>
        <p className="text-xs text-muted-foreground">
          Record your office&apos;s completion or acknowledgement, or return the document for revision.
        </p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="office-remarks" className="block text-sm">
          Remarks (optional for Mark acted / Acknowledge; required for Return)
        </label>
        <textarea
          ref={remarksRef}
          id="office-remarks"
          rows={2}
          className={cn(field, "min-h-16")}
          value={remarks}
          aria-invalid={reasonError ? "true" : undefined}
          aria-describedby={reasonError ? "office-remarks-error" : undefined}
          onChange={(e) => {
            setRemarks(e.target.value);
            if (reasonError) setReasonError(null);
          }}
        />
        {reasonError && (
          <p id="office-remarks-error" role="alert" className="text-xs text-destructive">
            {reasonError}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" disabled={busy} onClick={() => void submit("acted")}>
          {saving === "acted" ? "Saving" : "Mark acted"}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void submit("noted")}>
          {saving === "noted" ? "Saving" : "Acknowledge"}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void submit("returned")}>
          {saving === "returned" ? "Returning" : "Return"}
        </Button>
      </div>
    </div>
  );
}

function EditFields({ doc, onSaved }: { doc: DocumentDetail; onSaved: () => void }) {
  const [title, setTitle] = useState(doc.title);
  const [description, setDescription] = useState(doc.description ?? "");
  const [classification, setClassification] = useState(doc.classification);
  const [priority, setPriority] = useState(doc.priority);
  const [due, setDue] = useState(doc.due_date ?? "");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  return (
    <form
      className="space-y-3 rounded-md border bg-muted/30 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setDone(false);
        try {
          await editDocument(doc.doc_code, {
            title,
            description,
            classification,
            priority,
            due_date: due || null,
          });
          setDone(true);
          onSaved();
        } catch (err) {
          setError(err instanceof Error ? err.message : "The edit was refused.");
        }
      }}
    >
      <p className="text-sm font-medium">Correct the details</p>
      <p className="text-xs text-muted-foreground">
        Only the officer who registered this document may edit it, and only while it is Logged.
        Every change is written to the audit trail.
      </p>
      <input
        aria-label="Subject"
        className={field}
        value={title}
        maxLength={500}
        required
        onChange={(e) => {
          setDone(false);
          setTitle(e.target.value);
        }}
      />
      <textarea
        aria-label="Description"
        className={cn(field, "min-h-16")}
        value={description}
        maxLength={4000}
        placeholder="Description (optional)"
        onChange={(e) => {
          setDone(false);
          setDescription(e.target.value);
        }}
      />
      <div className="flex flex-wrap gap-3">
        <select
          aria-label="Classification"
          className={fieldInline}
          value={classification}
          onChange={(e) => {
            setDone(false);
            setClassification(e.target.value);
          }}
        >
          {["Public", "Confidential", "Restricted", "For Official Use Only"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select
          aria-label="Priority"
          className={fieldInline}
          value={priority}
          onChange={(e) => {
            setDone(false);
            setPriority(e.target.value);
          }}
        >
          {["Usual", "Urgent", "For Reply"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Due date"
          className={fieldInline}
          value={due}
          onChange={(e) => {
            setDone(false);
            setDue(e.target.value);
          }}
        />
        <Button type="submit" className="min-h-11">
          Save changes
        </Button>
      </div>
      {done && <p className="text-sm text-approved">Saved.</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

function AttachMore({ code, onSaved }: { code: string; onSaved: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-3 rounded-md border bg-muted/30 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (files.length === 0) return;
        setBusy(true);
        setError(null);
        try {
          await addAttachments(code, files);
          setFiles([]);
          onSaved();
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not upload attachments.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm font-medium">Attach additional scans</p>
      <p className="text-xs text-muted-foreground">
        PDF, JPG, or PNG up to 20 MB per file while Logged or Returned.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Additional scan files"
          multiple
          accept=".pdf,.jpg,.jpeg,.png"
          onChange={(e) => setFiles(e.target.files ? [...e.target.files] : [])}
          className="text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-4 file:font-medium hover:file:bg-muted"
        />
        <Button type="submit" variant="outline" className="min-h-11" disabled={busy || files.length === 0}>
          {busy ? "Uploading" : `Upload ${files.length || ""} ${files.length === 1 ? "file" : "files"}`.trim()}
        </Button>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function WithdrawButton({ code, onDone }: { code: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm font-medium">Withdraw this record</p>
      <p className="text-xs text-muted-foreground">
        Nothing is deleted. The code is retired permanently because it may already be printed on
        a label, and the withdrawn flag is visible only to IT Personnel and the Director.
      </p>
      {open ? (
        <>
          <input
            aria-label="Withdrawal reason"
            className={field}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why is this record being withdrawn?"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={reason.trim().length === 0}
              onClick={async () => {
                setError(null);
                try {
                  await withdrawDocument(code, reason);
                  setOpen(false);
                  onDone();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "The withdrawal was refused.");
                }
              }}
            >
              Confirm withdrawal
            </Button>
            <Button variant="outline" className="min-h-11" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
          Withdraw
        </Button>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

const TRACK_STAGE_INDEX: Record<string, { step: number; stopped: boolean }> = {
  logged: { step: 0, stopped: false },
  pending: { step: 1, stopped: false },
  endorsed: { step: 1, stopped: false },
  returned: { step: 1, stopped: false },
  approved: { step: 2, stopped: false },
  disapproved: { step: 2, stopped: true },
  cancelled: { step: 2, stopped: true },
  released: { step: 3, stopped: false },
  closed: { step: 4, stopped: false },
  archived: { step: 4, stopped: false },
};

function trackingSummary(status: string, pendingHolders: string[], recipientsCount: number): string {
  switch (status) {
    case "logged":
      return "Registered. Waiting for a Record Officer to route this document to an office.";
    case "pending":
      return pendingHolders.length > 0
        ? `In review. Waiting on ${pendingHolders.join(", ")} (or Director decision).`
        : recipientsCount > 0
          ? "All assigned offices have responded. Waiting for Provincial Head endorsement or Director decision."
          : "In review. Waiting for Provincial Head endorsement or Director decision.";
    case "endorsed":
      return pendingHolders.length > 0
        ? `Endorsed and waiting on ${pendingHolders.join(", ")} or Director decision.`
        : "Endorsed and waiting for Director decision.";
    case "returned":
      return "Returned for revision. Waiting for a Record Officer to update and re-route.";
    case "approved":
      return "Approved. Waiting for a Record Officer to release or archive.";
    case "disapproved":
      return "Disapproved. No further routing or approval applies.";
    case "cancelled":
      return "Cancelled. No further action applies.";
    case "released":
      return "Released from the office. Waiting for a Record Officer to mark Closed.";
    case "closed":
      return "Closed. Document tracking is complete.";
    case "archived":
      return "Approved and archived. Document tracking is complete.";
    default:
      return `Current status: ${status}.`;
  }
}

function TrackingProgress({ status }: { status: string }) {
  const { step, stopped } = TRACK_STAGE_INDEX[status] ?? { step: 0, stopped: false };
  const reviewSub =
    status === "endorsed" ? "Endorsed" : status === "returned" ? "Returned" : "In review";
  const decisionLabel =
    status === "disapproved"
      ? "Disapproved"
      : status === "cancelled"
        ? "Cancelled"
        : status === "approved" || step > 2
          ? "Approved"
          : "Decision";
  const finalLabel = status === "archived" ? "Archived" : "Closed";

  const stages = [
    { label: "Registered", hint: "Logged" },
    { label: reviewSub, hint: "Office action" },
    { label: decisionLabel, hint: "Director" },
    { label: "Released", hint: "Outgoing" },
    { label: finalLabel, hint: "Complete" },
  ];

  return (
    <section aria-label="Document tracking progress">
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-0">
        {stages.map((s, idx) => {
          const isComplete = !stopped && (idx < step || (idx === 4 && step === 4));
          const isStoppedHere = stopped && idx === step;
          const isCurrent = !stopped && idx === step && !(idx === 4 && step === 4);
          const lineDone = !stopped && idx < step;

          const badgeClass = isStoppedHere
            ? "bg-destructive text-white"
            : isComplete
              ? "bg-approved text-white"
              : isCurrent
                ? "bg-primary text-primary-foreground"
                : "border bg-card text-muted-foreground";

          const marker = isStoppedHere ? "✕" : isComplete ? "✓" : String(idx + 1);

          return (
            <li
              key={s.label}
              aria-current={isCurrent || isStoppedHere ? "step" : undefined}
              className="relative flex items-center gap-3 sm:flex-col sm:items-center sm:text-center"
            >
              {idx < stages.length - 1 && (
                <span
                  aria-hidden
                  className={
                    "hidden h-0.5 sm:block sm:absolute sm:left-1/2 sm:top-3.5 sm:w-full " +
                    (lineDone ? "bg-approved" : "bg-border")
                  }
                />
              )}
              <span
                aria-hidden
                className={`relative z-10 grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${badgeClass}`}
              >
                {marker}
              </span>
              <span className="min-w-0">
                <span className={"block text-xs " + (isCurrent || isStoppedHere ? "font-semibold text-foreground" : "font-medium")}>
                  {s.label}
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {isStoppedHere ? "Stopped" : isComplete ? "Done" : isCurrent ? "Current" : s.hint}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function describeTimelineEvent(h: DocumentDetail["history"][number]): { title: string; detail: string | null } {
  const from = h.from_status;
  const to = h.to_status;
  if (from === to) {
    return {
      title: h.from_office ? `Office response (${h.from_office})` : "Office response",
      detail: null,
    };
  }
  if (from === "logged" && to === "pending") {
    return {
      title: h.to_office ? `Routed to ${h.to_office}` : "Routed to assigned office",
      detail: h.from_office ? `From ${h.from_office}` : null,
    };
  }
  if (to === "endorsed") {
    return {
      title: h.to_office ? `Endorsed to ${h.to_office}` : "Endorsed",
      detail: h.from_office ? `From ${h.from_office}` : null,
    };
  }
  if (to === "returned") {
    return {
      title: h.from_office ? `Returned by ${h.from_office}` : "Returned for revision",
      detail: null,
    };
  }
  if (from === "returned" && to === "pending") {
    return { title: "Re-routed to assigned offices", detail: null };
  }
  if (to === "approved") return { title: "Approved", detail: null };
  if (to === "disapproved") return { title: "Disapproved", detail: null };
  if (to === "released") return { title: "Released", detail: null };
  if (to === "closed") return { title: "Closed", detail: null };
  if (to === "archived") return { title: "Archived", detail: null };
  if (to === "cancelled") return { title: "Cancelled", detail: null };
  return { title: from ? `${from} -> ${to}` : to, detail: null };
}

function TrackingTimeline({
  doc,
  history,
}: {
  doc: DocumentDetail;
  history: DocumentDetail["history"];
}) {
  const events = [
    ...[...history].reverse().map((h) => {
      const desc = describeTimelineEvent(h);
      return {
        title: desc.title,
        detail: desc.detail,
        stamp: h.acted_at_utc,
        actor: h.actor,
        role: ROLE_NAMES[h.actor_role] ?? h.actor_role,
        remarks: h.remarks,
        status: h.to_status,
      };
    }),
    {
      title: "Registered",
      detail: doc.sender_name ? `From ${doc.sender_name}` : null,
      stamp: doc.created_at_utc,
      actor: doc.registered_by_name,
      role: "Record Officer",
      remarks: null,
      status: "logged",
    },
  ];

  return (
    <ol className="relative space-y-4 border-l-2 border-border pl-4 text-sm">
      {events.map((ev, i) => {
        const isLatest = i === 0;
        const dotColor = !isLatest
          ? "bg-border"
          : ev.status === "disapproved" || ev.status === "cancelled"
            ? "bg-destructive"
            : ev.status === "approved" || ev.status === "released" || ev.status === "closed" || ev.status === "archived"
              ? "bg-approved"
              : "bg-primary";
        return (
          <li key={`${ev.stamp}-${ev.title}-${i}`} className="relative space-y-0.5">
            <span
              aria-hidden
              className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full ring-4 ring-card ${dotColor}`}
            />
            <p className={isLatest ? "font-semibold text-foreground" : "font-medium text-foreground/90"}>
              {ev.title}
            </p>
            {ev.detail && <p className="text-xs text-muted-foreground">{ev.detail}</p>}
            <p className="text-xs text-muted-foreground tabular-nums">
              {manilaStamp(ev.stamp)} · by {ev.actor}
              {ev.role ? ` (${ev.role})` : ""}
            </p>
            {ev.remarks && (
              <p className="rounded border bg-muted/30 px-2 py-1 text-xs text-foreground">
                {ev.remarks}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
