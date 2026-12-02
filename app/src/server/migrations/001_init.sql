-- 001_init.sql — MAFAR Document Management System
-- Tables per SRS §7.1. Indexes per §7.1's measured-index table.
-- All timestamps are UTC text (ISO 8601).

PRAGMA foreign_keys = ON;

CREATE TABLE offices (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  level TEXT NOT NULL CHECK (level IN ('municipal','provincial','ministry')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  email TEXT,
  office_id INTEGER REFERENCES offices(id),
  role TEXT NOT NULL CHECK (role IN ('R1','R2','R3','R4','R5','R6')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  is_locked_until TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0
);

-- Session state lives in the database so a process restart (FR-OPS-04's
-- rebooted host) does not log every user out and expire lock state.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                -- opaque random token
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  last_activity_at_utc TEXT NOT NULL, -- updated only on user-initiated requests (FR-AUTH-06)
  created_ip TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE document_types (
  id INTEGER PRIMARY KEY,
  type_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL CHECK (length(prefix) BETWEEN 2 AND 4),
  is_coa INTEGER NOT NULL DEFAULT 0 CHECK (is_coa IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE document_statuses (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  rollup_bucket TEXT NOT NULL CHECK (rollup_bucket IN ('pending','approved','disapproved')),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE documents (
  id INTEGER PRIMARY KEY,
  doc_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  -- FTS denormalisation (§7.5): sender and recipient names are written into
  -- this column by the registration path so search matches them without a join.
  tags_text TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL
    CHECK (classification IN ('Public','Confidential','Restricted','For Official Use Only')),
  document_type_id INTEGER NOT NULL REFERENCES document_types(id),
  status_id INTEGER NOT NULL REFERENCES document_statuses(id),
  priority TEXT NOT NULL DEFAULT 'Usual' CHECK (priority IN ('Usual','Urgent','For Reply')),
  direction TEXT NOT NULL CHECK (direction IN ('incoming','outgoing')),
  sender_office_id INTEGER REFERENCES offices(id),
  date_of_letter TEXT,
  received_date TEXT NOT NULL,
  due_date TEXT,
  registered_by INTEGER NOT NULL REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  is_withdrawn INTEGER NOT NULL DEFAULT 0 CHECK (is_withdrawn IN (0,1)),
  withdrawn_reason TEXT,
  withdrawn_at_utc TEXT
);

-- Indexes from §7.1's measured table that apply to documents directly.
CREATE INDEX idx_doc_received ON documents(received_date);  -- MR-6 date range
CREATE INDEX idx_doc_due ON documents(due_date);            -- MR-4 bounded sweep window

CREATE TABLE document_recipients (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  office_id INTEGER NOT NULL REFERENCES offices(id),
  user_id INTEGER REFERENCES users(id),        -- the person who acted, not the addressee (§7.4)
  action_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (action_state IN ('pending','acted','returned','noted')),
  acted_at_utc TEXT,
  acted_by_user_id INTEGER REFERENCES users(id),
  remarks TEXT,
  UNIQUE (document_id, office_id)
);

CREATE INDEX idx_office_queue ON document_recipients(office_id, action_state);
-- The worklist (FR-RPT-03) filters on this index, joins documents for the
-- rollup bucket, then orders by documents.due_date using idx_doc_due. probe5's
-- measured 0.1 ms form indexed (holder_office_id, status_bucket, due_date)
-- denormalised onto one row; the normalised schema leaves a residual sort that
-- is bounded by one office's open queue, not the archive.
-- ponytail: if a worklist ever sorts globally, denormalise due_date onto
-- document_recipients rather than adding a covering index.

CREATE TABLE attachments (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  stored_name TEXT NOT NULL UNIQUE,   -- opaque name, outside web root (FR-DOC-02)
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  page_no INTEGER,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  created_at_utc TEXT NOT NULL
);

CREATE TABLE tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE document_tags (
  document_id INTEGER NOT NULL REFERENCES documents(id),
  tag_id INTEGER NOT NULL REFERENCES tags(id),
  UNIQUE (document_id, tag_id)
);
CREATE INDEX idx_tags_by_tag ON document_tags(tag_id, document_id);

CREATE TABLE document_sequences (
  type_code TEXT NOT NULL,
  yr INTEGER NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (type_code, yr)
);

CREATE TABLE routing_logs (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  from_office_id INTEGER,
  to_office_id INTEGER,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  acted_at_utc TEXT NOT NULL,
  remarks TEXT
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  document_id INTEGER REFERENCES documents(id),
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  read_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read_at_utc);

CREATE TABLE audit_trail (
  id INTEGER PRIMARY KEY,
  event_at_utc TEXT NOT NULL,
  session_id TEXT,
  user_id INTEGER REFERENCES users(id),
  role_snapshot TEXT,
  action_type TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  doc_code TEXT,
  old_json TEXT,
  new_json TEXT,
  ip TEXT,
  user_agent TEXT,
  success INTEGER NOT NULL DEFAULT 1 CHECK (success IN (0,1))
);
CREATE INDEX idx_audit_doc ON audit_trail(doc_code, event_at_utc);

-- ------------------------------------------------------------------
-- Full-text search (FR-SRCH-01): external-content FTS5 kept in sync by
-- triggers, per §7.5. Sender/recipient names live in documents.tags_text.
-- The triggers republish whatever tags_text already holds and can never
-- repair a stale value: the recomputes live in documents.ts
-- (retagDocument, retagDocumentsOfOffice), which is what an office rename
-- calls. A 'rebuild' alone would republish the stale text, not fix it:
--   INSERT INTO documents_fts(documents_fts) VALUES('rebuild');
-- ------------------------------------------------------------------
CREATE VIRTUAL TABLE documents_fts USING fts5(
  title, description, tags_text,
  content='documents',
  tokenize='unicode61'
);

CREATE TRIGGER documents_ai AFTER INSERT ON documents BEGIN
  INSERT INTO documents_fts(rowid, title, description, tags_text)
  VALUES (new.id, new.title, new.description, new.tags_text);
END;

CREATE TRIGGER documents_ad AFTER DELETE ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, title, description, tags_text)
  VALUES ('delete', old.id, old.title, old.description, old.tags_text);
END;

-- External-content FTS5 has no automatic update path: a row must be deleted
-- with the old values and reinserted with the new ones. This three-statement
-- trigger is the reason FTS is declared here rather than discovered mid-build
-- (§7.5).
CREATE TRIGGER documents_au AFTER UPDATE ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, title, description, tags_text)
  VALUES ('delete', old.id, old.title, old.description, old.tags_text);
  INSERT INTO documents_fts(rowid, title, description, tags_text)
  VALUES (new.id, new.title, new.description, new.tags_text);
END;

-- Seed: statuses with rollup buckets per 01-screen-flow.md §4.
INSERT INTO document_statuses (code, name, rollup_bucket, sort_order) VALUES
  ('logged',      'Logged',      'pending',     1),
  ('pending',     'Pending',     'pending',     2),
  ('endorsed',    'Endorsed',    'pending',     3),
  ('returned',    'Returned',    'pending',     4),
  ('approved',    'Approved',    'approved',    5),
  ('disapproved', 'Disapproved', 'disapproved', 6),
  ('released',    'Released',    'approved',    7),
  ('closed',      'Closed',      'approved',    8),
  ('cancelled',   'Cancelled',   'disapproved', 9),
  -- §4.4.1: the only archive transition is Approved → Archived and the rollup
  -- stays Approved. Seeded as Disapproved in error (01-screen-flow.md §4 fixed
  -- to match).
  ('archived',    'Archived',    'approved',   10);

-- Seed: document types from SRS §9 (Q-2 pending agency confirmation).
INSERT INTO document_types (type_code, name, prefix, is_coa, sort_order) VALUES
  ('LTR', 'Letter', 'LTR', 0, 1),
  ('MEM', 'Memorandum', 'MEM', 0, 2),
  ('ORD', 'Office Order', 'ORD', 0, 3),
  ('END', 'Endorsement', 'END', 0, 4),
  ('TRM', 'Transmittal', 'TRM', 0, 5),
  ('BUD', 'Budget Report', 'BUD', 1, 6),
  ('TRL', 'Travel Report', 'TRL', 1, 7),
  ('FIN', 'Financial Report', 'FIN', 1, 8),
  ('COS', 'Contract of Service', 'COS', 1, 9);
