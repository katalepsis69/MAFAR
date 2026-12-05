import { createRoot } from "react-dom/client";
import { useState } from "react";
import "./src/index.css";
import { DocumentTracking } from "./src/components/document-tracking";
import { fieldInline } from "./src/components/field";
import { trackingFixture } from "./test/fixtures/tracking";
import { DocumentDetails } from "./src/components/document-details";
import { detailsFixture } from "./test/fixtures/details";
import { TagField } from "./src/components/tag-field";

const details = new URLSearchParams(location.search).get("__panel") === "details";
const tagsPanel = new URLSearchParams(location.search).get("__panel") === "tags";
const states = tagsPanel ? ["empty", "selected", "limit", "error"] : details ? ["typical", "empty", "long-content", "multiple-files"] : ["pending", "logged", "endorsed", "returned", "approved", "disapproved", "cancelled", "released", "closed", "archived", "withdrawn", "long-content", "many-offices"];
const requested = new URLSearchParams(location.search).get("__state") ?? "pending";
const active = states.includes(requested) ? requested : states[0];
const requestedWidth = Number(new URLSearchParams(location.search).get("__width"));
const widths = [1280, 768, 320].includes(requestedWidth) ? [requestedWidth] : [1280, 768, 320];
const doc = trackingFixture(states.slice(0, 10).includes(active) ? active : "pending");
if (active === "withdrawn") {
  doc.is_withdrawn = 1;
  doc.withdrawn_at_utc = "2026-11-28T07:10:00Z";
}
if (!details && active === "long-content") {
  doc.recipients[0].office = "FinanceDivision".repeat(15);
  doc.recipients[0].remarks = "UI fixture: a long office remark. ".repeat(15);
}
if (active === "many-offices") {
  doc.recipients = Array.from({ length: 20 }, (_, i) => ({ ...doc.recipients[0], office_id: i + 1, office: `Office fixture ${i + 1}` }));
}

export function DetailsPreview() {
  const [preview, setPreview] = useState("");
  return <DocumentDetails doc={detailsFixture(active)} activePreview={preview} onPreview={setPreview} />;
}

export function TagsPreview() {
  const [value, setValue] = useState(active === "selected" ? "Budget, custom project" : active === "limit" ? Array.from({ length: 20 }, (_, i) => `custom ${i + 1}`).join(", ") : "");
  return <div className="rounded-lg border bg-card p-4"><TagField value={value} onChange={setValue} error={active === "error" ? "Fixture error: a tag must contain at most 60 characters." : undefined} /></div>;
}

createRoot(document.getElementById("root")!).render(
  <main className="space-y-6 p-4 sm:p-6">
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">{tagsPanel ? "Tag picker fixtures" : details ? "Document details fixtures" : "Document tracking fixtures"}</h1>
      <p className="text-sm text-muted-foreground">Development preview. All records below are fixtures. No live records are loaded or changed.</p>
      {details && <p className="text-sm text-muted-foreground">Attachment names and sizes are fixtures; file content requires an authenticated real record.</p>}
      <label className="flex flex-wrap items-center gap-3 text-sm">
        Scenario
        <select className={fieldInline} value={active} onChange={(e) => {
          const params = new URLSearchParams(location.search);
          params.set("__state", e.target.value);
          location.search = params.toString();
        }}>
          {states.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    </div>
    {widths.map((width) => (
      <section key={width} style={{ maxWidth: width }} className="space-y-3">
        <h2 className="text-sm font-medium">{width}px container, constrained to the window</h2>
        {tagsPanel ? <TagsPreview /> : details ? <DetailsPreview /> : <DocumentTracking doc={doc} />}
      </section>
    ))}
  </main>,
);
