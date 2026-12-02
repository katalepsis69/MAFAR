import { useState } from "react";
import {
  createType,
  makeSnapshot,
  reference,
  runSweep,
  saveOffice,
  setType,
  systemInfo,
  type DocType,
} from "@/api";
import { useResource } from "@/use-resource";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Failed, Loading } from "@/components/states";
import { field } from "@/components/field";
import { cn } from "cn";

const LEVELS = ["municipal", "provincial", "ministry"] as const;

function formatBytes(bytes: number): string {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(1)} GB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/**
 * S-11 Maintenance (FR-ADM-02, FR-ADM-04, FR-OPS-01, FR-OPS-02). Offices and document types are
 * the two directories the rest of the system reads: offices behind every sender and recipient
 * picker, types behind the code prefix. The sequence counters are read-only here on purpose,
 * because FR-DOC-07 and FR-QR-02 forbid reusing or decrementing a number that was ever allocated.
 */
export function Maintenance() {
  const [state, load] = useResource(async () => {
    const [refs, system] = await Promise.all([reference(), systemInfo()]);
    return { refs, system };
  }, [], "maintenance");
  const [notice, setNotice] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRetire, setConfirmRetire] = useState<number | null>(null);
  const [addingType, setAddingType] = useState<{ name: string; prefix: string; is_coa: boolean } | null>(null);
  const [renamingType, setRenamingType] = useState<{ id: number; name: string } | null>(null);
  const [editing, setEditing] = useState<{
    id: number | null;
    name: string;
    code: string;
    level: string;
    is_active: boolean;
  } | null>(null);

  async function withBusy(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setNotice(null);
    try {
      const text = await fn();
      if (text) setNotice({ bad: false, text });
    } catch (e) {
      setNotice({ bad: true, text: e instanceof Error ? e.message : "That did not work." });
    } finally {
      setBusy(null);
    }
  }

  if (state.kind === "loading") {
    return (
      <Card>
        <CardContent className="p-0">
          <Loading what="Loading offices, types, sequences and storage." />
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

  const { refs, system } = state.data;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Maintenance</h1>

      {notice && (
        <p
          className={
            "rounded-md border bg-card px-3 py-2 text-sm " +
            (notice.bad
              ? "border-destructive/40 text-destructive"
              : "border-approved/40 text-approved")
          }
          role={notice.bad ? "alert" : "status"}
        >
          {notice.text}
        </p>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-6">
          <div>
            <CardTitle>Document types</CardTitle>
            <CardDescription>
              Each type's prefix fixes the shape of every document code, so a prefix already
              printed on labels is permanent.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 sm:min-h-9"
            disabled={addingType !== null}
            onClick={() => setAddingType({ name: "", prefix: "", is_coa: false })}
          >
            Add type
          </Button>
        </CardHeader>
        <CardContent className="space-y-3 px-6">
          {addingType && (
            <form
              className="grid gap-3 rounded-md border bg-muted/40 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto] sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void withBusy("addType", async () => {
                  const created = await createType(addingType);
                  setAddingType(null);
                  load();
                  return `Document type added: ${created.name} (${created.prefix}).`;
                });
              }}
            >
              <label className="space-y-1.5 text-sm">
                Name
                <input
                  className={field}
                  value={addingType.name}
                  onChange={(e) => setAddingType({ ...addingType, name: e.target.value })}
                  placeholder="Special Order"
                  required
                />
              </label>
              <label className="space-y-1.5 text-sm">
                Prefix (2-4 letters)
                <input
                  className={cn(field, "font-mono uppercase")}
                  value={addingType.prefix}
                  onChange={(e) => setAddingType({ ...addingType, prefix: e.target.value })}
                  placeholder="SO"
                  maxLength={4}
                  pattern="[A-Za-z]{2,4}"
                  required
                />
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={addingType.is_coa}
                  onChange={(e) => setAddingType({ ...addingType, is_coa: e.target.checked })}
                />
                COA
              </label>
              <div className="flex gap-2">
                <Button type="submit" size="sm" className="min-h-11 sm:min-h-9" disabled={busy === "addType"}>
                  {busy === "addType" ? "Saving" : "Create"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  onClick={() => setAddingType(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
          {refs.types.map((t: DocType) => {
            const retiring = confirmRetire === t.id;
            const renaming = renamingType?.id === t.id;
            return (
              <div key={t.id} className="flex flex-wrap items-center gap-3 border-b pb-2 text-sm last:border-0">
                <span className="font-mono text-xs">{t.prefix}</span>
                {renaming ? (
                  <form
                    className="flex min-w-40 flex-1 flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void withBusy(`ren${t.id}`, async () => {
                        const updated = await setType(t.id, { name: renamingType.name });
                        setRenamingType(null);
                        load();
                        return `Renamed type ${t.prefix} to ${updated.name}.`;
                      });
                    }}
                  >
                    <input
                      aria-label={`Rename ${t.name}`}
                      className={cn(field, "max-w-64")}
                      value={renamingType.name}
                      onChange={(e) => setRenamingType({ ...renamingType, name: e.target.value })}
                      required
                    />
                    <Button type="submit" size="sm" className="min-h-11 sm:min-h-9" disabled={busy === `ren${t.id}`}>
                      Save
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:min-h-9"
                      onClick={() => setRenamingType(null)}
                    >
                      Cancel
                    </Button>
                  </form>
                ) : (
                  <span className="min-w-40 flex-1">
                    {t.name}
                    {t.is_active === 0 && <span className="ml-2 text-destructive">retired</span>}
                  </span>
                )}
                {t.is_coa === 1 && (
                  <span className="rounded bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">COA</span>
                )}
                {!renaming && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-9"
                    onClick={() => setRenamingType({ id: t.id, name: t.name })}
                  >
                    Rename
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  disabled={busy === `coa${t.id}`}
                  onClick={() =>
                    void withBusy(`coa${t.id}`, async () => {
                      await setType(t.id, { is_coa: t.is_coa === 0 });
                      load();
                      return `${t.name} ${t.is_coa === 0 ? "marked as a COA document" : "removed from COA documents"}.`;
                    })
                  }
                >
                  {t.is_coa === 1 ? "Remove COA mark" : "Mark as COA"}
                </Button>
                {retiring ? (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="destructive"
                      className="min-h-11 sm:min-h-9"
                      disabled={busy === `act${t.id}`}
                      onClick={() =>
                        void withBusy(`act${t.id}`, async () => {
                          setConfirmRetire(null);
                          await setType(t.id, { is_active: false });
                          load();
                          return `${t.name} retired from new registrations.`;
                        })
                      }
                    >
                      Confirm retire
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 sm:min-h-9"
                      onClick={() => setConfirmRetire(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant={t.is_active ? "outline" : "default"}
                    className="min-h-11 sm:min-h-9"
                    disabled={busy === `act${t.id}`}
                    onClick={() => {
                      if (t.is_active === 1) {
                        setConfirmRetire(t.id);
                        return;
                      }
                      void withBusy(`act${t.id}`, async () => {
                        await setType(t.id, { is_active: true });
                        load();
                        return `${t.name} restored.`;
                      });
                    }}
                  >
                    {t.is_active ? "Retire" : "Restore"}
                  </Button>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-6">
          <div>
            <CardTitle>Offices</CardTitle>
            <CardDescription className="mt-1">
              The directory behind every sender and recipient picker. Renaming an office also
              updates the search text of the documents that mention it.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 sm:min-h-9"
            disabled={editing !== null}
            onClick={() => setEditing({ id: null, name: "", code: "", level: "municipal", is_active: true })}
          >
            Add office
          </Button>
        </CardHeader>
        <CardContent className="space-y-3 px-6">
          {editing && (
            <form
              className="grid gap-3 rounded-md border bg-muted/40 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void withBusy("office", async () => {
                  const created = editing.id === null;
                  const saved = await saveOffice({
                    id: editing.id ?? undefined,
                    name: editing.name,
                    code: editing.code,
                    level: editing.level,
                    is_active: editing.is_active,
                  });
                  load();
                  setEditing(null);
                  return `${created ? "Office" : "Office updated"}: ${saved.name} (${saved.code}), ${saved.level}.`;
                });
              }}
            >
              <label className="space-y-1.5 text-sm">
                Name
                <input
                  className={field}
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Municipal Agriculture Office"
                  required
                />
              </label>
              <label className="space-y-1.5 text-sm">
                Short code
                <input
                  className={cn(field, "font-mono uppercase")}
                  value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  placeholder="MAO-KID"
                  maxLength={12}
                  required
                />
              </label>
              <label className="space-y-1.5 text-sm">
                Level
                <select
                  className={field}
                  value={editing.level}
                  onChange={(e) => setEditing({ ...editing, level: e.target.value })}
                >
                  {LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                <Button type="submit" size="sm" className="min-h-11 sm:min-h-9" disabled={busy === "office"}>
                  {busy === "office" ? "Saving" : editing.id === null ? "Create" : "Save"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <ul className="space-y-1 text-sm">
            {refs.offices.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 border-b pb-2 last:border-0">
                <span className="min-w-40 flex-1">
                  {o.name} <span className="font-mono text-xs text-muted-foreground">{o.code}</span>
                </span>
                <span className="text-muted-foreground">{o.level}</span>
                {o.is_active === 0 && <span className="text-destructive">closed</span>}
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  disabled={editing !== null}
                  onClick={() =>
                    setEditing({
                      id: o.id,
                      name: o.name,
                      code: o.code,
                      level: o.level,
                      is_active: (o.is_active ?? 1) === 1,
                    })
                  }
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11 sm:min-h-9"
                  disabled={busy === `off${o.id}`}
                  onClick={() =>
                    void withBusy(`off${o.id}`, async () => {
                      const saved = await saveOffice({
                        id: o.id,
                        name: o.name,
                        code: o.code,
                        level: o.level,
                        is_active: o.is_active === 0,
                      });
                      load();
                      return `${saved.name} is ${saved.is_active === 0 ? "closed to new routing" : "open again"}.`;
                    })
                  }
                >
                  {o.is_active === 0 ? "Reopen" : "Close office"}
                </Button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            A closed office stays on old documents and disappears from new routing pickers.
          </p>
        </CardContent>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="px-6">
            <CardTitle>Sequences</CardTitle>
            <CardDescription>
              Counters allocated per type and year. An issued number is never reused or decremented.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6">
            {refs.sequences.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing allocated yet.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {refs.sequences.map((s) => (
                  <li key={`${s.type_code}-${s.yr}`} className="flex justify-between gap-4 border-b pb-1.5 last:border-0">
                    <span className="font-mono text-xs">
                      MAFAR-{s.type_code}-{s.yr}
                    </span>
                    <span className="tabular-nums">up to {String(s.last_number).padStart(5, "0")}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="px-6">
            <CardTitle>Storage and backup</CardTitle>
            <CardDescription>
              {system.documents} {system.documents === 1 ? "document" : "documents"}, {system.audit}{" "}
              audit {system.audit === 1 ? "row" : "rows"}, {system.users}{" "}
              {system.users === 1 ? "account" : "accounts"}. {system.journal.toUpperCase()} mode,
              integrity check {system.integrity}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 px-4 text-sm sm:px-6">
            <p className="break-words">
              Attachments folder: <span className="break-all font-mono text-xs">{system.files_dir}</span>
            </p>
            {system.disk && (
              <div className="space-y-1.5">
                <p className="tabular-nums">
                  Disk space:{" "}
                  <span className={system.disk.used_pct >= 80 ? "font-medium text-destructive" : "font-medium"}>
                    {formatBytes(system.disk.free_bytes)} free of {formatBytes(system.disk.total_bytes)} ({system.disk.used_pct}% used)
                  </span>
                </p>
                {system.disk.used_pct >= 80 && (
                  <p className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-destructive" role="alert">
                    Attachment volume is at {system.disk.used_pct}% capacity (80% warning threshold). Free space or move storage before uploads stop.
                  </p>
                )}
              </div>
            )}
            <p>
              Proxy trusted for client addresses:{" "}
              <span className={system.trust_proxy ? "text-approved" : "text-muted-foreground"}>
                {system.trust_proxy ? "yes" : "no (direct peer address is recorded)"}
              </span>
            </p>

            {system.backups.configured ? (
              <div className="space-y-1">
                <p className="break-words">
                  Snapshot destination: <span className="break-all font-mono text-xs">{system.backups.dir}</span>{" "}
                  <span className="text-muted-foreground">
                    (kept 30 days; use a path on a second disk when one is available)
                  </span>
                </p>
                <ul className="space-y-1">
                  {system.backups.files.slice(0, 5).map((f) => (
                    <li key={f.name} className="flex items-baseline justify-between gap-4">
                      <span className="min-w-0 flex-1 break-all font-mono text-xs">{f.name}</span>
                      <span className="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                        {(f.bytes / 1048576).toFixed(1)} MB
                      </span>
                    </li>
                  ))}
                  {system.backups.files.length === 0 && <li className="text-muted-foreground">No snapshots yet.</li>}
                </ul>
              </div>
            ) : (
              <p className="rounded-md border border-pending/40 bg-card px-3 py-2 text-pending">
                No snapshot destination is configured, so nightly backups cannot run. Set
                MAFAR_BACKUP_DIR to a path on a second disk, and agree with the agency who checks it.
              </p>
            )}

            <div className="flex flex-wrap gap-3">
              <Button
                className="min-h-11"
                disabled={busy === "snap"}
                onClick={() =>
                  void withBusy("snap", async () => {
                    const r = await makeSnapshot();
                    load();
                    return `Snapshot written to ${r.file} (${(r.bytes / 1048576).toFixed(1)} MB).`;
                  })
                }
              >
                Take snapshot now
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy === "sweep"}
                onClick={() =>
                  void withBusy("sweep", async () => {
                    const r = await runSweep();
                    return `Sweep ran: ${r.notified} ${r.notified === 1 ? "notification" : "notifications"} sent, ${r.overdue} overdue, ${r.advance} due tomorrow.`;
                  })
                }
              >
                Run alert sweep now
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
