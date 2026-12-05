import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MonthlyTrend } from "../src/components/charts";

test("monthly trend names current status and exposes exact values in a disclosure", () => {
  const html = renderToStaticMarkup(
    createElement(MonthlyTrend, {
      data: [
        { month: "Jan", approved: 2, pending: 3, disapproved: 1 },
        { month: "Feb", approved: 4, pending: 5, disapproved: 0 },
      ],
    }),
  );

  expect(html).toContain("Documents registered per month by current status");
  expect(html).toContain("Monthly values");
  expect(html).toContain("Monthly document counts by current status");
  expect(html).toContain(">Approved</span>");
  expect(html).toContain(">Pending</span>");
  expect(html).toContain(">Disapproved</span>");
  expect(html).toContain(">Jan</span>");
  expect(html).toContain(">Feb</span>");
  expect(html).toContain(">5</span>");
});

test("empty monthly trend retains its empty state", () => {
  const html = renderToStaticMarkup(
    createElement(MonthlyTrend, {
      data: [{ month: "Jan", approved: 0, pending: 0, disapproved: 0 }],
    }),
  );

  expect(html).toContain("Nothing to chart yet.");
});
