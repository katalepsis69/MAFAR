import { useEffect, useState } from "react";
import { markAllRead, markRead, notifications, type NotificationItem } from "@/api";
import { useResource } from "@/use-resource";
import { manilaStamp } from "@/clock";
import { go } from "@/router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Empty, Failed, Loading } from "@/components/states";

/**
 * S-13, the list behind the bell (FR-NOT-06). Opening an item marks it read, and the retention
 * rule (90 days) is server-side, so this screen never shows a stale count after a prune.
 */
export function Notifications() {
  const [showAll, setShowAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [state, load] = useResource(async () => {
    const r = await notifications(showAll);
    return "items" in r ? r.items : [];
  }, [showAll], `notifications:${showAll ? "all" : "unread"}`);

  useEffect(() => {
    const onPoll = () => load();
    window.addEventListener("mafar:poll", onPoll);
    return () => window.removeEventListener("mafar:poll", onPoll);
  }, [load]);

  async function open(n: NotificationItem) {
    try {
      await markRead(n.id);
    } catch {
      // Reading the document matters more than recording the read flag (FR-NOT-06).
    }
    if (n.doc_code) go(`/documents/${n.doc_code}`);
    else if (n.type === "intake_forwarded") go("/intake");
    else load();
  }

  const items = state.kind === "ready" ? state.data : [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-6">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <CardDescription className="mt-1">
            Routed documents, approvals and deadline alerts for you and your office.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={showAll ? "outline" : "default"}
            className="min-h-11 sm:min-h-9"
            onClick={() => setShowAll((v) => !v)}
            aria-pressed={!showAll}
          >
            {showAll ? "Showing everything" : "Unread only"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 sm:min-h-9"
            onClick={async () => {
              setActionError(null);
              try {
                await markAllRead();
                load();
              } catch (e) {
                setActionError(e instanceof Error ? e.message : "The list was not updated.");
              }
            }}
          >
            Mark all read
          </Button>
        </div>
      </CardHeader>

      <CardContent className="px-0">
        {actionError && (
          <p className="mx-6 mb-3 rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive" role="alert">
            {actionError}
          </p>
        )}
        {state.kind === "loading" && <Loading what="Loading notifications." />}
        {state.kind === "error" && <Failed message={state.message} onRetry={load} />}
        {state.kind === "ready" && items.length === 0 && (
          <Empty
            title={showAll ? "No notifications yet." : "Nothing unread."}
            next={
              showAll
                ? "Alerts appear here when a document is routed to your office or falls due."
                : "Everything addressed to you has been opened."
            }
          />
        )}
        {state.kind === "ready" && items.length > 0 && (
          <ul className="divide-y" aria-busy={state.refreshing || undefined}>
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => void open(n)}
                  className="flex w-full items-start gap-3 px-6 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <span
                    aria-hidden
                    className={
                      "mt-1.5 size-2 shrink-0 rounded-full " +
                      (n.read_at_utc ? "bg-muted-foreground/40" : "bg-primary")
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{n.message}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {manilaStamp(n.created_at_utc)}
                      {n.doc_code ? ` · ${n.doc_code}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
