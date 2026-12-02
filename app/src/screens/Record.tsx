import { useState } from "react";
import {
  addAttachments,
  documentActions,
  reference,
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
  // null means the user has not toggled preview yet; "" means explicitly closed.
  const activePreview = preview ?? (autoPreview ? (attachments[0]?.stored_name ?? null) : null);
  const previewFile = attachments.find((a) => a.stored_name === activePreview) ?? null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-8">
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

          <CardContent className="space-y-5 px-6">
            {doc.withdrawn_reason && (
              <p className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive">
                Withdrawn {doc.withdrawn_at_utc ? manilaStamp(doc.withdrawn_at_utc).slice(0, 10) : ""}: {doc.withdrawn_reason}
              </p>
            )}

            <dl className="grid gap-x-6 gap-y-3 border-t pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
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
                  <dd className="tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>

            {doc.description && (
              <div className="border-t pt-4">
                <p className="text-xs font-medium text-muted-foreground">Description</p>
                <p className="mt-1 text-sm">{doc.description}</p>
              </div>
            )}

            {tags.length > 0 && (
              <div className="border-t pt-4">
                <p className="text-xs font-medium text-muted-foreground">Tags</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {tags.map((t) => (
                    <a
                      key={t}
                      href={`#/documents?view=all&tag=${encodeURIComponent(t)}`}
                      className="rounded-md border bg-muted/50 px-2.5 py-1 text-xs font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t}
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t pt-4">
              <p className="text-sm font-medium">Held by</p>
              {recipients.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Not routed yet. It stays Logged until a Record Officer routes it.
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-sm">
                  {recipients.map((r) => (
                    <li key={r.office} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
                      <span>{r.office}</span>
                      <span
                        className={
                          "text-xs font-medium " +
                          (r.action_state === "pending" ? "text-pending" : "text-approved")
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

            {attachments.length > 0 && (
              <div className="border-t pt-4">
                <p className="text-sm font-medium">Attachments</p>
                <ul className="mt-2 space-y-2 text-sm">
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
                <p className="mt-1.5 text-xs text-muted-foreground">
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
          <CardContent className="space-y-3 px-6">
            {notice && (
              // No tinted fill behind error text: destructive red on the 5% tint measures
              // 4.41:1, under the 4.5 AA bar. The border marks the box; the text sits on the
              // canvas at full contrast (docs/04 measures the status colors against white).
              <p className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive" role="alert">
                {notice}
              </p>
            )}

            {actions.length === 0 ? (
              <p className="rounded-md border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                No action is available to your role while this document is {doc.status}.
                {pendingHolders.length > 0 ? ` Waiting on ${pendingHolders.join(", ")}.` : ""}
              </p>
            ) : (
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
            )}

            {canEdit && <EditFields doc={doc} onSaved={load} />}

            {canAttachMore && <AttachMore code={doc.doc_code} onSaved={load} />}

            {["R2", "R6"].includes(user.role) && doc.is_withdrawn === 0 && (
              <WithdrawButton code={doc.doc_code} onDone={load} />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6 lg:col-span-4">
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

        <Card>
          <CardHeader className="px-6">
            <CardTitle>Routing history</CardTitle>
            <CardDescription>Every movement of this document, oldest first.</CardDescription>
          </CardHeader>
          <CardContent className="px-6">
            <ol className="space-y-3 border-l-2 border-border pl-3.5 text-sm">
              {history.map((h, i) => (
                <li key={`${h.acted_at_utc}-${i}`} className="space-y-0.5">
                  <p className="font-medium">
                    {h.from_status ? `${h.from_status} → ${h.to_status}` : h.to_status}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {manilaStamp(h.acted_at_utc)} · by {h.actor}
                  </p>
                  {h.remarks && <p className="text-xs text-muted-foreground">{h.remarks}</p>}
                </li>
              ))}
            </ol>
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
