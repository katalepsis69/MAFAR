import { useRef, useState } from "react";
import {
  addAttachments,
  documentActions,
  reference,
  respondDocument,
  type Office,
  type Officer,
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
import { statusLabel } from "@/shared/wording";
import { DocumentTracking } from "@/components/document-tracking";
import { DocumentDetails } from "@/components/document-details";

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
      officers: refs.officers,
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

  const { doc, actions = [], offices = [], officers = [] } = state.data;
  const { recipients, attachments } = recordLists(doc);
  const today = manilaToday();
  const canEdit = doc.status === "logged" && doc.registered_by === user.id && doc.is_withdrawn === 0;
  const canAttachMore =
    (doc.status === "logged" || doc.status === "returned") &&
    doc.registered_by === user.id &&
    doc.is_withdrawn === 0;
  const pendingHolders = recipients.filter((r) => r.action_state === "pending").map((r) => r.office);
  // The records desk is barred from answering for a holding office, so the panel is not
  // rendered for it at all rather than offered and then refused on the click.
  const myPendingOffice =
    user.role !== "R1" &&
    user.office_id != null &&
    (doc.status === "pending" || doc.status === "endorsed") &&
    doc.is_withdrawn === 0
      ? recipients.find((r) => r.office_id === user.office_id && r.action_state === "pending") ?? null
      : null;
  // null means the user has not toggled preview yet; "" means explicitly closed.
  const activePreview = preview ?? (autoPreview ? (attachments[0]?.stored_name ?? null) : null);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 px-4 sm:px-6">
          <div className="min-w-0 flex-1 basis-64">
            <h1 className="font-mono text-xl font-semibold sm:text-2xl">{doc.doc_code}</h1>
            <p className="mt-1 wrap-anywhere text-lg font-medium">{doc.title}</p>
            <CardDescription className="mt-1">
              {doc.type_name} · {doc.classification} · {doc.priority} · {doc.direction}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={doc.status} bucket={doc.rollup_bucket} />
            {isOverdue(doc.due_date, doc.rollup_bucket, today) && (
              <span className="text-sm font-medium text-destructive">Overdue since {doc.due_date}</span>
            )}
            <Button variant="outline" className="min-h-11" onClick={() => go("/documents?view=all")}>
              Back to list
            </Button>
          </div>
        </CardHeader>
        {doc.withdrawn_reason && (
          <CardContent className="px-4 pt-0 sm:px-6">
            <p className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive wrap-anywhere">
              Withdrawn {doc.withdrawn_at_utc ? manilaStamp(doc.withdrawn_at_utc).slice(0, 10) : ""}: {doc.withdrawn_reason}
            </p>
          </CardContent>
        )}
      </Card>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <DocumentTracking doc={doc} />

        <Card className="min-w-0">
          <CardHeader className="px-4 sm:px-6">
            <CardTitle><h2 className="font-semibold">Actions</h2></CardTitle>
            <CardDescription>
              Available to you while this document is {statusLabel(doc.status)}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 px-4 sm:px-6">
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
              <div className="space-y-2 border-t pt-4 text-sm wrap-anywhere">
                <p className="font-medium">No workflow action available to your role.</p>
                {pendingHolders.length > 0 && (
                  <p className="text-muted-foreground">Waiting for a response from {pendingHolders.join("; ")}.</p>
                )}
              </div>
            ) : actions.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {actions.map((a) => (
                  <ActionButton
                    key={a.action + a.to}
                    action={a}
                    offices={offices}
                    officers={officers}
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

        <DocumentDetails doc={doc} activePreview={activePreview} onPreview={setPreview} />

          <Card className="min-w-0">
            <CardHeader className="px-4 sm:px-6">
              <CardTitle><h2 className="font-semibold">QR code &amp; printing</h2></CardTitle>
              <CardDescription>
                Scan to open this record. Sign-in and record access are required.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4 px-4 sm:px-6">
              <div className="inline-flex max-w-full flex-col items-center bg-card p-2">
                <img
                  src={`/api/documents/${doc.doc_code}/qr.png`}
                  alt={`QR code for ${doc.doc_code}`}
                  width={200}
                  height={200}
                  className="h-auto max-w-full"
                />
                <span className="mt-2 select-all font-mono text-xs">{doc.doc_code}</span>
              </div>
              <div className="grid w-full gap-2 print:hidden">
                <Button asChild variant="outline" className="min-h-11">
                  <a href={`/api/documents/${doc.doc_code}/slip`} target="_blank" rel="noreferrer">
                    Print routing slip
                  </a>
                </Button>
                <Button asChild variant="outline" className="min-h-11">
                  <a href={`/api/documents/${doc.doc_code}/label`} target="_blank" rel="noreferrer">
                    Print QR label
                  </a>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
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
                <span role="status" className="sr-only">
                  {copied === "copied" ? "Document code copied." : copied === "unsupported" ? "Copy unavailable. Select the document code above." : ""}
                </span>
              </div>
            </CardContent>
          </Card>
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
  officers,
  busy,
  onRun,
}: {
  action: ActionOption;
  offices: Office[];
  officers: Officer[];
  busy: boolean;
  onRun: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [recipients, setRecipients] = useState<number[]>([]);
  const [infoRecipients, setInfoRecipients] = useState<number[]>([]);
  const [assigned, setAssigned] = useState<Record<number, number>>({});
  const [endorseTo, setEndorseTo] = useState<number | null>(null);
  const needsInput = action.requires.length > 0;
  const variant = actionVariant(action.action);
  // An action copy is not complete until it names the one officer who answers it, so the
  // confirm button stays dark until every office marked For action has a name against it.
  const unassigned = recipients.filter((id) => !assigned[id]);
  const ready =
    (!action.requires.includes("reason") || remarks.trim().length > 0) &&
    (!action.requires.includes("recipients") ||
      (recipients.length + infoRecipients.length > 0 && unassigned.length === 0)) &&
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
                {offices.map((o) => {
                  const isAction = recipients.includes(o.id);
                  const isInfo = infoRecipients.includes(o.id);
                  return (
                    <div
                      key={o.id}
                      className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm sm:min-h-9"
                    >
                      <label className="flex min-h-11 min-w-0 items-center gap-2 wrap-anywhere">
                        <input
                          type="checkbox"
                          checked={isAction || isInfo}
                          onChange={(e) => {
                            setRecipients(
                              e.target.checked
                                ? [...recipients, o.id]
                                : recipients.filter((x) => x !== o.id),
                            );
                            setInfoRecipients(infoRecipients.filter((x) => x !== o.id));
                          }}
                        />
                        {o.name}
                      </label>
                      {(isAction || isInfo) && (
                        <select
                          aria-label={`Copy kind for ${o.name}`}
                          className={cn(fieldInline, "w-auto max-w-44")}
                          value={isInfo ? "information" : "action"}
                          onChange={(e) => {
                            const wantInfo = e.target.value === "information";
                            setRecipients(
                              wantInfo ? recipients.filter((x) => x !== o.id) : [...recipients, o.id],
                            );
                            setInfoRecipients(
                              wantInfo ? [...infoRecipients, o.id] : infoRecipients.filter((x) => x !== o.id),
                            );
                          }}
                        >
                          <option value="action">For action</option>
                          <option value="information">For information</option>
                        </select>
                      )}
                      {isAction && (
                        <div className="w-full space-y-1 border-t pt-2">
                          {officers.filter((p) => p.office_id === o.id).length > 0 ? (
                            <select
                              aria-label={`Officer who answers this copy for ${o.name}`}
                              className={cn(field, "max-w-64")}
                              value={assigned[o.id] ?? ""}
                              onChange={(e) => {
                                const next = { ...assigned };
                                if (e.target.value) next[o.id] = Number(e.target.value);
                                else delete next[o.id];
                                setAssigned(next);
                              }}
                            >
                              <option value="">Choose the officer who answers it</option>
                              {officers
                                .filter((p) => p.office_id === o.id)
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.full_name} ({ROLE_NAMES[p.role] ?? p.role})
                                  </option>
                                ))}
                            </select>
                          ) : officers.length === 0 ? (
                            <p className="text-xs text-destructive">
                              The officer list did not load. Reload this page before routing.
                            </p>
                          ) : (
                            <p className="text-xs text-destructive">
                              This office has no Admin-Finance or Municipal Officer, so it cannot be
                              sent an action copy. Switch it to For information, or add the officer
                              first.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {recipients.length + infoRecipients.length === 0 ? (
                <span className="text-xs text-muted-foreground">Pick at least one office.</span>
              ) : unassigned.length > 0 ? (
                <span className="text-xs text-pending">
                  Name the officer who answers {unassigned.length === 1 ? "it" : `each of the ${unassigned.length} offices`}.
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">
                  For action means that office answers the document. For information tells them it
                  exists and asks nothing of them.
                </span>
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
                ...(recipients.length
                  ? { recipient_assignments: recipients.map((id) => ({ office_id: id, user_id: assigned[id]! })) }
                  : {}),
                ...(infoRecipients.length ? { information_office_ids: infoRecipients } : {}),
                ...(endorseTo != null ? { endorse_to_office_id: endorseTo } : {}),
              });
              if (!ok) return;
              setOpen(false);
              setRemarks("");
              setRecipients([]);
              setInfoRecipients([]);
              setAssigned({});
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
          className={cn(fieldInline, "min-w-0 max-w-full")}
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
          className={cn(fieldInline, "min-w-0 max-w-full")}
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
          className={cn(fieldInline, "min-w-0 max-w-full")}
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
          className="min-w-0 max-w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-4 file:font-medium hover:file:bg-muted"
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
