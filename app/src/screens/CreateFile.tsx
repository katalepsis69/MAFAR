import { useCallback, useEffect, useMemo, useState } from "react";
import { registerDocument, reference, type DocType, type Office, type SessionUser } from "@/api";
import { go } from "@/router";
import { manilaToday } from "@/clock";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Failed } from "@/components/states";
import { field } from "@/components/field";

/**
 * S-03 then S-04, the two-step registration the wireframes specify (FR-DOC-05, UC-01).
 *
 * S-03 captures the scans and S-04 the details. The files are held in this component only:
 * nothing is sent until Save, which posts the multipart form and lets the server write the
 * code, the row and the files in one transaction. Abandoning the form therefore uploads
 * nothing and leaves nothing on the server (acceptance criterion 12), which is why there is
 * no staging folder and no orphan sweeper anywhere in this project.
 */
export function CreateFile({ user }: { user: SessionUser }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [refs, setRefs] = useState<{ offices: Office[]; types: DocType[] } | null>(null);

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

  const selectedTypes: DocType[] = useMemo(() => refs?.types.filter((t) => t.is_active === 1) ?? [], [refs]);
  const openOffices: Office[] = useMemo(
    () => refs?.offices.filter((o) => (o.is_active ?? 1) === 1) ?? [],
    [refs],
  );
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
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const created = await registerDocument(
        {
          ...form,
          sender_office_id: Number(form.sender_office_id),
          recipient_office_ids: form.recipient_office_ids.map(Number),
          date_of_letter: form.date_of_letter || null,
          due_date: form.due_date || null,
          tags: form.tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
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
      <Card>
        <CardHeader className="px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-semibold">Create File</h1>
            <span className="rounded-md border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
              Step 1 of 2 · Scan
            </span>
          </div>
          <CardTitle className="mt-1 text-base">Scan or attach the document</CardTitle>
          <CardDescription>
            Attach the scans or the PDF now. They stay on this computer until you press Save,
            so leaving this form uploads nothing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-6">
          {error && <Failed message={error} onRetry={() => { setError(null); void loadRefs(); }} />}

          <label
            className={
              "block cursor-pointer rounded-lg border-2 border-dashed p-6 transition-colors " +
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
            <span className="block text-sm font-medium">Drop PDF, JPG, or PNG files here, or choose files</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Up to 20 MB per file. The server checks file bytes, not the extension.
            </span>
            <input
              type="file"
              name="files"
              multiple
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => addFiles(e.target.files)}
              className="mt-3 block w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-4 file:font-medium hover:file:bg-muted"
            />
          </label>

          {files.length > 0 && (
            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-medium tabular-nums">
                  {files.length} {files.length === 1 ? "file" : "files"} attached
                </span>
                <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={() => setFiles([])}>
                  Clear all
                </Button>
              </div>
              <ul className="divide-y">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <span className="truncate">
                      {f.name}{" "}
                      <span className="tabular-nums text-muted-foreground">
                        ({f.size < 1024 ? `${f.size} B` : `${(f.size / 1024).toFixed(0)} kB`})
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11 shrink-0 sm:min-h-9"
                      onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-1">
            <Button type="button" onClick={() => goStep(2)} className="min-h-11">
              {files.length > 0
                ? `Continue with ${files.length} ${files.length === 1 ? "file" : "files"}`
                : "Skip scanning and add details"}
            </Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => go("/")}>
              Cancel
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const label = "block space-y-1 text-sm font-medium";

  return (
    <form onSubmit={save}>
      <Card>
        <CardHeader className="px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-semibold">Create File</h1>
            <span className="rounded-md border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
              Step 2 of 2 · Details
            </span>
          </div>
          <CardDescription className="mt-1">
            {files.length} {files.length === 1 ? "file" : "files"} attached. Code pattern on save:{" "}
            <span className="font-mono text-xs text-foreground">{codePattern}</span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-6">
          {error && !Object.values(fieldErrors).some(Boolean) && (
            <Failed message={error} onRetry={() => { setError(null); if (!refs) void loadRefs(); }} />
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
            Description
            <textarea
              name="description"
              className={`${field} min-h-16`}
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

          <div className="grid gap-4 md:grid-cols-2">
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
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border bg-card p-2">
                {openOffices.map((o) => (
                  <label key={o.id} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
                    <input
                      type="checkbox"
                      name="recipient_office_ids"
                      checked={form.recipient_office_ids.includes(String(o.id))}
                      onChange={(e) =>
                        set(
                          "recipient_office_ids",
                          e.target.checked
                            ? [...form.recipient_office_ids, String(o.id)]
                            : form.recipient_office_ids.filter((x) => x !== String(o.id)),
                        )
                      }
                    />
                    {o.name}
                  </label>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">
                Leave empty to register as Logged and route later.
              </span>
              {fieldErrors.recipient_office_ids && (
                <span className="block text-sm text-destructive" role="alert">
                  {fieldErrors.recipient_office_ids}
                </span>
              )}
            </fieldset>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className={label}>
              Date of letter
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
              Due date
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

          <label className={label}>
            Tags
            <input
              name="tags"
              className={field}
              value={form.tags}
              onChange={(e) => set("tags", e.target.value)}
              placeholder="comma, separated, labels"
            />
            <span className="text-xs font-normal text-muted-foreground">Optional, comma separated.</span>
            {fieldErrors.tags && (
              <span className="block text-sm font-normal text-destructive" role="alert">
                {fieldErrors.tags}
              </span>
            )}
          </label>

          <div className="flex flex-wrap gap-3 pt-1">
            <Button type="submit" disabled={busy} className="min-h-11">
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
