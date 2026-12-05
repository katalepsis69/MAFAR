import type { DocumentDetail } from "../api";
import { manilaStamp } from "../clock";
import { ROLE_NAMES } from "../nav";
import { copyStateLabel, statusLabel } from "../shared/wording";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

export type TrackingDocument = Pick<DocumentDetail,
  "status" | "is_withdrawn" | "created_at_utc" | "registered_by_name" |
  "sender_name" | "history" | "recipients" | "withdrawn_at_utc"
>;

const STAGE: Record<string, number> = {
  logged: 0, pending: 1, endorsed: 1, returned: 1, approved: 2,
  disapproved: 2, released: 3, closed: 4, archived: 4,
};

export function DocumentTracking({ doc }: { doc: TrackingDocument }) {
  const recipients = doc.recipients ?? [];
  const history = doc.history ?? [];
  const pending = recipients.filter((r) => r.action_state === "pending");
  const responded = recipients.filter((r) => ["acted", "noted", "returned"].includes(r.action_state));
  const information = recipients.filter((r) => r.action_state === "information");
  const awaiting = !doc.is_withdrawn && ["pending", "endorsed"].includes(doc.status);
  const lastUpdate = (doc.is_withdrawn ? doc.withdrawn_at_utc : null) ?? history.at(-1)?.acted_at_utc ?? doc.created_at_utc;
  const summary = nextStep(doc.status, pending.length, Boolean(doc.is_withdrawn));

  return (
    <Card className="@container min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-4 sm:px-6">
        <CardTitle><h2 className="font-semibold">Document tracking</h2></CardTitle>
        <p className="text-xs text-muted-foreground">
          Last activity <time dateTime={lastUpdate} className="ml-1 tabular-nums">{manilaStamp(lastUpdate)}</time>
        </p>
      </CardHeader>
      <CardContent className="space-y-6 px-4 sm:px-6">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{doc.is_withdrawn ? "Record withdrawn" : "Next step"}</p>
          <p className="text-lg font-semibold text-balance">{summary.title}</p>
          <p className="max-w-prose text-sm text-muted-foreground text-pretty">{summary.detail}</p>
        </div>

        <TrackingProgress doc={doc} />

        <div className="grid gap-6 border-t pt-5 @3xl:grid-cols-2">
          <section aria-label="Office responses" className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Office responses</h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {recipients.length} {recipients.length === 1 ? "office" : "offices"}
              </span>
            </div>
            {recipients.length === 0 ? (
              <p className="text-sm text-muted-foreground">No offices assigned. A Record Officer assigns recipients when routing the document.</p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground tabular-nums">
                  <span className={awaiting && pending.length > 0 ? "font-medium text-pending" : undefined}>
                    {pending.length} {awaiting ? "awaiting response" : "without a response"}
                  </span>
                  {" · "}{responded.length} responded{" · "}{information.length} for information
                </p>
                <ul className="divide-y border-y text-sm">
                  {[...pending, ...recipients.filter((r) => r.action_state !== "pending")].map((r) => (
                    <li key={r.office_id} className="space-y-2 py-3 wrap-anywhere">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className="font-medium">{r.office}</p>
                        <span className={"text-xs font-medium " + (
                          r.action_state === "pending" ? (awaiting ? "text-pending" : "text-muted-foreground") :
                          r.action_state === "returned" ? "text-destructive" :
                          r.action_state === "information" ? "text-muted-foreground" : "text-approved"
                        )}>
                          {r.action_state === "pending" && !awaiting ? "Response not recorded" : copyStateLabel(r.action_state)}
                        </span>
                      </div>
                      {awaiting && r.action_state === "pending" && (r.can_answer ?? []).length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Can respond: {(r.can_answer ?? []).map((p) => p.name
                            ? `${p.name} (${ROLE_NAMES[p.role] ?? p.role})`
                            : ROLE_NAMES[p.role] ?? p.role).join("; ")}
                        </p>
                      )}
                      {r.acted_at_utc && (
                        <p className="text-xs text-muted-foreground">
                          {r.acted_by ? `${r.acted_by} · ` : ""}
                          <time dateTime={r.acted_at_utc} className="tabular-nums">{manilaStamp(r.acted_at_utc)}</time>
                        </p>
                      )}
                      {r.remarks && <p className="whitespace-pre-wrap text-sm">{r.remarks}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section aria-label="Tracking timeline" className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Tracking timeline</h3>
              <span className="text-xs text-muted-foreground">Newest first</span>
            </div>
            <TrackingTimeline doc={doc} />
          </section>
        </div>
      </CardContent>
    </Card>
  );
}

function nextStep(status: string, pending: number, withdrawn: boolean): { title: string; detail: string } {
  if (withdrawn) return { title: "This record has been withdrawn", detail: "Its tracking history is retained. No further workflow action is available." };
  switch (status) {
    case "logged": return { title: "Ready for routing", detail: "A Record Officer must assign recipient offices before circulation begins." };
    case "pending": return pending > 0
      ? { title: "Awaiting office responses", detail: "Assigned offices can respond. The Director may also approve or disapprove the document." }
      : { title: "Awaiting endorsement or a decision", detail: "No office action is outstanding. The Provincial Head may endorse, or the Director may decide." };
    case "endorsed": return { title: "Awaiting the Director's decision", detail: pending > 0 ? "The document is endorsed. Some office responses are still outstanding." : "The document is endorsed and ready for the Director to approve or disapprove." };
    case "returned": return { title: "Revision required before re-routing", detail: "A Record Officer must address the return remarks and re-route the document." };
    case "approved": return { title: "Ready for release or archiving", detail: "A Record Officer may release this document or archive it directly." };
    case "released": return { title: "Ready to close", detail: "The document has been released. A Record Officer may mark it Closed." };
    case "closed": return { title: "Tracking complete", detail: "The document has been released and closed. Its history remains available below." };
    case "archived": return { title: "Approved and archived", detail: "The approved document is archived. A separate release is not required." };
    case "disapproved": return { title: "Document disapproved", detail: "The workflow has stopped. Review the decision and remarks in the timeline." };
    case "cancelled": return { title: "Document cancelled", detail: "The workflow has stopped. The cancellation remains in the timeline." };
    default: return { title: statusLabel(status), detail: "Recorded activity and recipient responses are shown below." };
  }
}

function TrackingProgress({ doc }: { doc: TrackingDocument }) {
  const history = doc.history ?? [];
  const cancelledFrom = history.findLast((h) => h.to_status === "cancelled")?.from_status ?? "logged";
  const step = STAGE[doc.status === "cancelled" ? cancelledFrom : doc.status] ?? 0;
  const stopped = ["disapproved", "cancelled"].includes(doc.status);
  const visited = new Set(["logged", ...history.flatMap((h) => [h.from_status, h.to_status])].map((s) => STAGE[s ?? "logged"]));
  const stages = ["Registered", doc.status === "returned" ? "Revision" : doc.status === "endorsed" ? "Endorsed" : "Office review", "Decision", "Released", doc.status === "archived" ? "Archived" : "Closed"];

  return (
    <section aria-label="Document tracking progress">
      <ol className="grid gap-2 @lg:grid-cols-5 @lg:gap-0">
        {stages.map((label, idx) => {
          const current = idx === step;
          const skipped = doc.status === "archived" && idx === 3 && !visited.has(3);
          const complete = !skipped && ((idx < step && visited.has(idx)) || (idx === 4 && step === 4));
          const state = current && stopped ? "Stopped" : skipped ? "Not required" : complete ? "Done" : current ? (doc.is_withdrawn ? "At withdrawal" : "Current stage") : stopped || doc.is_withdrawn ? "Not reached" : idx < step ? "Not recorded" : "Upcoming";
          const tone = current && stopped ? "border-destructive bg-destructive text-white" :
            current && doc.status === "returned" ? "border-pending bg-card text-pending" :
            complete ? "border-approved bg-approved text-white" :
            current ? "border-pending bg-card text-pending" : "border-border bg-card text-muted-foreground";
          return (
            <li key={idx} aria-current={current && !complete && !doc.is_withdrawn ? "step" : undefined}
              className="relative flex min-w-0 items-center gap-3 @lg:flex-col @lg:gap-2 @lg:px-1 @lg:text-center">
              {idx < stages.length - 1 && <span aria-hidden className={"absolute left-4.5 top-9 h-[calc(100%-1.75rem)] w-px @lg:left-1/2 @lg:top-4.5 @lg:h-px @lg:w-full " + (complete ? "bg-approved" : "bg-border")} />}
              <span aria-hidden className={`relative grid size-9 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold ${tone}`}>
                {idx + 1}
              </span>
              <span className="relative min-w-0 py-1">
                <span className={"block text-sm " + (current ? "font-semibold" : "font-medium")}>{current && stopped ? statusLabel(doc.status) : label}</span>
                <span className={"mt-0.5 block text-xs " + (current && stopped ? "text-destructive" : current && !complete ? "font-medium text-pending" : "text-muted-foreground")}>{state}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function describeEvent(h: TrackingDocument["history"][number]): { title: string; detail: string | null } {
  const from = h.from_status;
  const to = h.to_status;
  if (from === to) return { title: h.from_office ? `Office response (${h.from_office})` : "Office response", detail: null };
  if (from === "logged" && to === "pending") return { title: h.to_office ? `Routed to ${h.to_office}` : "Routed to assigned offices", detail: h.from_office ? `From ${h.from_office}` : null };
  if (to === "endorsed") return { title: h.to_office ? `Endorsed to ${h.to_office}` : "Endorsed", detail: h.from_office ? `From ${h.from_office}` : null };
  if (to === "returned") return { title: h.from_office ? `Returned by ${h.from_office}` : "Returned for revision", detail: null };
  if (from === "returned" && to === "pending") return { title: "Re-routed to assigned offices", detail: null };
  return { title: statusLabel(to), detail: null };
}

function TrackingTimeline({ doc }: { doc: TrackingDocument }) {
  const events = [
    ...(doc.history ?? []).toReversed().map((h) => ({ ...describeEvent(h), stamp: h.acted_at_utc, actor: h.actor, role: ROLE_NAMES[h.actor_role] ?? h.actor_role, remarks: h.remarks })),
    { title: "Registered", detail: doc.sender_name ? `From ${doc.sender_name}` : null, stamp: doc.created_at_utc, actor: doc.registered_by_name, role: "Record Officer", remarks: null },
  ];
  function eventRow(ev: typeof events[number], index: number) {
    return (
      <li key={`${ev.stamp}-${index}`} className="group relative space-y-1 pb-5 pl-6 last:pb-0 wrap-anywhere">
        <span aria-hidden className={"absolute left-0 top-1.5 size-2.5 rounded-full " + (index === 0 ? "bg-foreground" : "bg-muted-foreground")} />
        <span aria-hidden className="absolute bottom-0 left-1 top-5 w-px bg-border group-last:hidden" />
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-sm font-medium">{ev.title}</p>
          {index === 0 && <span className="text-xs font-medium text-muted-foreground">Latest</span>}
        </div>
        {ev.detail && <p className="text-xs text-muted-foreground">{ev.detail}</p>}
        <p className="text-xs text-muted-foreground"><time dateTime={ev.stamp} className="tabular-nums">{manilaStamp(ev.stamp)}</time></p>
        <p className="text-xs text-muted-foreground">{ev.actor}{ev.role ? ` (${ev.role})` : ""}</p>
        {ev.remarks && <p className="border-l-2 pl-3 text-sm whitespace-pre-wrap">{ev.remarks}</p>}
      </li>
    );
  }
  return (
    <>
      <ol>{events.slice(0, 3).map(eventRow)}</ol>
      {events.length > 3 && (
        <details className="mt-3 border-t pt-1">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Earlier activity ({events.length - 3})
          </summary>
          <ol className="pt-3">{events.slice(3).map((ev, i) => eventRow(ev, i + 3))}</ol>
        </details>
      )}
    </>
  );
}
