import { Badge } from "@/components/ui/badge";

const LABEL: Record<string, string> = {
  logged: "Logged",
  pending: "Pending",
  endorsed: "Endorsed",
  returned: "Returned",
  approved: "Approved",
  disapproved: "Disapproved",
  released: "Released",
  closed: "Closed",
  cancelled: "Cancelled",
  archived: "Archived",
};

const CLASS: Record<string, string> = {
  logged: "text-pending",
  pending: "text-pending",
  endorsed: "text-pending",
  returned: "text-disapproved",
  approved: "text-approved",
  released: "text-approved",
  closed: "text-approved",
  archived: "text-approved",
  disapproved: "text-destructive",
  cancelled: "text-destructive",
};

/**
 * The status word is always present. Colour is decoration on top of it, never the carrier
 * (design master, status triple rule 1), because these lists get printed for the COA.
 */
export function StatusBadge({ status, bucket }: { status: string; bucket?: string }) {
  // White card surface keeps all three semantic hues at >= 4.83:1 contrast (04-design-master.md)
  // and keeps badges crisp when tables print in black on white.
  const border =
    bucket === "disapproved"
      ? "border-destructive/40"
      : bucket === "approved"
        ? "border-approved/40"
        : "border-pending/40";
  return (
    <Badge variant="outline" className={`bg-card ${border} ${CLASS[status] ?? ""}`}>
      {LABEL[status] ?? status}
    </Badge>
  );
}

/**
 * `today` is passed in rather than read here: the clock lives in src/clock.ts, and a
 * component that reads it during render is both an impure call and a per-row cost.
 */
export function isOverdue(due: string | null, bucket: string, today: string): boolean {
  return due != null && due < today && bucket === "pending";
}
