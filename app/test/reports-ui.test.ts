import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportTable } from "../src/components/report-table";
import { reportFixtures } from "./fixtures/reports";

test("grouped report columns preserve log metadata and document navigation", () => {
  const rows = reportFixtures();
  const html = renderToStaticMarkup(createElement(ReportTable, { rows, columns: Object.keys(rows[0]), label: "Incoming log" }));
  for (const value of [rows[0].doc_code, rows[0].title, rows[0].sender!, "Urgent", "Letter", "2026-11-28", "2026-11-27", "2026-12-10", "For Action"]) {
    expect(html).toContain(value);
  }
  expect(html).toContain(`href="#/documents/${rows[0].doc_code}"`);
  expect(html).toContain("No due date");
  expect(html).toContain("Not recorded");
  expect(html).toContain('scope="col"');
  expect(html).not.toContain(">rollup_bucket<");
});

test("workload reports retain zero counts and all office measures", () => {
  const rows = [{ office: "Fixture office", level: "provincial", documents_held: 3, still_owed: 2, acted: 1, returned: 0 }];
  const html = renderToStaticMarkup(createElement(ReportTable, { rows, columns: Object.keys(rows[0]), label: "Per-office workload", refreshing: true }));
  expect(html).toContain("Documents held");
  expect(html).toContain("Still owed");
  expect(html).toContain("Acted");
  expect(html).toContain("Returned");
  expect(html).toContain(">0</td>");
  expect(html).toContain('aria-busy="true"');
  expect(html).not.toContain("#/documents/");
});

test("report subjects and sender names remain escaped and untruncated", () => {
  const rows = reportFixtures(true);
  rows[0].title += "<script>fixture</script>";
  const html = renderToStaticMarkup(createElement(ReportTable, { rows, columns: Object.keys(rows[0]), label: "Long content fixture" }));
  expect(html).toContain(rows[0].sender!);
  expect(html).toContain("&lt;script&gt;fixture&lt;/script&gt;");
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("truncate");
});
