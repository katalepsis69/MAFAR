/**
 * Normalize array fields on a document detail response so a stale backend process or partial
 * payload never throws a TypeError while rendering the record screen.
 */
export function recordLists<R, A, H>(doc: {
  tags?: string[] | null;
  recipients?: R[] | null;
  attachments?: A[] | null;
  history?: H[] | null;
}): { tags: string[]; recipients: R[]; attachments: A[]; history: H[] } {
  return {
    tags: Array.isArray(doc.tags) ? doc.tags : [],
    recipients: Array.isArray(doc.recipients) ? doc.recipients : [],
    attachments: Array.isArray(doc.attachments) ? doc.attachments : [],
    history: Array.isArray(doc.history) ? doc.history : [],
  };
}
