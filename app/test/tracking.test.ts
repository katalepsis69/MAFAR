import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentTracking, type TrackingDocument } from "../src/components/document-tracking";
import { trackingFixture } from "./fixtures/tracking";

function render(doc: TrackingDocument) {
  return renderToStaticMarkup(createElement(DocumentTracking, { doc }));
}

function milestone(html: string, label: string) {
  return html.match(new RegExp(`<li[^>]*>(?:(?!<li).)*${label}(?:(?!<li).)*?<\\/li>`, "s"))?.[0];
}

test("direct archiving does not claim the document was released", () => {
  const released = milestone(render(trackingFixture("archived")), "Released");
  expect(released).toContain("Not required");
  expect(released).not.toContain(">Done<");
});

test("cancellation before routing does not imply office review or a Director decision", () => {
  const html = render(trackingFixture("cancelled"));
  expect(milestone(html, "Cancelled")).toContain("Stopped");
  expect(milestone(html, "Office review")).toContain("Not reached");
  expect(milestone(html, "Decision")).toContain("Not reached");
});

test("disapproval retains completed registration and review milestones", () => {
  const html = render(trackingFixture("disapproved"));
  expect(milestone(html, "Registered")).toContain(">Done<");
  expect(milestone(html, "Office review")).toContain(">Done<");
  expect(milestone(html, "Disapproved")).toContain("Stopped");
});

test("historical pending copies do not ask for responses after approval or withdrawal", () => {
  for (const doc of [trackingFixture("approved"), { ...trackingFixture(), is_withdrawn: 1 }]) {
    const html = render(doc);
    expect(html).toContain("Response not recorded");
    expect(html).not.toContain("owes action");
    expect(html).not.toContain("Can respond:");
  }
});

test("withdrawal stops future milestones and uses the withdrawal timestamp", () => {
  const doc = { ...trackingFixture(), is_withdrawn: 1, withdrawn_at_utc: "2026-11-28T08:00:00Z" };
  const html = render(doc);
  expect(html).toContain('dateTime="2026-11-28T08:00:00Z"');
  expect(html).not.toContain("Upcoming");
  expect(html).not.toContain('aria-current="step"');
  expect(html).toContain("At withdrawal");
});

test("response counts separate action, completed and information copies", () => {
  const doc = trackingFixture();
  doc.recipients.push(
    { ...doc.recipients[0], office_id: 2, office: "Information fixture", action_state: "information" },
    { ...doc.recipients[0], office_id: 3, office: "Response fixture", action_state: "acted" },
  );
  const html = render(doc);
  expect(html).toContain("1 awaiting response");
  expect(html).toContain("1 responded");
  expect(html).toContain("1 for information");
  expect(html).toContain("3 offices");
});

test("long history keeps the latest three entries visible and older activity recoverable", () => {
  const html = render(trackingFixture("closed"));
  expect(html).toContain("Earlier activity (2)");
  expect(html).toContain("<details");
  expect(html.indexOf(">Closed</p>")).toBeLessThan(html.indexOf(">Released</p>"));
  expect(html).toContain("2026-11-28T07:05:00Z");
});

test("empty and returned records retain clear next steps and escape remarks", () => {
  expect(render(trackingFixture("logged"))).toContain("No offices assigned.");
  const doc = trackingFixture("returned");
  doc.history[1].remarks = "<script>alert('fixture')</script>\nPlease revise.";
  const html = render(doc);
  expect(html).toContain("Revision required before re-routing");
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<script>");
});
