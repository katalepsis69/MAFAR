import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentDetails, type DetailsDocument } from "../src/components/document-details";
import { detailsFixture } from "./fixtures/details";
import { TagField } from "../src/components/tag-field";

function render(doc: DetailsDocument, activePreview: string | null = null) {
  return renderToStaticMarkup(createElement(DocumentDetails, { doc, activePreview, onPreview() {} }));
}

test("details retain absent metadata and show the full Manila registration time", () => {
  const html = render(detailsFixture("empty"));
  expect(html).toContain("Office not recorded");
  expect(html).toContain("No description recorded.");
  expect(html).toContain("Not recorded");
  expect(html).toContain("No due date");
  expect(html).toContain("2026-11-28 15:01");
  expect(html).toContain("Manila time");
  expect(html).toContain("0 files");
  expect(html).toContain("No attachments on this record.");
  expect(html).not.toContain("<iframe");
});

test("file summaries show readable types and total sizes without fetching closed previews", () => {
  const html = render(detailsFixture("multiple-files"));
  expect(html).toContain("3 files");
  expect(html).toContain("1.2 MB total");
  expect(html).toContain("PDF");
  expect(html).toContain("PNG image");
  expect(html).toContain("JPEG image");
  expect(html).toContain("800 B");
  expect(html).not.toContain("application/pdf");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("<img");
});

test("auto-preview retains the selected PDF and exposes its control relationship", () => {
  const doc = detailsFixture();
  const html = render(doc, doc.attachments[0].stored_name);
  expect(html).toContain("<iframe");
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain("aria-controls=");
  expect(html).toContain("Hide preview");
  expect(html).toContain("Close preview");
  expect(html).toContain("Preview open");
  expect(html).toContain("/api/attachments/fixture-report.pdf");
});

test("image preview switches source and stale selections do not render an empty preview", () => {
  const doc = detailsFixture("multiple-files");
  const html = render(doc, "fixture-page.png");
  expect(html).toContain("<img");
  expect(html).toContain("/api/attachments/fixture-page.png");
  expect(html).not.toContain("<iframe");
  const stale = render(doc, "removed-file.pdf");
  expect(stale).not.toContain("Preview open");
  expect(stale).not.toContain("Close preview");
});

test("tag filters and attachment paths encode values and escape user text", () => {
  const doc = detailsFixture();
  doc.tags = ["finance & travel"];
  doc.attachments[0].stored_name = "file #1.pdf";
  doc.attachments[0].original_name = "<script>file</script>.pdf";
  doc.description = "<b>description</b>";
  const html = render(doc);
  expect(html).toContain("tag=finance%20%26%20travel");
  expect(html).toContain("/api/attachments/file%20%231.pdf");
  expect(html).toContain("&lt;script&gt;file&lt;/script&gt;.pdf");
  expect(html).toContain("&lt;b&gt;description&lt;/b&gt;");
  expect(html).not.toContain("<script>");
});

test("preset controls are form-safe buttons with selected state and a labeled custom field", () => {
  const html = renderToStaticMarkup(createElement(TagField, { value: "Budget, custom", onChange() {} }));
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain('type="button"');
  expect(html).toContain('name="tags"');
  expect(html).toContain("2 of 20 tags selected");
  expect(html).toContain("Budget, custom");
  expect(html).toContain("financial report");
});

test("preset picker blocks additional suggestions at the limit and announces validation errors", () => {
  const value = Array.from({ length: 20 }, (_, i) => `custom ${i}`).join(",");
  const html = renderToStaticMarkup(createElement(TagField, { value, onChange() {}, error: "Too many tags" }));
  expect(html.match(/disabled=""/g)).toHaveLength(5);
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain('role="alert"');
  expect(html).toContain("Too many tags");
});
