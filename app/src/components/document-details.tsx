import { useId, useRef } from "react";
import type { DocumentDetail } from "../api";
import { manilaStamp } from "../clock";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

export type DetailsDocument = Pick<DocumentDetail,
  "sender_name" | "registered_by_name" | "created_at_utc" | "received_date" |
  "date_of_letter" | "due_date" | "description" | "tags" | "attachments"
>;

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentDetails({ doc, activePreview, onPreview }: {
  doc: DetailsDocument;
  activePreview: string | null;
  onPreview: (name: string) => void;
}) {
  const attachments = doc.attachments ?? [];
  const tags = doc.tags ?? [];
  const previewFile = attachments.find((a) => a.stored_name === activePreview);
  const previewId = useId();
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const totalSize = attachments.reduce((total, a) => total + a.bytes, 0);

  function closePreview() {
    onPreview("");
    previewTrigger.current?.focus();
  }

  return (
    <Card className="@container min-w-0">
      <CardHeader className="px-4 sm:px-6">
        <CardTitle><h2 className="font-semibold">Details &amp; attachments</h2></CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 px-4 sm:px-6">
        <div className="grid gap-5 @2xl:grid-cols-2 @2xl:gap-6">
          <section aria-label="Origin and registration" className="min-w-0 space-y-3">
            <h3 className="text-sm font-semibold">Origin &amp; registration</h3>
            <dl className="space-y-3 text-sm">
              <div className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">From</dt>
                <dd className="mt-1 wrap-anywhere">{doc.sender_name ?? "Office not recorded"}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">Registered by</dt>
                <dd className="mt-1 wrap-anywhere">{doc.registered_by_name}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Registered on</dt>
                <dd className="mt-1 tabular-nums">
                  <time dateTime={doc.created_at_utc}>{manilaStamp(doc.created_at_utc)}</time>
                  <span className="ml-2 text-xs text-muted-foreground">Manila time</span>
                </dd>
              </div>
            </dl>
          </section>

          <section aria-label="Document dates" className="min-w-0 space-y-3 border-t pt-4 @2xl:border-t-0 @2xl:border-l @2xl:pt-0 @2xl:pl-6">
            <h3 className="text-sm font-semibold">Dates</h3>
            <dl className="divide-y text-sm">
              {[
                ["Received", doc.received_date, "Not recorded"],
                ["Date of letter", doc.date_of_letter, "Not recorded"],
                ["Due date", doc.due_date, "No due date"],
              ].map(([label, date, fallback]) => (
                <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
                  <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                  <dd className={date ? "tabular-nums" : "text-muted-foreground"}>
                    {date ? <time dateTime={date}>{date}</time> : fallback}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <section aria-label="Document description" className="space-y-2 border-t pt-4">
          <h3 className="text-sm font-semibold">Description</h3>
          {doc.description ? (
            <p className="max-w-prose whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">{doc.description}</p>
          ) : (
            <p className="text-sm text-muted-foreground">No description recorded.</p>
          )}
          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 pt-1">
              <span className="text-xs font-medium text-muted-foreground">Tags</span>
              {tags.map((tag) => (
                <a key={tag} href={`#/documents?view=all&tag=${encodeURIComponent(tag)}`}
                  className="inline-flex min-h-11 min-w-0 max-w-full items-center text-sm underline decoration-border underline-offset-4 wrap-anywhere hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  {tag}
                </a>
              ))}
            </div>
          )}
        </section>

        <section aria-label="Document attachments" className="space-y-3 border-t pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">Attachments</h3>
            <p className="text-xs text-muted-foreground tabular-nums">
              {attachments.length} {attachments.length === 1 ? "file" : "files"}
              {attachments.length > 0 && ` · ${fileSize(totalSize)} total`}
            </p>
          </div>
          {attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attachments on this record.</p>
          ) : (
            <>
              <ul className="divide-y rounded-md border px-3 text-sm">
                {attachments.map((a) => {
                  const isOpen = previewFile?.stored_name === a.stored_name;
                  const fileType = a.mime === "application/pdf" ? "PDF" : a.mime === "image/png" ? "PNG image" : a.mime === "image/jpeg" ? "JPEG image" : a.mime;
                  return (
                    <li key={a.stored_name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="wrap-anywhere font-medium">{a.original_name}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{fileType} · <span className="tabular-nums">{fileSize(a.bytes)}</span>{isOpen && " · Preview open"}</p>
                      </div>
                      <div className="flex flex-wrap gap-2 print:hidden">
                        <Button type="button" size="sm" variant={isOpen ? "default" : "outline"} className="min-h-11"
                          aria-label={`${isOpen ? "Hide preview of" : "Preview"} ${a.original_name}`}
                          aria-expanded={isOpen} aria-controls={isOpen ? previewId : undefined}
                          onClick={(e) => {
                            previewTrigger.current = e.currentTarget;
                            onPreview(isOpen ? "" : a.stored_name);
                          }}>
                          {isOpen ? "Hide preview" : "Preview"}
                        </Button>
                        <Button asChild size="sm" variant="ghost" className="min-h-11">
                          <a href={`/api/attachments/${encodeURIComponent(a.stored_name)}`} target="_blank" rel="noreferrer"
                            aria-label={`Open ${a.original_name} in a new tab`}>Open in new tab</a>
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {previewFile && (
                <section id={previewId} aria-label={`Preview of ${previewFile.original_name}`}
                  className="rounded-md border print:hidden" onKeyDown={(e) => {
                    if (e.key === "Escape") { e.stopPropagation(); closePreview(); }
                  }}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                    <p className="min-w-0 flex-1 basis-48 wrap-anywhere text-sm font-medium">{previewFile.original_name}</p>
                    <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={closePreview}>Close preview</Button>
                  </div>
                  {previewFile.mime === "application/pdf" ? (
                    <iframe title={`Preview of ${previewFile.original_name}`}
                      src={`/api/attachments/${encodeURIComponent(previewFile.stored_name)}`} className="h-96 w-full" />
                  ) : (
                    <img src={`/api/attachments/${encodeURIComponent(previewFile.stored_name)}`}
                      alt={previewFile.original_name} className="max-h-96 w-full object-contain p-2" />
                  )}
                  <p className="border-t px-3 py-2 text-xs text-muted-foreground">If the preview does not display, use Open in new tab above.</p>
                </section>
              )}
              <p className="text-xs text-muted-foreground">File access follows this record's permissions.</p>
            </>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
