import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getIntake,
  registerDocument,
  reference,
  type DocType,
  type IntakeRequest,
  type Office,
  type Officer,
  type SessionUser,
} from "@/api";
import { go } from "@/router";
import { ROLE_NAMES } from "@/nav";
import { manilaToday } from "@/clock";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Failed } from "@/components/states";
import { field } from "@/components/field";
import { TagField } from "@/components/tag-field";
import { parseTags } from "@/shared/tags";

/**
 * S-03 then S-04, the two-step registration the wireframes specify (FR-DOC-05, UC-01).
 *
 * S-03 captures the scans and S-04 the details. The files are held in this component only:
 * nothing is sent until Save, which posts the multipart form and lets the server write the
 * code, the row and the files in one transaction. Abandoning the form therefore uploads
 * nothing and leaves nothing on the server (acceptance criterion 12), which is why there is
 * no staging folder and no orphan sweeper anywhere in this project.
 */
export function CreateFile({ user, intakeCode }: { user: SessionUser; intakeCode?: string }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [refs, setRefs] = useState<{ offices: Office[]; types: DocType[]; officers: Officer[] } | null>(null);
  const [intakeInfo, setIntakeInfo] = useState<IntakeRequest | null>(null);

  const [form, setForm] = useState({
    type_code: "LTR",
    classification: "Public",
    priority: "Usual",
    direction: "incoming",
    title: "",
    description: "",
    // A Record Officer registers from their own office unless they change it (S-04).
    sender_office_id: user.office_id ? String(user.office_id) : "",
    recipient_office_ids: [] as string[],
    information_office_ids: [] as string[],
    // Office id to the one officer named on that office's action copy.
    assigned: {} as Record<string, string>,
    date_of_letter: "",
    received_date: manilaToday(),
    due_date: "",
    tags: "",
  });

  const loadRefs = useCallback(async () => {
    try {
      const r = await reference();
      setRefs(r);
      const activeTypes = r.types.filter((t) => t.is_active === 1);
      const activeOffices = r.offices.filter((o) => (o.is_active ?? 1) === 1);
      setForm((f) => ({
        ...f,
        type_code: activeTypes.some((t) => t.type_code === f.type_code)
          ? f.type_code
          : (activeTypes[0]?.type_code ?? ""),
        sender_office_id: activeOffices.some((o) => String(o.id) === f.sender_office_id)
          ? f.sender_office_id
          : "",
      }));
    } catch {
      setError("The reference lists did not load. Try again.");
    }
  }, []);

  // Loaded in an effect, not during render: the office and type pickers are the directory
  // this form must read from (FR-DOC-04), and nothing else here depends on the result.
  useEffect(() => {
    let live = true;
    void reference()
      .then((r) => {
        if (!live) return;
        setRefs(r);
        const activeTypes = r.types.filter((t) => t.is_active === 1);
        const activeOffices = r.offices.filter((o) => (o.is_active ?? 1) === 1);
        setForm((f) => ({
          ...f,
          type_code: activeTypes.some((t) => t.type_code === f.type_code)
            ? f.type_code
            : (activeTypes[0]?.type_code ?? ""),
          sender_office_id: activeOffices.some((o) => String(o.id) === f.sender_office_id)
            ? f.sender_office_id
            : "",
        }));
      })
      .catch(() => live && setError("The reference lists did not load. Try again."));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!intakeCode) return;
    let live = true;
    void getIntake(intakeCode)
      .then((res) => {
        if (!live) return;
        const req = res.request;
        setIntakeInfo(req);
        const noteLines = [
          `Physical ${req.request_kind} request (${req.req_code}) from ${req.requester_name} (${req.requester_phone}).`,
          req.details,
          req.r4_notes ? `Municipal note: ${req.r4_notes}` : "",
        ].filter(Boolean);
        setForm((f) => ({
          ...f,
          title: f.title || req.subject,
          description: f.description || noteLines.join("\n"),
          sender_office_id: String(req.office_id),
        }));
      })
      .catch(() => {
        if (live) setError(`Could not load forwarded request ${intakeCode}.`);
      });
    return () => {
      live = false;
    };
  }, [intakeCode]);

  const activeIntake = intakeCode ? intakeInfo : null;

  const selectedTypes: DocType[] = useMemo(() => refs?.types.filter((t) => t.is_active === 1) ?? [], [refs]);
  const openOffices: Office[] = useMemo(
    () => refs?.offices.filter((o) => (o.is_active ?? 1) === 1) ?? [],
    [refs],
  );
  // Only an Admin-Finance or a Municipal Officer can be named, so an office with neither cannot
  // be sent an action copy at all. The form says so rather than letting the save fail.
  const officersByOffice = useMemo(() => {
    const map = new Map<number, Officer[]>();
    for (const o of refs?.officers ?? []) {
      map.set(o.office_id, [...(map.get(o.office_id) ?? []), o]);
    }
    return map;
  }, [refs]);
  const activeType = selectedTypes.find((t) => t.type_code === form.type_code);
  const codePattern = `MAFAR-${activeType?.prefix ?? form.type_code}-${(form.received_date || manilaToday()).slice(0, 4)}-#####`;

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((e) => ({ ...e, [key]: "" }));
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    const picked = [...list];
    const over = picked.find((f) => f.size > 20 * 1024 * 1024);
    if (over) {
      setError(`"${over.name}" is over the 20 MB per-file limit. Remove it and choose again.`);
      return;
    }
    setFiles((prev) => [...prev, ...picked]);
    setError(null);
  }

  function goStep(next: 1 | 2) {
    setStep(next);
    window.scrollTo(0, 0);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // Caught here rather than left to the server, because the office list is already on screen
    // and a person should not have to press Save to learn which row is short a name.
    const unnamed = form.recipient_office_ids.filter((id) => !form.assigned[id]);
    if (unnamed.length > 0) {
      setError(
        `Name the officer who answers ${
          unnamed.length === 1 ? "the office marked For action" : `each of the ${unnamed.length} offices marked For action`
        }.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const created = await registerDocument(
        {
          ...form,
          sender_office_id: Number(form.sender_office_id),
          recipient_office_ids: form.recipient_office_ids.map(Number),
          information_office_ids: form.information_office_ids.map(Number),
          recipient_assignments: form.recipient_office_ids
            .filter((id) => form.assigned[id])
            .map((id) => ({ office_id: Number(id), user_id: Number(form.assigned[id]) })),
          date_of_letter: form.date_of_letter || null,
          due_date: form.due_date || null,
          tags: parseTags(form.tags),
          external_request_code: activeIntake?.req_code ?? (intakeCode || null),
        },
        files,
      );
      go(`/documents/${created.doc_code}`);
    } catch (err) {
      const anyErr = err as { message?: string; fields?: { path: string; message: string }[] };
      setError(anyErr.message ?? "The save failed.");
      for (const f of anyErr.fields ?? []) setFieldErrors((e2) => ({ ...e2, [f.path]: f.message }));
    } finally {
      setBusy(false);
    }
  }

  if (step === 1) {
    return (
      <Card className="@container mx-auto max-w-6xl">
        <CardHeader className="space-y-3 px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-semibold">Create File</h1>
            <span className="text-sm text-muted-foreground">Step 1 of 2</span>
          </div>
          <CreateProgress step={1} />
          <CardTitle className="pt-2 text-base"><h2>Attach the document</h2></CardTitle>
          <CardDescription>
            Add scanned pages or a PDF. You can also continue without attachments.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 px-4 sm:px-6">
          {activeIntake && (
            <p className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
              Registering forwarded request <span className="font-mono font-semibold">{activeIntake.req_code}</span> from {activeIntake.office_name}.
            </p>
          )}
          {error && <Failed message={error} onRetry={() => { setError(null); void loadRefs(); }} />}

          <label
            className={
              "block cursor-pointer rounded-lg border-2 border-dashed p-4 transition-colors sm:p-6 " +
              (dragging ? "border-primary bg-muted/60" : "border-border bg-muted/20 hover:bg-muted/40")
            }
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <span className="block text-base font-medium">Choose files or drop them here</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              PDF, JPG, or PNG. Up to 20 MB per file.
            </span>
            <input
              type="file"
              name="files"
              multiple
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => addFiles(e.target.files)}
              className="mt-4 block min-h-11 w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-4 file:font-medium hover:file:bg-muted"
            />
          </label>

          {files.length > 0 && (
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium tabular-nums">
                  {files.length} {files.length === 1 ? "file" : "files"} attached
                </span>
                <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setFiles([])}>
                  Clear all
                </Button>
              </div>
              <ul className="divide-y">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="wrap-anywhere font-medium">{f.name}</p>
                      <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                        {f.size < 1024 ? `${f.size} B` : f.size < 1024 * 1024 ? `${Math.round(f.size / 1024)} kB` : `${(f.size / (1024 * 1024)).toFixed(1)} MB`}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11 shrink-0"
                      aria-label={`Remove ${f.name}`}
                      onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-sm text-muted-foreground">Files stay on this computer until you save the document in step 2.</p>
          <div className="flex flex-wrap gap-3 border-t pt-4">
            <Button type="button" onClick={() => goStep(2)} className="min-h-11">
              {files.length > 0
                ? `Continue with ${files.length} ${files.length === 1 ? "file" : "files"}`
                 : "Continue without files"}
            </Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => go("/")}>
              Cancel
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const label = "block min-w-0 space-y-1.5 text-sm font-medium";

  return (
    <form onSubmit={save} className="mx-auto max-w-6xl">
      <Card className="@container">
        <CardHeader className="space-y-3 px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-semibold">Create File</h1>
            <span className="text-sm text-muted-foreground">Step 2 of 2</span>
          </div>
          <CreateProgress step={2} />
          <CardDescription>
            {files.length} {files.length === 1 ? "file" : "files"} attached. Nothing is saved yet.
          </CardDescription>
          <p className="text-xs text-muted-foreground wrap-anywhere">Code pattern on save: <span className="font-mono text-foreground">{codePattern}</span></p>
        </CardHeader>
        <CardContent className="space-y-6 px-4 sm:px-6">
          {!refs && !error && <p role="status" className="text-sm text-muted-foreground">Loading office and document type lists.</p>}
          {error && !Object.values(fieldErrors).some(Boolean) && (
            <Failed message={error} onRetry={() => { setError(null); if (!refs) void loadRefs(); }} />
          )}

          <fieldset className="min-w-0 space-y-4 border-t pt-4">
          <legend className="px-1 text-base font-semibold">Document details</legend>
          <p className="text-xs text-muted-foreground">Subject, document type, sender office, and received date are required.</p>
          <div className="grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-4">
            <label className={label}>
              Document type
              <select
                name="type_code"
                className={field}
                value={form.type_code}
                onChange={(e) => set("type_code", e.target.value)}
                aria-invalid={Boolean(fieldErrors.type_code)}
                required
              >
                {selectedTypes.map((t) => (
                  <option key={t.type_code} value={t.type_code}>
                    {t.name} ({t.prefix})
                  </option>
                ))}
              </select>
              {fieldErrors.type_code && (
                <span className="text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.type_code}
                </span>
              )}
            </label>

            <label className={label}>
              Classification
              <select
                name="classification"
                className={field}
                value={form.classification}
                onChange={(e) => set("classification", e.target.value)}
              >
                {["Public", "Confidential", "Restricted", "For Official Use Only"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              {fieldErrors.classification && (
                <span className="text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.classification}
                </span>
              )}
            </label>

            <label className={label}>
              Priority
              <select name="priority" className={field} value={form.priority} onChange={(e) => set("priority", e.target.value)}>
                {["Usual", "Urgent", "For Reply"].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              {fieldErrors.priority && (
                <span className="text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.priority}
                </span>
              )}
            </label>

            <label className={label}>
              Direction
              <select name="direction" className={field} value={form.direction} onChange={(e) => set("direction", e.target.value)}>
                <option value="incoming">Incoming</option>
                <option value="outgoing">Outgoing</option>
              </select>
              {fieldErrors.direction && (
                <span className="text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.direction}
                </span>
              )}
            </label>
          </div>

          <label className={label}>
            Subject
            <input
              name="title"
              autoFocus
              className={field}
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              maxLength={500}
              required
              aria-invalid={Boolean(fieldErrors.title)}
              aria-describedby={fieldErrors.title ? "err-title" : undefined}
            />
            {fieldErrors.title && (
              <span id="err-title" className="text-sm font-normal text-destructive" role="alert">
                {fieldErrors.title}
              </span>
            )}
          </label>

          <label className={label}>
            <span>Description <span className="font-normal text-muted-foreground">(optional)</span></span>
            <textarea
              name="description"
              className={`${field} min-h-24 resize-y`}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              maxLength={4000}
            />
            {fieldErrors.description && (
              <span className="text-sm font-normal text-destructive" role="alert">
                {fieldErrors.description}
              </span>
            )}
          </label>
          </fieldset>

          <fieldset className="min-w-0 space-y-4 border-t pt-4">
          <legend className="px-1 text-base font-semibold">Offices &amp; routing</legend>
          <div className="grid items-start gap-5 @3xl:grid-cols-2">
            <label className={label}>
              Sender office
              <select
                name="sender_office_id"
                className={field}
                value={form.sender_office_id}
                onChange={(e) => set("sender_office_id", e.target.value)}
                aria-invalid={Boolean(fieldErrors.sender_office_id)}
                required
              >
                <option value="">Choose an office</option>
                {openOffices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-muted-foreground">
                Pick from the office directory.
              </span>
              {fieldErrors.sender_office_id && (
                <span className="block text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.sender_office_id}
                </span>
              )}
            </label>

            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Recipient offices</legend>
              <p className="pb-2 text-xs text-muted-foreground">{form.recipient_office_ids.length} for action · {form.information_office_ids.length} for information</p>
              <div className="max-h-60 divide-y overflow-y-auto overscroll-contain rounded-md border bg-card px-3">
                {openOffices.map((o) => {
                  const isAction = form.recipient_office_ids.includes(String(o.id));
                  const isInfo = form.information_office_ids.includes(String(o.id));
                  return (
                    <div
                      key={o.id}
                      className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 text-sm"
                    >
                      <label className="flex min-h-11 min-w-0 flex-1 basis-48 items-center gap-2 wrap-anywhere">
                        <input
                          type="checkbox"
                          name="recipient_office_ids"
                          checked={isAction || isInfo}
                          onChange={(e) => {
                            set(
                              "recipient_office_ids",
                              e.target.checked
                                ? [...form.recipient_office_ids, String(o.id)]
                                : form.recipient_office_ids.filter((x) => x !== String(o.id)),
                            );
                            set(
                              "information_office_ids",
                              form.information_office_ids.filter((x) => x !== String(o.id)),
                            );
                          }}
                        />
                        {o.name}
                      </label>
                      {(isAction || isInfo) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Copy kind for ${o.name}`}
                            className={`${field} w-auto min-w-40`}
                            value={isInfo ? "information" : "action"}
                            onChange={(e) => {
                              const wantInfo = e.target.value === "information";
                              set(
                                "recipient_office_ids",
                                wantInfo
                                  ? form.recipient_office_ids.filter((x) => x !== String(o.id))
                                  : [...form.recipient_office_ids, String(o.id)],
                              );
                              set(
                                "information_office_ids",
                                wantInfo
                                  ? [...form.information_office_ids, String(o.id)]
                                  : form.information_office_ids.filter((x) => x !== String(o.id)),
                              );
                            }}
                          >
                            <option value="action">For action</option>
                            <option value="information">For information</option>
                          </select>
                          {/* Shown beside the kind, not below it, so ticking one office reveals both
                              choices at once and nobody has to discover the second control. */}
                          <select
                            aria-label={`Officer who answers for ${o.name}`}
                            className={`${field} w-auto min-w-44`}
                            disabled={!isAction}
                            value={form.assigned[String(o.id)] ?? ""}
                            onChange={(e) =>
                              set("assigned", { ...form.assigned, [String(o.id)]: e.target.value })
                            }
                          >
                            <option value="">
                              {isAction
                                ? (officersByOffice.get(o.id)?.length ?? 0) > 0
                                  ? "Choose the officer who answers"
                                  : "No officer to name in this office"
                                : "No officer needed"}
                            </option>
                            {(officersByOffice.get(o.id) ?? []).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.full_name} ({ROLE_NAMES[p.role] ?? p.role})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="pt-2 text-xs text-muted-foreground">For action requests a response from the one officer named. For information sends a copy without requesting action.</p>
              <p className="text-xs text-muted-foreground">Leave all offices unchecked to save as Logged and route later.</p>
              {fieldErrors.recipient_office_ids && (
                <span className="block text-sm text-destructive" role="alert">
                  {fieldErrors.recipient_office_ids}
                </span>
              )}
            </fieldset>
          </div>
          </fieldset>

          <fieldset className="min-w-0 space-y-4 border-t pt-4">
          <legend className="px-1 text-base font-semibold">Document dates</legend>
          <div className="grid gap-4 @2xl:grid-cols-3">
            <label className={label}>
              <span>Date of letter <span className="font-normal text-muted-foreground">(optional)</span></span>
              <input
                type="date"
                name="date_of_letter"
                className={field}
                value={form.date_of_letter}
                onChange={(e) => set("date_of_letter", e.target.value)}
              />
              {fieldErrors.date_of_letter && (
                <span className="text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.date_of_letter}
                </span>
              )}
            </label>
            <label className={label}>
              Received date
              <input
                type="date"
                name="received_date"
                className={field}
                value={form.received_date}
                onChange={(e) => set("received_date", e.target.value)}
                required
                aria-invalid={Boolean(fieldErrors.received_date)}
                aria-describedby={fieldErrors.received_date ? "err-received" : undefined}
              />
            </label>
            <label className={label}>
              <span>Due date <span className="font-normal text-muted-foreground">(optional)</span></span>
              <input
                type="date"
                name="due_date"
                className={field}
                value={form.due_date}
                onChange={(e) => set("due_date", e.target.value)}
              />
              {fieldErrors.due_date && (
                <span className="text-sm font-normal text-destructive" role="alert">
                  {fieldErrors.due_date}
                </span>
              )}
            </label>
          </div>
          {fieldErrors.received_date && (
            <p id="err-received" className="text-sm text-destructive" role="alert">
              {fieldErrors.received_date}
            </p>
          )}
          </fieldset>

          <TagField value={form.tags} onChange={(value) => set("tags", value)} error={fieldErrors.tags} />

          <div className="flex flex-wrap gap-3 border-t pt-4">
            <Button type="submit" disabled={busy || !refs} className="min-h-11">
              {busy
                ? "Saving"
                : `Save ${files.length ? `and upload ${files.length} ${files.length === 1 ? "file" : "files"}` : "document"}`}
            </Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => goStep(1)}>
              Back to scans
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => go("/")}>
              Discard
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

function CreateProgress({ step }: { step: 1 | 2 }) {
  return (
    <ol aria-label="Registration steps" className="flex flex-wrap gap-x-6 gap-y-2 border-b pb-4 text-sm">
      {["Attach files", "Add details"].map((name, index) => (
        <li key={name} aria-current={step === index + 1 ? "step" : undefined}
          className={`flex items-center gap-2 ${step === index + 1 ? "font-semibold" : "text-muted-foreground"}`}>
          <span aria-hidden className={`grid size-7 place-items-center rounded-md border text-xs ${step === index + 1 ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>
            {index + 1}
          </span>
          {name}
        </li>
      ))}
    </ol>
  );
}
