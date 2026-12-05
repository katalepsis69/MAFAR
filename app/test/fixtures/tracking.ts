import type { TrackingDocument } from "../../src/components/document-tracking";

export function trackingFixture(status = "pending"): TrackingDocument {
  const path = status === "logged" ? [] : status === "cancelled" ? ["cancelled"] :
    ["pending", ...(["approved", "released", "closed", "archived"].includes(status) ? ["approved"] : []),
      ...(["released", "closed"].includes(status) ? ["released"] : []),
      ...(["pending", "approved", "released"].includes(status) ? [] : [status])];
  return {
    status, is_withdrawn: 0, withdrawn_at_utc: null, created_at_utc: "2026-11-28T07:01:00Z",
    registered_by_name: "Rosa Dela Cruz", sender_name: "Provincial Office, Maguindanao del Norte",
    recipients: status === "logged" || status === "cancelled" ? [] : [{
      office_id: 1, office: "Ministry, Finance Division", action_state: "pending",
      remarks: null, acted_at_utc: null, acted_by: null,
      assigned_to_user_id: 3, assigned_name: "Ferdinand Lim", assigned_role: "R3",
      can_answer: [{ name: "Ferdinand Lim", role: "R3" }],
    }],
    history: path.map((to, i) => ({
      from_status: path[i - 1] ?? "logged", to_status: to,
      acted_at_utc: `2026-11-28T07:${String(i + 2).padStart(2, "0")}:00Z`,
      actor: "Rosa Dela Cruz", actor_role: "R1",
      from_office: "Provincial Office, Maguindanao del Norte",
      to_office: to === "pending" ? "Ministry, Finance Division" : null,
      remarks: ["returned", "disapproved", "cancelled"].includes(to) ? "UI fixture: review remarks retained here." : null,
    })),
  };
}
