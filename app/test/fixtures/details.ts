import type { DetailsDocument } from "../../src/components/document-details";

export function detailsFixture(scenario = "typical"): DetailsDocument {
  const doc: DetailsDocument = {
    sender_name: "Provincial Office, Maguindanao del Norte",
    registered_by_name: "Rosa Dela Cruz", created_at_utc: "2026-11-28T07:01:00Z",
    received_date: "2026-11-28", date_of_letter: null, due_date: null,
    description: "UI fixture: received report for office review.", tags: ["office report"],
    attachments: [{ stored_name: "fixture-report.pdf", original_name: "Report fixture.pdf", mime: "application/pdf", bytes: 1232896 }],
  };
  if (scenario === "empty") {
    doc.sender_name = null;
    doc.description = null;
    doc.tags = [];
    doc.attachments = [];
  }
  if (scenario === "long-content") {
    doc.sender_name = "ProvincialOffice".repeat(15);
    doc.description = "UI fixture: a long description with preserved line breaks.\n".repeat(8);
    doc.tags = ["TagWithoutSpaces".repeat(15), "office review"];
    doc.attachments[0].original_name = "LongFilenameWithoutSpaces".repeat(12) + ".pdf";
  }
  if (scenario === "multiple-files") {
    doc.date_of_letter = "2026-11-27";
    doc.due_date = "2026-12-10";
    doc.attachments.push(
      { stored_name: "fixture-page.png", original_name: "Scanned page fixture.png", mime: "image/png", bytes: 2048 },
      { stored_name: "fixture-photo.jpg", original_name: "Photo fixture.jpg", mime: "image/jpeg", bytes: 800 },
    );
  }
  return doc;
}
