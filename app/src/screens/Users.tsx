import { useState } from "react";
import { accounts, createAccount, reference, rememberCreatedAccount, setAccountActive, updateAccount, type Account } from "@/api";
import { useResource } from "@/use-resource";
import { manilaStamp } from "@/clock";
import { ROLE_NAMES } from "@/nav";
import { formatFullName, formatFullNameLive } from "@/shared/names";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { field, fieldInline } from "@/components/field";

/**
 * S-10 User Management (FR-ADM-01, MR-1). Deactivation takes effect on the target's next
 * request rather than when their cookie lapses, and the server also drops their sessions at
 * that moment (FR-AUTH-05, acceptance criterion 11).
 */
export function Users({ currentUserId }: { currentUserId?: number }) {
  const [state, load] = useResource(async () => {
    const [a, r] = await Promise.all([accounts(), reference()]);
    return {
      rows: a.accounts,
      // An account placed in a closed office can sign in and hold nothing, so the picker offers
      // only offices that are open (FR-DOC-04, FR-ADM-01).
      offices: r.offices.filter((o) => (o.is_active ?? 1) === 1),
    };
  }, [], "users");
  const [form, setForm] = useState({
    username: "",
    full_name: "",
    role: "R1",
    office_id: "",
    password: "",
  });
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; role: string; office_id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreateNotice(null);
    try {
      const formattedName = formatFullName(form.full_name);
      const r = await createAccount({ ...form, full_name: formattedName, office_id: Number(form.office_id) });
      rememberCreatedAccount({
        username: r.username,
        full_name: formattedName,
        role: form.role,
      });
      setCreateNotice(`Account ${r.username} created.`);
      setForm({ username: "", full_name: "", role: "R1", office_id: "", password: "" });
      load();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "The account was not created.");
    }
  }

  async function saveEdit(a: Account) {
    if (!editing) return;
    setError(null);
    setNotice(null);
    try {
      await updateAccount(a.id, {
        role: editing.role,
        office_id: Number(editing.office_id),
      });
      setEditing(null);
      setNotice(`${a.username} updated.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The account was not updated.");
    }
  }

  async function unlock(a: Account) {
    setError(null);
    setNotice(null);
    try {
      await updateAccount(a.id, { unlock: true });
      setNotice(`${a.username} unlocked.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlock account.");
    }
  }

  const offices = state.kind === "ready" ? state.data.offices : [];
  const rows = state.kind === "ready" ? state.data.rows : [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="px-4 sm:px-6">
          <h1 className="text-2xl font-semibold">User management</h1>
          <CardDescription className="mt-1">
            Accounts for the six roles. Create, edit roles and offices, or deactivate accounts here.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {(error || notice) && (
            <p
              className={
                "mx-4 mb-3 rounded-md border bg-card px-3 py-2 text-sm sm:mx-6 " +
                (error
                  ? "border-destructive/40 text-destructive"
                  : "border-approved/40 text-approved")
              }
              role={error ? "alert" : "status"}
            >
              {error ?? notice}
            </p>
          )}
          {state.kind === "loading" && <Loading what="Loading accounts." />}
          {state.kind === "error" && <Failed message={state.message} onRetry={load} />}
          {state.kind === "ready" && (
            <>
              <ul className="divide-y border-t sm:hidden" aria-busy={state.refreshing || undefined}>
                {rows.map((a) => {
                  const isSelf = currentUserId != null && a.id === currentUserId;
                  const confirming = confirmId === a.id;
                  return (
                    <li key={a.id} className="space-y-2 px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium">
                            {a.full_name}
                            {isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            <span className="font-mono">{a.username}</span> · {ROLE_NAMES[a.role] ?? a.role}
                            {a.office ? ` · ${a.office}` : ""}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs tabular-nums">
                          {a.is_active === 0 ? (
                            <span className="text-destructive">deactivated</span>
                          ) : a.is_locked_until ? (
                            <span className="text-pending">locked until {manilaStamp(a.is_locked_until)}</span>
                          ) : a.failed_attempts > 0 ? (
                            <span className="text-muted-foreground">
                              {a.failed_attempts} failed {a.failed_attempts === 1 ? "attempt" : "attempts"}
                            </span>
                          ) : (
                            <span className="text-approved">active</span>
                          )}
                        </span>
                      </div>
                      {isSelf ? (
                        <p className="text-xs text-muted-foreground">Current session</p>
                      ) : editing?.id === a.id ? (
                        <div className="space-y-2 rounded-md border bg-muted/30 p-2.5">
                          <select
                            aria-label="Edit role"
                            className={field}
                            value={editing.role}
                            onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                          >
                            {Object.entries(ROLE_NAMES).map(([code, name]) => (
                              <option key={code} value={code}>
                                {code} · {name}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="Edit office"
                            className={field}
                            value={editing.office_id}
                            onChange={(e) => setEditing({ ...editing, office_id: e.target.value })}
                          >
                            {offices.map((o) => (
                              <option key={o.id} value={String(o.id)}>
                                {o.name}
                              </option>
                            ))}
                          </select>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" className="min-h-11" onClick={() => void saveEdit(a)}>
                              Save
                            </Button>
                            <Button size="sm" variant="outline" className="min-h-11" onClick={() => setEditing(null)}>
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : confirming ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="destructive"
                            className="min-h-11"
                            onClick={async () => {
                              setConfirmId(null);
                              setError(null);
                              setNotice(null);
                              try {
                                await setAccountActive(a.id, false);
                                setNotice(`${a.username} deactivated.`);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "The account was not changed.");
                              }
                              load();
                            }}
                          >
                            Confirm
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-11"
                            onClick={() => setConfirmId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-11"
                            onClick={() =>
                              setEditing({
                                id: a.id,
                                role: a.role,
                                office_id: a.office_id ? String(a.office_id) : String(offices[0]?.id ?? ""),
                              })
                            }
                          >
                            Edit
                          </Button>
                          {a.is_locked_until && (
                            <Button size="sm" variant="outline" className="min-h-11" onClick={() => void unlock(a)}>
                              Unlock
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-11"
                            onClick={async () => {
                              if (a.is_active === 1) {
                                setConfirmId(a.id);
                                return;
                              }
                              setError(null);
                              setNotice(null);
                              try {
                                await setAccountActive(a.id, true);
                                setNotice(`${a.username} reactivated.`);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "The account was not changed.");
                              }
                              load();
                            }}
                          >
                            {a.is_active === 0 ? "Reactivate" : "Deactivate"}
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="hidden overflow-x-auto px-6 sm:block" aria-busy={state.refreshing || undefined}>
              <table className="w-full text-sm">
                <caption className="sr-only">Accounts with role, office and lock state</caption>
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-4 font-medium">Username</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Name</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Role</th>
                    <th scope="col" className="hidden py-2 pr-4 font-medium md:table-cell">Office</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                    <th scope="col" className="py-2 pr-4 font-medium sr-only">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => {
                    const isSelf = currentUserId != null && a.id === currentUserId;
                    const confirming = confirmId === a.id;
                    return (
                      <tr key={a.id} className="border-b last:border-0 hover:bg-muted">
                        <td className="py-2.5 pr-4 font-mono text-xs whitespace-nowrap">{a.username}</td>
                        <td className="py-2.5 pr-4">
                          {a.full_name}
                          {isSelf && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                        </td>
                        <td className="py-2.5 pr-4">
                          {editing?.id === a.id ? (
                            <select
                              aria-label="Edit role"
                              className={fieldInline}
                              value={editing.role}
                              onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                            >
                              {Object.entries(ROLE_NAMES).map(([code, name]) => (
                                <option key={code} value={code}>
                                  {code} · {name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            ROLE_NAMES[a.role] ?? a.role
                          )}
                        </td>
                        <td className="hidden py-2.5 pr-4 text-muted-foreground md:table-cell">
                          {editing?.id === a.id ? (
                            <select
                              aria-label="Edit office"
                              className={fieldInline}
                              value={editing.office_id}
                              onChange={(e) => setEditing({ ...editing, office_id: e.target.value })}
                            >
                              {offices.map((o) => (
                                <option key={o.id} value={String(o.id)}>
                                  {o.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            a.office ?? "none"
                          )}
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums">
                          {a.is_active === 0 ? (
                            <span className="text-destructive">deactivated</span>
                          ) : a.is_locked_until ? (
                            <span className="text-pending">locked until {manilaStamp(a.is_locked_until)}</span>
                          ) : a.failed_attempts > 0 ? (
                            <span className="text-muted-foreground">
                              {a.failed_attempts} failed {a.failed_attempts === 1 ? "attempt" : "attempts"}
                            </span>
                          ) : (
                            <span className="text-approved">active</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 whitespace-nowrap">
                          {isSelf ? (
                            <span className="text-xs text-muted-foreground">Current session</span>
                          ) : editing?.id === a.id ? (
                            <div className="flex gap-1.5">
                              <Button size="sm" className="min-h-11 sm:min-h-9" onClick={() => void saveEdit(a)}>
                                Save
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-11 sm:min-h-9"
                                onClick={() => setEditing(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : confirming ? (
                            <div className="flex gap-1.5">
                              <Button
                                size="sm"
                                variant="destructive"
                                className="min-h-11 sm:min-h-9"
                                onClick={async () => {
                                  setConfirmId(null);
                                  setError(null);
                                  setNotice(null);
                                  try {
                                    await setAccountActive(a.id, false);
                                    setNotice(`${a.username} deactivated.`);
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : "The account was not changed.");
                                  }
                                  load();
                                }}
                              >
                                Confirm
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-11 sm:min-h-9"
                                onClick={() => setConfirmId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-11 sm:min-h-9"
                                onClick={() =>
                                  setEditing({
                                    id: a.id,
                                    role: a.role,
                                    office_id: a.office_id ? String(a.office_id) : String(offices[0]?.id ?? ""),
                                  })
                                }
                              >
                                Edit
                              </Button>
                              {a.is_locked_until && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="min-h-11 sm:min-h-9"
                                  onClick={() => void unlock(a)}
                                >
                                  Unlock
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                className="min-h-11 sm:min-h-9"
                                onClick={async () => {
                                  if (a.is_active === 1) {
                                    setConfirmId(a.id);
                                    return;
                                  }
                                  setError(null);
                                  setNotice(null);
                                  try {
                                    await setAccountActive(a.id, true);
                                    setNotice(`${a.username} reactivated.`);
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : "The account was not changed.");
                                  }
                                  load();
                                }}
                              >
                                {a.is_active === 0 ? "Reactivate" : "Deactivate"}
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length === 0 && (
                <Empty
                  title="No accounts yet."
                  next="Create the first one below; the sign-in screen refuses everyone until you do."
                />
              )}
            </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="px-4 sm:px-6">
          <CardTitle>Create an account</CardTitle>
          <CardDescription>
            Set the initial password, at least 10 characters. The user changes it on their own
            account screen afterwards.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <form onSubmit={create} className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1.5 text-sm">
              Username
              <input
                className={field}
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                required
                autoComplete="off"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              Full name
              <input
                className={field}
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: formatFullNameLive(e.target.value, f.full_name) }))}
                onBlur={() => setForm((f) => ({ ...f, full_name: formatFullName(f.full_name) }))}
                required
              />
            </label>
            <label className="space-y-1.5 text-sm">
              Role
              <select
                className={field}
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {Object.entries(ROLE_NAMES).map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} · {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              Office
              <select
                className={field}
                value={form.office_id}
                onChange={(e) => setForm({ ...form, office_id: e.target.value })}
                required
              >
                <option value="">Choose an office</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm md:col-span-2">
              Initial password
              <input
                className={field}
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                minLength={10}
                autoComplete="new-password"
              />
            </label>
            <div className="space-y-3 md:col-span-2">
              {(createError || createNotice) && (
                <p
                  className={
                    "rounded-md border bg-card px-3 py-2 text-sm " +
                    (createError
                      ? "border-destructive/40 text-destructive"
                      : "border-approved/40 text-approved")
                  }
                  role={createError ? "alert" : "status"}
                >
                  {createError ?? createNotice}
                </p>
              )}
              <Button type="submit" className="min-h-11 px-6">
                Create account
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
