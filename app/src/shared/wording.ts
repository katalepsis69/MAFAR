/**
 * The words a records office uses, kept out of the component files so the record screen, the
 * badge and the printable slip all read from one list. A status that says "Pending" on screen
 * and "Pending" in an export is one answer; two spellings for the same row is the kind of
 * disagreement a reviewer finds.
 */

// `pending` and `endorsed` name what happens next rather than the row's flag, because a status
// column that says only "Pending" leaves the reader guessing whose desk the paper is on. The
// codes stay as they are, and document_statuses.name carries the same words for the export.
const STATUS_LABEL: Record<string, string> = {
  logged: "Logged",
  pending: "For Action",
  endorsed: "For Approval",
  returned: "Returned",
  approved: "Approved",
  disapproved: "Disapproved",
  released: "Released",
  closed: "Closed",
  cancelled: "Cancelled",
  archived: "Archived",
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

/** What one holder office's row means, in the same voice as the status badge. */
export function copyStateLabel(actionState: string): string {
  switch (actionState) {
    case "pending":
      return "owes action";
    case "information":
      return "for information";
    case "acted":
      return "acted";
    case "noted":
      return "noted";
    case "returned":
      return "returned";
    default:
      return actionState;
  }
}
