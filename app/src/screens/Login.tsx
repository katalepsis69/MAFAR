import { useEffect, useRef, useState } from "react";
import {
  login,
  listOpenOffices,
  signup,
  readCreatedAccounts,
  ApiError,
  type CreatedAccountHint,
  type OpenOffice,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { field } from "@/components/field";

/**
 * S-00 Login (01-screen-flow.md §6, marked "not drawn" on the sheets: drawn from A2,
 * which says username and password, because the group's RFID taps do not carry to a web
 * app). The only state this screen owns beyond the fields is the error text: every
 * failure here is a server answer, printed as it came, because the server already names
 * the cause (locked, deactivated, wrong credentials).
 */
// shortcut: hardcoded demo credentials for walkthroughs/testing; remove before production agency hand-over.
const DEMO_ACCOUNTS = [
  { username: "ro", role: "R1", label: "Record Officer" },
  { username: "it", role: "R2", label: "IT Personnel" },
  { username: "fin", role: "R3", label: "Admin-Finance" },
  { username: "mo", role: "R4", label: "Municipal Officer" },
  { username: "prov", role: "R5", label: "Provincial Head" },
  { username: "dir", role: "R6", label: "Director" },
] as const;

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdAccounts] = useState<CreatedAccountHint[]>(readCreatedAccounts);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [offices, setOffices] = useState<OpenOffice[] | null>(null);
  const [officeError, setOfficeError] = useState<string | null>(null);
  const [suName, setSuName] = useState("");
  const [suFullName, setSuFullName] = useState("");
  const [suPassword, setSuPassword] = useState("");
  const [suOffice, setSuOffice] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== "signup" || offices) return;
    let live = true;
    listOpenOffices()
      .then((rows) => live && setOffices(rows))
      .catch((err) => live && setOfficeError(err instanceof ApiError ? err.message : "The office list could not be loaded."));
    return () => {
      live = false;
    };
  }, [mode, offices]);

  async function createAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await signup({
        username: suName,
        full_name: suFullName,
        password: suPassword,
        office_id: Number(suOffice),
      });
      setUsername(r.username);
      setPassword("");
      setSuPassword("");
      setMode("signin");
      setNotice(`Account "${r.username}" is ready. Sign in with the password you just chose.`);
      passwordRef.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The server could not be reached. Tell IT.");
    } finally {
      setBusy(false);
    }
  }

  async function signIn(user: string, pass: string) {
    setBusy(true);
    setError(null);
    try {
      await login(user, pass);
      onSignedIn();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "The server could not be reached. Tell IT.",
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void signIn(username, password);
  }

  function quickLogin(user: string) {
    setUsername(user);
    setPassword("panel2026");
    void signIn(user, "panel2026");
  }

  function fillCreated(user: string) {
    setUsername(user);
    setPassword("");
    setError(null);
    passwordRef.current?.focus();
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-4 px-4 pt-10 pb-8 md:px-6 md:pt-16">
      <Card className="grid gap-0 overflow-hidden py-0 md:grid-cols-[0.95fr_1.25fr]">
        <div className="flex flex-col justify-between gap-6 border-b bg-muted/40 p-6 md:border-b-0 md:border-r md:p-8">
          <div className="space-y-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/mafar-seal.jpg"
                alt="Ministry of Agriculture, Fisheries and Agrarian Reform seal"
                width={64}
                height={64}
                className="size-16 shrink-0 rounded-full border border-border bg-card object-cover"
              />
              <div>
                <h1 className="text-xl font-semibold leading-snug md:text-2xl">
                  MAFAR Document Management
                </h1>
                <p className="mt-1 text-xs text-muted-foreground md:text-sm">
                  Ministry of Agriculture, Fisheries and Agrarian Reform
                </p>
              </div>
            </div>

            <ul className="space-y-2.5 border-t pt-4 text-sm">
              <li>
                <span className="font-medium">QR code lookup</span>
                <span className="block text-xs text-muted-foreground">
                  Scan a printed label or enter a document code to open the record directly.
                </span>
              </li>
              <li>
                <span className="font-medium">Office-scoped routing</span>
                <span className="block text-xs text-muted-foreground">
                  Track endorsements, approvals, and overdue deadlines by office.
                </span>
              </li>
              <li>
                <span className="font-medium">Append-only audit trail</span>
                <span className="block text-xs text-muted-foreground">
                  Sign-ins, edits, and status changes are recorded with Manila timestamps.
                </span>
              </li>
            </ul>
          </div>

          <p className="text-xs text-muted-foreground">
            New here? Create an account from the sign-in card. IT Personnel can change your
            role and office afterwards.
          </p>
        </div>

        <div className="p-6 md:p-8">
          <h2 className="text-lg font-semibold">{mode === "signin" ? "Sign in" : "Create an account"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {mode === "signin"
              ? "Enter your assigned username and password. Five failed tries lock the account for 15 minutes."
              : "New accounts start with the office-scoped Municipal Officer access. IT Personnel can widen it later."}
          </p>

          {notice && mode === "signin" && (
            <p role="status" className="mt-4 rounded-md border bg-muted/40 px-3 py-2 text-sm">
              {notice}
            </p>
          )}

          {mode === "signin" ? (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="username" className="text-sm font-medium">
                  Username
                </label>
                <input
                  id="username"
                  name="username"
                  autoComplete="username"
                  autoFocus
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={field}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="password" className="text-sm font-medium">
                  Password
                </label>
                <div className="flex gap-2">
                  <input
                    ref={passwordRef}
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={field}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-16 shrink-0"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </Button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
              )}

              <Button type="submit" disabled={busy} className="min-h-11 w-full">
                {busy ? "Signing in" : "Sign in"}
              </Button>
            </form>
          ) : (
            <form onSubmit={createAccount} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="su-username" className="text-sm font-medium">
                  Username
                </label>
                <input
                  id="su-username"
                  name="username"
                  autoComplete="username"
                  autoFocus
                  required
                  value={suName}
                  onChange={(e) => setSuName(e.target.value)}
                  className={field}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="su-fullname" className="text-sm font-medium">
                  Full name
                </label>
                <input
                  id="su-fullname"
                  name="full_name"
                  autoComplete="name"
                  required
                  value={suFullName}
                  onChange={(e) => setSuFullName(e.target.value)}
                  className={field}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="su-office" className="text-sm font-medium">
                  Office
                </label>
                <select
                  id="su-office"
                  name="office_id"
                  required
                  value={suOffice}
                  onChange={(e) => setSuOffice(e.target.value)}
                  className={field}
                >
                  <option value="">{offices ? "Choose your office" : "Loading offices…"}</option>
                  {(offices ?? []).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                {officeError && (
                  <p role="alert" className="text-xs text-destructive">
                    {officeError}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="su-password" className="text-sm font-medium">
                  Password
                </label>
                <input
                  id="su-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  value={suPassword}
                  onChange={(e) => setSuPassword(e.target.value)}
                  className={field}
                />
                <p className="text-xs text-muted-foreground">At least 10 characters.</p>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
              )}

              <Button type="submit" disabled={busy || !offices} className="min-h-11 w-full">
                {busy ? "Creating account" : "Create account"}
              </Button>

              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                }}
              >
                Back to sign in
              </Button>
            </form>
          )}

          {mode === "signin" && (
            <Button
              type="button"
              variant="outline"
              className="mt-3 min-h-11 w-full"
              onClick={() => {
                setMode("signup");
                setError(null);
                setNotice(null);
              }}
            >
              Create an account
            </Button>
          )}
        </div>
      </Card>

      <Card className="py-0">
        <details className="px-6 py-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-md text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <span>Quick sign-in (demo &amp; created accounts)</span>
            <span aria-hidden className="text-[11px]">Show / hide</span>
          </summary>

          <div className="grid gap-6 border-t pt-4 pb-5 md:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Seeded demo accounts</p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <Button
                    key={acc.username}
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => quickLogin(acc.username)}
                    className="h-auto min-h-11 w-full flex-col items-start gap-0.5 px-3 py-2 text-left font-normal whitespace-normal"
                  >
                    <span className="font-medium leading-tight">{acc.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {acc.role} · {acc.username}
                    </span>
                  </Button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Created in this browser session
              </p>
              {createdAccounts.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  None yet. Accounts added under User management appear here to pre-fill username.
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {createdAccounts.map((acc) => (
                    <Button
                      key={acc.username}
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => fillCreated(acc.username)}
                      className="h-auto min-h-11 w-full flex-col items-start gap-0.5 px-3 py-2 text-left font-normal whitespace-normal"
                    >
                      <span className="w-full truncate font-medium leading-tight">{acc.full_name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {acc.role} · {acc.username}
                      </span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </details>
      </Card>
    </main>
  );
}