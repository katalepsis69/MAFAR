import { useCallback, useEffect, useState } from "react";
import { ApiError, publicTrack, type PublicTrackView } from "@/api";
import { manilaStamp } from "@/clock";
import { go } from "@/router";
import { normalizeRequestCode } from "@/shared/requests";
import { field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const STAGES = [
  { label: "Received (R4)", hint: "Municipal intake" },
  { label: "Forwarded (R1)", hint: "Sent to central" },
  { label: "In Review", hint: "Central tracking" },
  { label: "Approved", hint: "Release / pickup" },
  { label: "Completed", hint: "Closed" },
];

const STAGE_BADGE_STYLE: Record<string, string> = {
  received_r4: "border-border bg-muted text-foreground",
  forwarded_r1: "border-primary/40 bg-primary/10 text-primary",
  in_review: "border-pending/40 bg-pending/10 text-pending",
  approved: "border-approved/40 bg-approved/10 text-approved",
  ready_for_release: "border-approved/40 bg-approved/10 text-approved",
  completed: "border-approved/40 bg-approved/10 text-approved",
  rejected: "border-destructive/40 bg-destructive/10 text-destructive",
  disapproved: "border-destructive/40 bg-destructive/10 text-destructive",
  cancelled: "border-destructive/40 bg-destructive/10 text-destructive",
};

/**
 * Unauthenticated read-only status tracker for physical walk-in submissions (/track).
 * Only sanitized public milestones are fetched and displayed.
 */
export function PublicTrack({
  initialCode,
  signedIn,
}: {
  initialCode?: string;
  signedIn: boolean;
}) {
  const [input, setInput] = useState(initialCode ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicTrackView | null>(null);

  const lookup = useCallback(async (raw: string) => {
    const normalized = normalizeRequestCode(raw);
    if (!normalized) {
      setResult(null);
      setError("Enter a valid tracking code (for example, REQ-2026-00001-K9X2).");
      return;
    }
    setInput(normalized);
    setBusy(true);
    setError(null);
    try {
      const res = await publicTrack(normalized);
      setResult(res.request);
    } catch (err) {
      setResult(null);
      setError(err instanceof ApiError ? err.message : "Could not check tracking status right now.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!initialCode) return;
    const normalized = normalizeRequestCode(initialCode);
    if (!normalized) return;
    let live = true;
    void publicTrack(normalized)
      .then((res) => {
        if (!live) return;
        setInput(normalized);
        setError(null);
        setResult(res.request);
      })
      .catch((err) => {
        if (!live) return;
        setResult(null);
        setError(err instanceof ApiError ? err.message : "Could not check tracking status right now.");
      });
    return () => {
      live = false;
    };
  }, [initialCode]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const normalized = normalizeRequestCode(input);
    if (!normalized) {
      setResult(null);
      setError("Enter a valid tracking code (for example, REQ-2026-00001-K9X2).");
      return;
    }
    go(`/track?code=${encodeURIComponent(normalized)}`);
    void lookup(normalized);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-4 px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <img
            src="/mafar-seal.jpg"
            alt="MAFAR seal"
            className="size-10 shrink-0 rounded-full border object-cover"
          />
          <div>
            <p className="text-xs font-medium text-muted-foreground">MAFAR Document Tracking</p>
            <h1 className="text-xl font-semibold">Track physical request</h1>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => go("/")}
        >
          {signedIn ? "Back to dashboard" : "Staff sign in"}
        </Button>
      </div>

      <Card className="print:hidden">
        <CardHeader className="px-6">
          <CardTitle className="text-base">Enter your tracking code</CardTitle>
          <CardDescription>
            Check the progress of physical papers or supply requests submitted at your MAFAR office.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6">
          <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label htmlFor="public-track-code" className="block flex-1 space-y-1.5 text-sm font-medium">
              Tracking code
              <input
                id="public-track-code"
                name="code"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="REQ-2026-00001-K9X2"
                autoComplete="off"
                className={field + " font-mono uppercase"}
                aria-invalid={Boolean(error)}
              />
            </label>
            <Button type="submit" disabled={busy} className="min-h-11 sm:w-auto">
              {busy ? "Checking" : "Track status"}
            </Button>
          </form>
          {error && (
            <p className="mt-3 rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      {result && (
        <Card className="print:border-0">
          <CardHeader className="space-y-3 border-b px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{result.req_code}</span>
                  <span className="rounded border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                    {result.request_kind}
                  </span>
                </div>
                <CardTitle className="text-lg">{result.subject}</CardTitle>
                <CardDescription>
                  Receiving office: {result.office_name} · Submitted {manilaStamp(result.created_at_utc)}
                </CardDescription>
              </div>
              <span
                className={
                  "inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold " +
                  (STAGE_BADGE_STYLE[result.public_stage] ?? "border-border bg-muted text-foreground")
                }
              >
                {result.public_label}
              </span>
            </div>

            <p className="text-sm text-foreground">{result.summary}</p>
            {result.reason && (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                Reason: {result.reason}
              </p>
            )}
          </CardHeader>

          <CardContent className="space-y-6 px-6 pt-5">
            <section aria-label="Request progress">
              <ol className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-0">
                {STAGES.map((stage, idx) => {
                  const isDone =
                    !result.stopped &&
                    (idx < result.stage_index || (idx === 4 && result.stage_index === 4));
                  const isStoppedHere = result.stopped && idx === result.stage_index;
                  const isCurrent =
                    !result.stopped && idx === result.stage_index && !(idx === 4 && result.stage_index === 4);
                  const lineDone = !result.stopped && idx < result.stage_index;

                  const badgeClass = isStoppedHere
                    ? "bg-destructive text-white"
                    : isDone
                      ? "bg-approved text-white"
                      : isCurrent
                        ? "bg-primary text-primary-foreground"
                        : "border bg-card text-muted-foreground";

                  const marker = isStoppedHere ? "✕" : isDone ? "✓" : String(idx + 1);

                  return (
                    <li
                      key={stage.label}
                      aria-current={isCurrent || isStoppedHere ? "step" : undefined}
                      className="relative flex items-center gap-3 sm:flex-col sm:items-center sm:text-center"
                    >
                      {idx > 0 && (
                        <span
                          aria-hidden
                          className={
                            "hidden h-0.5 sm:block sm:absolute sm:top-3.5 sm:right-1/2 sm:w-full " +
                            (lineDone ? "bg-approved" : "bg-border")
                          }
                        />
                      )}
                      <span
                        className={
                          "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums " +
                          badgeClass
                        }
                      >
                        {marker}
                      </span>
                      <div className="min-w-0 sm:mt-2">
                        <p className="text-xs font-semibold leading-tight">{stage.label}</p>
                        <p className="text-xs text-muted-foreground">{stage.hint}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section aria-label="Status timeline" className="space-y-3 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Status history</h2>
                <div className="flex flex-wrap gap-2 print:hidden">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-9"
                    disabled={busy}
                    onClick={() => void lookup(result.req_code)}
                  >
                    Refresh
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11 sm:min-h-9"
                    onClick={() => window.print()}
                  >
                    Print status
                  </Button>
                </div>
              </div>
              <ol className="divide-y rounded-md border">
                {result.milestones.map((m, idx) => (
                  <li key={`${m.title}-${m.at_utc}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <span className="font-medium">{m.title}</span>
                      {m.detail && (
                        <span className="text-muted-foreground"> — {m.detail}</span>
                      )}
                    </div>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {manilaStamp(m.at_utc)}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          </CardContent>
        </Card>
      )}
    </main>
  );
}
