import { StatusBadge } from "./status";

type ReportRow = Record<string, string | number | null>;

const LABELS: Record<string, string> = {
  office: "Office", level: "Level", documents_held: "Documents held",
  still_owed: "Still owed", acted: "Acted", returned: "Returned",
};
const HIDDEN = new Set(["rollup_bucket", "type_code", "is_coa"]);

export function ReportTable({ rows, columns, refreshing, label }: {
  rows: ReportRow[];
  columns: string[];
  refreshing?: boolean;
  label: string;
}) {
  const documentLog = columns.includes("doc_code");
  const visibleColumns = columns.filter((c) => !HIDDEN.has(c));
  const text = (value: string | number | null | undefined, fallback = "Not recorded") => value == null || value === "" ? fallback : String(value);

  function documentLink(row: ReportRow) {
    return (
      <a href={`#/documents/${encodeURIComponent(String(row.doc_code))}`}
        className="block min-h-11 space-y-1 py-1 underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
        <span className="block font-mono text-xs wrap-anywhere">{String(row.doc_code)}</span>
        <span className="block text-sm font-medium wrap-anywhere">{text(row.title ?? row.subject)}</span>
      </a>
    );
  }

  function status(row: ReportRow) {
    return row.status != null ? <StatusBadge status={String(row.status)} bucket={typeof row.rollup_bucket === "string" ? row.rollup_bucket : undefined} /> : "Not recorded";
  }

  return (
    <div aria-busy={refreshing || undefined}>
      <ul className="divide-y border-t @3xl:hidden print:hidden" aria-label={label}>
        {rows.map((row, i) => (
          <li key={row.doc_code != null ? String(row.doc_code) : i} className="space-y-3 px-4 py-4">
            {documentLog ? (
              <>
                {documentLink(row)}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {status(row)}
                  <span>{text(row.type_name)}</span>
                  <span className={row.priority === "Usual" ? "text-muted-foreground" : "font-medium text-pending"}>{text(row.priority)}</span>
                </div>
                <p className="text-sm text-muted-foreground wrap-anywhere">From {text(row.sender)}</p>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  {[["Received", row.received_date], ["Due date", row.due_date], ["Date of letter", row.date_of_letter]].map(([name, value]) => (
                    <div key={String(name)} className="min-w-0">
                      <dt className="text-muted-foreground">{name}</dt>
                      <dd className="mt-1 tabular-nums wrap-anywhere">{text(value, name === "Due date" ? "No due date" : "Not recorded")}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <>
                <p className="font-medium wrap-anywhere">{text(row[visibleColumns[0]])}</p>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  {visibleColumns.slice(1).map((c) => (
                    <div key={c} className="min-w-0">
                      <dt className="text-muted-foreground">{LABELS[c] ?? c.replace(/_/g, " ")}</dt>
                      <dd className="mt-1 font-medium tabular-nums wrap-anywhere">{text(row[c])}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </li>
        ))}
      </ul>

      <div className="hidden @3xl:block print:block">
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">{label}</caption>
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr className="border-y">
              {documentLog ? (
                <>
                  <th scope="col" className="w-[34%] py-3 pl-6 pr-3 font-medium">Document</th>
                  <th scope="col" className="w-[24%] px-3 py-3 font-medium">Sender office</th>
                  <th scope="col" className="w-[15%] px-3 py-3 font-medium">Received / letter date</th>
                  <th scope="col" className="w-[13%] px-3 py-3 font-medium">Due date</th>
                  <th scope="col" className="w-[14%] py-3 pl-3 pr-6 font-medium">Status</th>
                </>
              ) : visibleColumns.map((c, i) => (
                <th key={c} scope="col" className={`px-3 py-3 font-medium first:pl-6 last:pr-6 ${i === 0 ? "w-1/3" : "text-right"}`}>{LABELS[c] ?? c.replace(/_/g, " ")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.doc_code != null ? String(row.doc_code) : i} className="border-b align-top last:border-0 hover:bg-muted/40">
                {documentLog ? (
                  <>
                    <td className="py-3 pl-6 pr-3">
                      {documentLink(row)}
                      <p className="mt-1 text-xs text-muted-foreground wrap-anywhere">{text(row.type_name)} · <span className={row.priority !== "Usual" ? "font-medium text-pending" : undefined}>{text(row.priority)}</span></p>
                    </td>
                    <td className="px-3 py-4 text-muted-foreground wrap-anywhere">{text(row.sender)}</td>
                    <td className="px-3 py-4 text-xs tabular-nums wrap-anywhere">
                      <p>{text(row.received_date)}</p>
                      <p className="mt-1 text-muted-foreground">Letter: {text(row.date_of_letter)}</p>
                    </td>
                    <td className="px-3 py-4 text-xs tabular-nums wrap-anywhere">{text(row.due_date, "No due date")}</td>
                    <td className="py-4 pl-3 pr-6">{status(row)}</td>
                  </>
                ) : visibleColumns.map((c, j) => (
                  <td key={c} className={`px-3 py-4 first:pl-6 last:pr-6 tabular-nums wrap-anywhere ${j === 0 ? "font-medium" : "text-right"} ${c === "still_owed" && Number(row[c]) > 0 ? "font-medium text-pending" : ""}`}>{text(row[c])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
