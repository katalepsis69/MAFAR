/**
 * The navigation table, in one place, filtered by role. A screen that does not exist, or
 * that this user cannot open, therefore cannot appear as a link (R-24, and FR-AUTH-03: the
 * server still rejects it, the nav only avoids offering it).
 *
 * Keep `roles` in step with the guards in src/server: accounts and maintenance are R2, the
 * audit trail is R2 and R6, registration is R1.
 */
export interface NavItem {
  href: string;
  label: string;
  roles: string[];
  hint?: string;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Dashboard", roles: ["R1", "R2", "R3", "R4", "R5", "R6"] },
  { href: "/create", label: "Create File", roles: ["R1"], hint: "Register an incoming document" },
  { href: "/intake", label: "Physical intake", roles: ["R1", "R4"], hint: "Log walk-in requests and forward to central" },
  // One entry for the whole table (docs/01 §6: the views are tabs of one screen, not
  // screens); the view tabs themselves live on S-02 in DocumentList.
  { href: "/documents?view=all", label: "Documents", roles: ["R1", "R2", "R3", "R4", "R5", "R6"] },
  { href: "/reports", label: "Reports", roles: ["R1", "R2", "R3", "R4", "R5", "R6"] },
  // Notifications are the bell's panel in the topbar (S-13: "the alert list behind the
  // bell"), and My account is the topbar identity chip (S-01: "search, bell, account"),
  // so neither takes a sidebar row.
  { href: "/users", label: "User management", roles: ["R2"] },
  { href: "/maintenance", label: "Maintenance", roles: ["R2"] },
  { href: "/audit", label: "Audit trail", roles: ["R2", "R6"] },
  { href: "/account", label: "My account", roles: ["R1", "R2", "R3", "R4", "R5", "R6"] },
];

export function navFor(role: string): NavItem[] {
  return NAV.filter((n) => n.roles.includes(role));
}

/** The list views, which are views of one table rather than four screens (FR-SRCH-03). */
export const VIEWS = ["all", "incoming", "outgoing", "released", "coa"] as const;
export type View = (typeof VIEWS)[number];

/** The wireframe quick filters (FR-SRCH-04). */
export const QUICK = ["All", "For Reply", "Urgent", "Usual"] as const;
export type Quick = (typeof QUICK)[number];

export const ROLE_NAMES: Record<string, string> = {
  R1: "Record Officer",
  R2: "IT Personnel",
  R3: "Admin-Finance Officer",
  R4: "MAFAR Municipal Officer",
  R5: "Head of Provincial Office",
  R6: "Director of MAFAR",
};
