import { useState } from "react";
import { changePassword, type SessionUser } from "@/api";
import { ROLE_NAMES } from "@/nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { field } from "@/components/field";
import { go } from "@/router";

/**
 * S-12 My Account (FR-AUTH-08). Your own role and office are not editable here: they are set
 * by IT Personnel on S-10, because a role a user could choose is not a control (FR-AUTH-02,
 * FR-AUTH-03).
 */
export function Account({ user }: { user: SessionUser }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next !== again) {
      setError("The two new passwords do not match.");
      return;
    }
    try {
      await changePassword(current, next);
      setDone(true);
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The password was not changed.");
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <h1 className="text-2xl font-semibold">My account</h1>
          <CardDescription className="mt-1">
            {user.full_name} · {ROLE_NAMES[user.role] ?? user.role}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Sessions end after 15 minutes without a request you made. The notification check does
          not count as activity, so leaving this tab open cannot keep a session alive.
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>At least 10 characters. The current one is verified first.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="max-w-md space-y-4">
            <label className="block space-y-1.5 text-sm">
              Current password
              <input
                className={field}
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              New password
              <input
                className={field}
                type="password"
                autoComplete="new-password"
                minLength={10}
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              Type the new password again
              <input
                className={field}
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                required
              />
            </label>
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            {done && (
              <p className="text-sm text-approved" role="status">
                Password changed.
              </p>
            )}
            <div className="flex gap-3">
              <Button type="submit" className="min-h-11">
                Change password
              </Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => go("/")}>
                Back to dashboard
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
