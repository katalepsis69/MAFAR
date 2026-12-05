import type { DocumentRow } from "../../src/api";

export function reportFixtures(long = false) {
  return [
    {
      id: 1, doc_code: "MAFAR-LTR-2026-00001", title: long ? "UnbrokenSubject".repeat(20) : "UI fixture: incoming office report",
      priority: "Urgent", received_date: "2026-11-28", due_date: "2026-12-10", date_of_letter: "2026-11-27",
      status: "pending", rollup_bucket: "pending", type_code: "LTR", type_name: "Letter", is_coa: 0,
      sender: long ? "OfficeWithoutSpaces".repeat(15) : "Provincial Office, Maguindanao del Norte", is_withdrawn: 0,
    },
    {
      id: 2, doc_code: "MAFAR-LTR-2026-00002", title: "UI fixture: approved letter",
      priority: "Usual", received_date: "2026-11-20", due_date: null, date_of_letter: null,
      status: "approved", rollup_bucket: "approved", type_code: "LTR", type_name: "Letter", is_coa: 0,
      sender: "Ministry, Finance Division", is_withdrawn: 0,
    },
    {
      id: 3, doc_code: "MAFAR-LTR-2026-00003", title: "UI fixture: disapproved request",
      priority: "For Reply", received_date: "2026-10-12", due_date: null, date_of_letter: "2026-10-10",
      status: "disapproved", rollup_bucket: "disapproved", type_code: "LTR", type_name: "Letter", is_coa: 0,
      sender: "MAFAR Shariff Sayk", is_withdrawn: 0,
    },
  ] satisfies (DocumentRow & { type_name: string; date_of_letter: string | null })[];
}
