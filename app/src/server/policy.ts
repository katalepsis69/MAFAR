// The §4.4.1 transition matrix as the one policy module §7.7 requires. Rows are
// exhaustive: anything absent is refused (FR-WF-03). No route is permitted by an inline
// `if` anywhere else in the codebase.

export type Status =
  | "logged"
  | "pending"
  | "endorsed"
  | "returned"
  | "approved"
  | "disapproved"
  | "released"
  | "closed"
  | "cancelled"
  | "archived";

export type Action =
  | "route"
  | "endorse"
  | "approve"
  | "disapprove"
  | "return"
  | "resubmit"
  | "release"
  | "close"
  | "archive"
  | "cancel";

export interface Rule {
  action: Action;
  label: string;
  from: Status;
  to: Status;
  roles: string[];
  /** `reason` is mandatory copy, `recipients` means at least one holder office (FR-WF-04). */
  requires: ("reason" | "recipients" | "endorse_to")[];
}

export const MATRIX: Rule[] = [
  {
    action: "route",
    label: "Route",
    from: "logged",
    to: "pending",
    roles: ["R1"],
    requires: ["recipients"],
  },
  { action: "cancel", label: "Cancel", from: "logged", to: "cancelled", roles: ["R1"], requires: ["reason"] },
  {
    action: "endorse",
    label: "Endorse",
    from: "pending",
    to: "endorsed",
    roles: ["R5"],
    requires: ["endorse_to"],
  },
  {
    action: "endorse",
    label: "Endorse",
    from: "endorsed",
    to: "endorsed",
    roles: ["R5"],
    requires: ["endorse_to"],
  },
  { action: "approve", label: "Approve", from: "pending", to: "approved", roles: ["R6"], requires: [] },
  { action: "approve", label: "Approve", from: "endorsed", to: "approved", roles: ["R6"], requires: [] },
  {
    action: "disapprove",
    label: "Disapprove",
    from: "pending",
    to: "disapproved",
    roles: ["R6"],
    requires: ["reason"],
  },
  {
    action: "disapprove",
    label: "Disapprove",
    from: "endorsed",
    to: "disapproved",
    roles: ["R6"],
    requires: ["reason"],
  },
  { action: "return", label: "Return", from: "pending", to: "returned", roles: ["R5", "R6"], requires: ["reason"] },
  { action: "return", label: "Return", from: "endorsed", to: "returned", roles: ["R5", "R6"], requires: ["reason"] },
  { action: "resubmit", label: "Re-route", from: "returned", to: "pending", roles: ["R1"], requires: [] },
  { action: "cancel", label: "Cancel", from: "returned", to: "cancelled", roles: ["R1"], requires: ["reason"] },
  { action: "release", label: "Release", from: "approved", to: "released", roles: ["R1"], requires: [] },
  { action: "close", label: "Close", from: "released", to: "closed", roles: ["R1"], requires: [] },
  { action: "archive", label: "Archive", from: "approved", to: "archived", roles: ["R1"], requires: [] },
];

/** The single question every transition route asks (FR-WF-03). */
export function ruleFor(role: string, status: Status, action: Action): Rule | null {
  return MATRIX.find((r) => r.from === status && r.action === action && r.roles.includes(role)) ?? null;
}

/** What this user may do to a document in this status, for rendering the action buttons. */
export function allowedActions(role: string, status: Status): Rule[] {
  return MATRIX.filter((r) => r.from === status && r.roles.includes(role));
}
