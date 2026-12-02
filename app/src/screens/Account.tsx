import { useRef, useState } from "react";
import {
  accountSummary,
  changePassword,
  removeAvatar,
  revokeOtherSessions,
  updateProfile,
  uploadAvatar,
  type SessionUser,
} from "@/api";
import { useResource } from "@/use-resource";
import { manilaStamp } from "@/clock";
import { ROLE_NAMES } from "@/nav";
import { formatFullName, formatFullNameLive } from "@/shared/names";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";
import { field } from "@/components/field";
import { go } from "@/router";

const ACTIVITY_LABELS: Record<string, string> = {
  LOGIN: "Signed in",
  LOGOUT: "Signed out",
  PASSWORD_CHANGE: "Changed password",
  PROFILE_UPDATE: "Updated full name",
  AVATAR_UPDATE: "Updated profile photo",
  AVATAR_REMOVE: "Removed profile photo",
  SESSIONS_REVOKE: "Signed out other sessions",
  ACCOUNT_SIGNUP: "Created account",
};

/**
 * S-12 My Account (FR-AUTH-08). Role and office are read-only here (set by IT Personnel on
 * S-10 per FR-AUTH-02/FR-AUTH-03). Users can manage their photo, display name, password,
 * active sessions, and inspect their recent account activity.
 */
export function Account({
  user,
  onProfileUpdated,
}: {
  user: SessionUser;
  onProfileUpdated?: () => void;
}) {
  const [summary, reloadSummary] = useResource(accountSummary, [user.id], `account:${user.id}`);

  const fileRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);

  const [fullName, setFullName] = useState(user.full_name);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileDone, setProfileDone] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeNotice, setRevokeNotice] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const initials = user.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  async function onPickAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarError(null);
    setAvatarNotice(null);
    setAvatarBusy(true);
    try {
      await uploadAvatar(file);
      setAvatarNotice("Profile photo updated.");
      onProfileUpdated?.();
      reloadSummary();
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : "Could not upload profile photo.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function onRemoveAvatar() {
    setAvatarError(null);
    setAvatarNotice(null);
    setAvatarBusy(true);
    try {
      await removeAvatar();
      setAvatarNotice("Profile photo removed.");
      onProfileUpdated?.();
      reloadSummary();
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : "Could not remove profile photo.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileError(null);
    setProfileDone(false);
    setProfileBusy(true);
    try {
      const r = await updateProfile(formatFullName(fullName));
      setFullName(r.full_name);
      setProfileDone(true);
      onProfileUpdated?.();
      reloadSummary();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Could not update your name.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next !== again) {
      setError("The two new passwords do not match.");
      return;
    }
    setPwBusy(true);
    try {
      await changePassword(current, next);
      setDone(true);
      setCurrent("");
      setNext("");
      setAgain("");
      reloadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The password was not changed.");
    } finally {
      setPwBusy(false);
    }
  }

  async function revokeOthers() {
    setRevokeBusy(true);
    setRevokeError(null);
    setRevokeNotice(null);
    try {
      const r = await revokeOtherSessions();
      setRevokeNotice(
        r.revoked === 0
          ? "No other active sessions were signed in."
          : `Signed out ${r.revoked} other ${r.revoked === 1 ? "session" : "sessions"}.`,
      );
      reloadSummary();
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : "Could not sign out other sessions.");
    } finally {
      setRevokeBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">My account</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your profile photo, display name, password, and active sign-ins.
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader className="px-6">
              <CardTitle>Profile</CardTitle>
              <CardDescription>
                Role and office are managed by IT Personnel so access scopes stay consistent.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 px-6">
              <div className="flex flex-wrap items-center gap-4">
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={`${user.full_name} profile photo`}
                    className="size-18 shrink-0 rounded-full object-cover outline-1 -outline-offset-1 outline-black/10"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-18 shrink-0 place-items-center rounded-full bg-primary text-xl font-semibold text-primary-foreground"
                  >
                    {initials}
                  </span>
                )}

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      className="sr-only"
                      tabIndex={-1}
                      aria-hidden="true"
                      onChange={(e) => void onPickAvatar(e)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={avatarBusy}
                      onClick={() => fileRef.current?.click()}
                    >
                      {avatarBusy
                        ? "Uploading"
                        : user.avatar_url
                          ? "Change photo"
                          : "Upload photo"}
                    </Button>
                    {user.avatar_url && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="min-h-11"
                        disabled={avatarBusy}
                        onClick={() => void onRemoveAvatar()}
                      >
                        Remove photo
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">JPG or PNG, up to 2 MB.</p>
                </div>
              </div>

              {(avatarError || avatarNotice) && (
                <p
                  role={avatarError ? "alert" : "status"}
                  className={
                    "rounded-md border bg-card px-3 py-2 text-sm " +
                    (avatarError
                      ? "border-destructive/40 text-destructive"
                      : "border-approved/40 text-approved")
                  }
                >
                  {avatarError ?? avatarNotice}
                </p>
              )}

              <dl className="grid gap-4 border-t pt-5 text-sm sm:grid-cols-3">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted-foreground">Username</dt>
                  <dd className="mt-1 truncate font-mono text-sm font-medium">{user.username}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted-foreground">Role</dt>
                  <dd className="mt-1 font-medium">{ROLE_NAMES[user.role] ?? user.role}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-muted-foreground">Office</dt>
                  <dd className="mt-1 font-medium">{user.office ?? "Not assigned"}</dd>
                </div>
              </dl>

              <form onSubmit={saveProfile} className="space-y-3 border-t pt-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <label htmlFor="account-fullname" className="min-w-0 flex-1 space-y-1.5 text-sm font-medium">
                    Full name
                    <input
                      id="account-fullname"
                      className={field}
                      value={fullName}
                      maxLength={120}
                      onChange={(e) => {
                        setFullName((prev) => formatFullNameLive(e.target.value, prev));
                        setProfileDone(false);
                      }}
                      onBlur={() => setFullName((v) => formatFullName(v))}
                      required
                    />
                  </label>
                  <Button type="submit" className="min-h-11 shrink-0 px-5" disabled={profileBusy}>
                    {profileBusy ? "Saving" : "Save name"}
                  </Button>
                </div>
                {profileError && (
                  <p className="text-sm text-destructive" role="alert">
                    {profileError}
                  </p>
                )}
                {profileDone && (
                  <p className="text-sm text-approved" role="status">
                    Name updated.
                  </p>
                )}
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 px-6">
              <div>
                <CardTitle>Change password</CardTitle>
                <CardDescription>
                  At least 10 characters. Your current password is verified first.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 sm:min-h-9"
                aria-pressed={showPasswords}
                onClick={() => setShowPasswords((v) => !v)}
              >
                {showPasswords ? "Hide passwords" : "Show passwords"}
              </Button>
            </CardHeader>
            <CardContent className="px-6">
              <form onSubmit={submitPassword} className="space-y-4">
                <label className="block space-y-1.5 text-sm font-medium">
                  Current password
                  <input
                    className={field}
                    type={showPasswords ? "text" : "password"}
                    autoComplete="current-password"
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                    required
                  />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-sm font-medium">
                    New password
                    <input
                      className={field}
                      type={showPasswords ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={10}
                      value={next}
                      onChange={(e) => setNext(e.target.value)}
                      required
                    />
                  </label>
                  <label className="block space-y-1.5 text-sm font-medium">
                    Confirm new password
                    <input
                      className={field}
                      type={showPasswords ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={10}
                      value={again}
                      onChange={(e) => setAgain(e.target.value)}
                      required
                    />
                  </label>
                </div>

                {error && (
                  <p
                    className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive"
                    role="alert"
                  >
                    {error}
                  </p>
                )}
                {done && (
                  <p
                    className="rounded-md border border-approved/40 bg-card px-3 py-2 text-sm text-approved"
                    role="status"
                  >
                    Password changed.
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" className="min-h-11" disabled={pwBusy}>
                    {pwBusy ? "Saving" : "Change password"}
                  </Button>
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => go("/")}>
                    Back to dashboard
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader className="px-6">
              <CardTitle>Workspace &amp; sessions</CardTitle>
              <CardDescription>
                Sessions expire after 15 minutes of inactivity. Notification checks do not extend them.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 px-6">
              {summary.kind === "loading" && <Loading what="Loading account summary." />}
              {summary.kind === "error" && <Failed message={summary.message} onRetry={reloadSummary} />}
              {summary.kind === "ready" && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <a
                      href="#/documents?view=incoming"
                      className="block rounded-lg border px-3 py-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <p className="text-xs text-muted-foreground">Office queue</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {summary.data.pending_office}
                      </p>
                    </a>
                    <a
                      href="#/documents?view=all"
                      className="block rounded-lg border px-3 py-3 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <p className="text-xs text-muted-foreground">Registered</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {summary.data.registered_docs}
                      </p>
                    </a>
                    <div className="rounded-lg border px-3 py-3">
                      <p className="text-xs text-muted-foreground">Sessions</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {summary.data.active_sessions}
                      </p>
                    </div>
                  </div>

                  {(revokeError || revokeNotice) && (
                    <p
                      role={revokeError ? "alert" : "status"}
                      className={
                        "rounded-md border bg-card px-3 py-2 text-sm " +
                        (revokeError
                          ? "border-destructive/40 text-destructive"
                          : "border-approved/40 text-approved")
                      }
                    >
                      {revokeError ?? revokeNotice}
                    </p>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full"
                    disabled={revokeBusy}
                    onClick={() => void revokeOthers()}
                  >
                    {revokeBusy ? "Signing out others" : "Sign out other sessions"}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-6">
              <CardTitle>Recent account activity</CardTitle>
              <CardDescription>Your latest sign-ins and profile changes.</CardDescription>
            </CardHeader>
            <CardContent className="px-6">
              {summary.kind === "loading" && <Loading what="Loading activity." />}
              {summary.kind === "error" && <Failed message={summary.message} onRetry={reloadSummary} />}
              {summary.kind === "ready" && summary.data.recent_activity.length === 0 && (
                <Empty
                  title="No account activity yet."
                  next="Sign-ins, photo uploads, and password updates appear here."
                />
              )}
              {summary.kind === "ready" && summary.data.recent_activity.length > 0 && (
                <ul className="divide-y text-sm">
                  {summary.data.recent_activity.map((ev) => {
                    const label =
                      ev.action_type === "LOGIN" && ev.success === 0
                        ? "Failed sign-in attempt"
                        : (ACTIVITY_LABELS[ev.action_type] ?? ev.action_type);
                    return (
                      <li key={ev.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className={ev.success === 0 ? "font-medium text-destructive" : "font-medium"}>
                            {label}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {manilaStamp(ev.event_at_utc)}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">
                          {ev.ip ?? "local"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
