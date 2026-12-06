// Every server call the screens make, in one place. Nothing here invents data: a failed
// call returns a typed error the screen must show (§6.4, criterion 9).

import { clearResourceCache } from "@/use-resource";

export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role: string;
  office_id: number | null;
  office: string | null;
  avatar_url: string | null;
  is_active: number;
}

export interface DocumentRow {
  id: number;
  doc_code: string;
  title: string;
  priority: string;
  received_date: string;
  due_date: string | null;
  status: string;
  rollup_bucket: "pending" | "approved" | "disapproved";
  type_code: string;
  is_coa: number;
  sender: string | null;
  is_withdrawn: number;
}

export interface TrendPoint {
  month: string;
  approved: number;
  pending: number;
  disapproved: number;
}

export interface Dashboard {
  buckets: Record<"pending" | "approved" | "disapproved", number>;
  trend: TrendPoint[];
  queue: DocumentRow[];
  queueCounts?: { waiting: number; overdue: number };
}

export class ApiError extends Error {
  readonly status: number;
  readonly fields?: { path: string; message: string }[];

  constructor(status: number, message: string, fields?: { path: string; message: string }[]) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as
    | ({ error?: string; fields?: { path: string; message: string }[] } & Record<string, unknown>)
    | null;
  if (!res.ok) {
    // Idle expiry or deactivation lands here on the next request. Announce it once so the
    // shell drops to the sign-in screen instead of leaving errors on a dead page (FR-AUTH-05).
    if (res.status === 401 && url !== "/api/auth/login") {
      clearResourceCache();
      window.dispatchEvent(new Event("mafar:unauthorised"));
    }
    throw new ApiError(res.status, body?.error ?? `The server answered ${res.status}.`, body?.fields);
  }
  if (init?.method && init.method !== "GET") clearResourceCache();
  return body as T;
}

export const me = () => call<SessionUser>("/api/auth/me");

export const login = (username: string, password: string) =>
  call<{ ok: true }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });

export const logout = () => call<{ ok: true }>("/api/auth/logout", { method: "POST" });

export interface OpenOffice {
  id: number;
  name: string;
  code: string;
  level: string;
}

export const listOpenOffices = () => call<OpenOffice[]>("/api/auth/offices");

export const signup = (input: {
  username: string;
  full_name: string;
  password: string;
  office_id: number;
  role?: string;
}) =>
  call<{ ok: true; id: number; username: string; role: string }>("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const dashboard = () => call<Dashboard>("/api/dashboard");

export const listDocuments = (params: Record<string, string>) =>
  call<{ documents: DocumentRow[]; limit: number; offset: number }>(
    `/api/documents?${new URLSearchParams(params)}`,
  );
// ---- added with the rest of the screens -------------------------------------

export interface DocumentDetail {
  id: number;
  doc_code: string;
  title: string;
  description: string | null;
  classification: string;
  priority: string;
  direction: string;
  received_date: string;
  date_of_letter: string | null;
  due_date: string | null;
  status: string;
  rollup_bucket: "pending" | "approved" | "disapproved";
  type_code: string;
  type_name: string;
  is_coa: number;
  sender_office_id: number | null;
  sender_name: string | null;
  registered_by: number;
  registered_by_name: string;
  created_at_utc: string;
  is_withdrawn: number;
  withdrawn_reason: string | null;
  withdrawn_at_utc: string | null;
  recipients: {
    office_id: number;
    office: string;
    action_state: string;
    remarks: string | null;
    acted_at_utc: string | null;
    acted_by: string | null;
    assigned_to_user_id: number | null;
    assigned_name: string | null;
    assigned_role: string | null;
    can_answer: { name: string | null; role: string }[];
  }[];
  history: {
    from_status: string | null;
    to_status: string;
    acted_at_utc: string;
    actor: string;
    actor_role: string;
    from_office: string | null;
    to_office: string | null;
    remarks: string | null;
  }[];
  attachments: { stored_name: string; original_name: string; mime: string; bytes: number }[];
  tags: string[];
}

export interface ActionOption {
  action: string;
  label: string;
  to: string;
  requires: ("reason" | "recipients" | "endorse_to")[];
}

export interface Office {
  id: number;
  name: string;
  code: string;
  level: string;
  is_active?: number;
}
export interface DocType {
  id: number;
  type_code: string;
  name: string;
  prefix: string;
  is_coa: number;
  is_active: number;
  sort_order: number;
}
export interface Account {
  id: number;
  username: string;
  full_name: string;
  role: string;
  office: string | null;
  office_id: number | null;
  is_active: number;
  is_locked_until: string | null;
  failed_attempts: number;
}
export interface NotificationItem {
  id: number;
  message: string;
  type: string;
  doc_code: string | null;
  created_at_utc: string;
  read_at_utc?: string | null;
}

export const getDocument = (code: string) =>
  call<{ document: DocumentDetail }>(`/api/documents/${encodeURIComponent(code)}`);

export const documentActions = (code: string) =>
  call<{ status: string; actions: ActionOption[] }>(`/api/documents/${encodeURIComponent(code)}/actions`);

export const transition = (code: string, input: Record<string, unknown>) =>
  call<{ doc_code: string; from: string; to: string }>(
    `/api/documents/${encodeURIComponent(code)}/transition`,
    { method: "POST", body: JSON.stringify(input) },
  );

export const respondDocument = (
  code: string,
  input: { response: "acted" | "noted" | "returned"; remarks?: string },
) =>
  call<{ doc_code: string; action_state: string; status: string }>(
    `/api/documents/${encodeURIComponent(code)}/respond`,
    { method: "POST", body: JSON.stringify(input) },
  );

export const editDocument = (code: string, patch: Record<string, unknown>) =>
  call<{ doc_code: string }>(`/api/documents/${encodeURIComponent(code)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });

export const withdrawDocument = (code: string, reason: string) =>
  call<{ doc_code: string }>(`/api/documents/${encodeURIComponent(code)}/withdraw`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });

export async function registerDocument(payload: Record<string, unknown>, files: File[]): Promise<{ doc_code: string; status: string }> {
  const fd = new FormData();
  fd.set("payload", JSON.stringify(payload));
  for (const f of files) fd.append("files", f);
  const res = await fetch("/api/documents", { method: "POST", credentials: "same-origin", body: fd });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) {
      clearResourceCache();
      window.dispatchEvent(new Event("mafar:unauthorised"));
    }
    throw new ApiError(res.status, body?.error ?? "The server refused the save.", body?.fields);
  }
  clearResourceCache();
  return body as { doc_code: string; status: string };
}

export async function addAttachments(code: string, files: File[]): Promise<{ attachments: { stored_name: string }[] }> {
  const fd = new FormData();
  for (const f of files) fd.append("files", f);
  const res = await fetch(`/api/documents/${encodeURIComponent(code)}/attachments`, {
    method: "POST",
    credentials: "same-origin",
    body: fd,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) {
      clearResourceCache();
      window.dispatchEvent(new Event("mafar:unauthorised"));
    }
    throw new ApiError(res.status, body?.error ?? "Could not attach files.", body?.fields);
  }
  clearResourceCache();
  return body as { attachments: { stored_name: string }[] };
}

export const poll = () => call<{ unread: number; items: NotificationItem[] }>("/api/notifications/poll");
export const notifications = (all = false) =>
  call<{ items: NotificationItem[]; count?: number }>(`/api/notifications${all ? "?all=1" : ""}`);
export const markRead = async (id: number) => {
  const r = await call<{ marked: number }>("/api/notifications/read", { method: "POST", body: JSON.stringify({ id }) });
  window.dispatchEvent(new Event("mafar:poll"));
  return r;
};
export const markAllRead = async () => {
  const r = await call<{ marked: number }>("/api/notifications/read", { method: "POST", body: JSON.stringify({ id: "all" }) });
  window.dispatchEvent(new Event("mafar:poll"));
  return r;
};
export const runSweep = () =>
  call<{ notified: number; overdue: number; advance: number }>("/api/notifications/sweep", { method: "POST" });

export const reportsIndex = (params: Record<string, string> = {}) =>
  call<{
    available: ReportKind[];
    byType: { type_code: string; name: string; n: number }[];
    byOffice: { office: string; n: number }[];
    byMonth: { ym: string; n: number }[];
    buckets: Record<string, number>;
  }>(`/api/reports?${new URLSearchParams(params)}`);
export type ReportKind = "incoming" | "outgoing" | "coa" | "workload";
export const report = (kind: ReportKind, params: Record<string, string> = {}) =>
  call<{ kind: string; rows: Record<string, string | number | null>[] }>(
    `/api/reports/${kind}?${new URLSearchParams(params)}`,
  );

export interface Officer {
  id: number;
  full_name: string;
  office_id: number;
  role: string;
}

export const reference = () =>
  call<{
    offices: Office[];
    types: DocType[];
    officers: Officer[];
    sequences: { type_code: string; yr: number; last_number: number }[];
    statuses: { code: string; name: string; rollup_bucket: string }[];
  }>("/api/reference");

export {
  readCreatedAccounts,
  rememberCreatedAccount,
  type CreatedAccountHint,
} from "@/shared/created-accounts";

export const accounts = () => call<{ accounts: Account[] }>("/api/accounts");
export const createAccount = (input: Record<string, unknown>) =>
  call<{ id: number; username: string }>("/api/accounts", { method: "POST", body: JSON.stringify(input) });
export const setAccountActive = (id: number, active: boolean) =>
  call<{ id: number }>(`/api/accounts/${id}/active`, { method: "POST", body: JSON.stringify({ is_active: active }) });
export const updateAccount = (id: number, input: { role?: string; office_id?: number; unlock?: boolean }) =>
  call<Account>(`/api/accounts/${id}`, { method: "PATCH", body: JSON.stringify(input) });
export const changePassword = (current: string, next: string) =>
  call<{ ok: true }>("/api/account/password", { method: "POST", body: JSON.stringify({ current, next }) });
export interface AccountSummary {
  pending_office: number;
  registered_docs: number;
  active_sessions: number;
  recent_activity: {
    id: number;
    action_type: string;
    event_at_utc: string;
    ip: string | null;
    success: number;
  }[];
}

export const accountSummary = () => call<AccountSummary>("/api/account/summary");
export const updateProfile = (full_name: string) =>
  call<{ ok: true; full_name: string }>("/api/account/profile", {
    method: "PATCH",
    body: JSON.stringify({ full_name }),
  });
export async function uploadAvatar(file: File): Promise<{ ok: true; avatar_url: string }> {
  const fd = new FormData();
  fd.set("avatar", file);
  const res = await fetch("/api/account/avatar", {
    method: "POST",
    credentials: "same-origin",
    body: fd,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) {
      clearResourceCache();
      window.dispatchEvent(new Event("mafar:unauthorised"));
    }
    throw new ApiError(res.status, body?.error ?? "Could not upload profile photo.", body?.fields);
  }
  clearResourceCache();
  return body as { ok: true; avatar_url: string };
}
export const removeAvatar = () =>
  call<{ ok: true }>("/api/account/avatar", { method: "DELETE" });
export const revokeOtherSessions = () =>
  call<{ ok: true; revoked: number }>("/api/account/sessions/revoke-others", { method: "POST" });
export const createType = (input: { name: string; prefix: string; is_coa?: boolean }) =>
  call<DocType>("/api/reference/types", { method: "POST", body: JSON.stringify(input) });
export const setType = (id: number, patch: Record<string, unknown>) =>
  call<DocType>(`/api/reference/types/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
export const saveOffice = (input: { id?: number; name: string; code: string; level: string; is_active?: boolean }) =>
  call<Office>("/api/reference/offices", { method: "POST", body: JSON.stringify(input) });

export const auditLog = (params: Record<string, string> = {}) =>
  call<{ rows: Record<string, string | number | null>[] }>(`/api/audit?${new URLSearchParams(params)}`);
export const systemInfo = () =>
  call<{
    documents: number;
    audit: number;
    users: number;
    journal: string;
    integrity: string;
    disk?: { total_bytes: number; free_bytes: number; used_pct: number } | null;
    backups: { configured: boolean; dir: string | null; files: { name: string; bytes: number }[] };
    files_dir: string;
    trust_proxy: boolean;
  }>("/api/system");
export const makeSnapshot = () =>
  call<{ file: string; bytes: number; sameVolume: boolean }>("/api/system/snapshot", { method: "POST" });

export interface IntakeRequest {
  id: number;
  req_code: string;
  office_id: number;
  office_name: string;
  requester_name: string;
  requester_email: string | null;
  requester_phone: string;
  request_kind: "Supplies" | "Documentation";
  subject: string;
  details: string;
  status: "r4_review" | "forwarded_r1" | "registered" | "rejected";
  rejection_reason: string | null;
  r4_notes: string | null;
  document_id: number | null;
  doc_code: string | null;
  document_status: string | null;
  created_at_utc: string;
  forwarded_at_utc: string | null;
  rejected_at_utc: string | null;
  registered_at_utc: string | null;
}

export interface PublicTrackView {
  req_code: string;
  request_kind: "Supplies" | "Documentation";
  subject: string;
  office_name: string;
  created_at_utc: string;
  stage_index: number;
  stopped: boolean;
  public_stage: string;
  public_label: string;
  summary: string;
  reason: string | null;
  milestones: { title: string; detail: string | null; at_utc: string }[];
}

export const publicTrack = (code: string) =>
  call<{ request: PublicTrackView }>(`/api/public/track/${encodeURIComponent(code)}`);

export const listIntake = (status?: string) =>
  call<{ requests: IntakeRequest[] }>(
    status ? `/api/intake?${new URLSearchParams({ status })}` : "/api/intake",
  );

export const getIntake = (code: string) =>
  call<{ request: IntakeRequest }>(`/api/intake/${encodeURIComponent(code)}`);

export const createIntake = (input: {
  requester_name: string;
  requester_phone: string;
  requester_email?: string;
  request_kind: "Supplies" | "Documentation";
  subject: string;
  details?: string;
}) =>
  call<{ request: IntakeRequest }>("/api/intake", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const forwardIntake = (code: string, notes?: string) =>
  call<{ request: IntakeRequest }>(`/api/intake/${encodeURIComponent(code)}/forward`, {
    method: "POST",
    body: JSON.stringify({ notes: notes ?? "" }),
  });

export const rejectIntake = (code: string, reason: string) =>
  call<{ request: IntakeRequest }>(`/api/intake/${encodeURIComponent(code)}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
