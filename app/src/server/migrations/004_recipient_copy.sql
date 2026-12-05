-- 004_recipient_copy.sql: a routed office either owes an answer or is only being told.
--
-- The new state is added to `action_state` rather than into a side column because every
-- query that asks "who still owes this" already tests `action_state = 'pending'`: the office
-- queue, the dashboard counts, the workload report's still-owed column, the overdue sweep and
-- the response guard. An information copy inherits all five exclusions for free, so there is
-- no second flag for a future query to forget.
--
-- SQLite cannot widen a CHECK in place, so the table is rebuilt. Nothing references
-- document_recipients as a parent, so the drop does not orphan any foreign key, and the
-- UNIQUE (document_id, office_id) is kept because the route and endorse writes upsert on it.

CREATE TABLE document_recipients_new (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id),
  office_id INTEGER NOT NULL REFERENCES offices(id),
  user_id INTEGER REFERENCES users(id),        -- the person who acted, not the addressee (§7.4)
  action_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (action_state IN ('pending','acted','returned','noted','information')),
  acted_at_utc TEXT,
  acted_by_user_id INTEGER REFERENCES users(id),
  remarks TEXT,
  UNIQUE (document_id, office_id)
);

INSERT INTO document_recipients_new
  (id, document_id, office_id, user_id, action_state, acted_at_utc, acted_by_user_id, remarks)
SELECT id, document_id, office_id, user_id, action_state, acted_at_utc, acted_by_user_id, remarks
  FROM document_recipients;

DROP TABLE document_recipients;
ALTER TABLE document_recipients_new RENAME TO document_recipients;

CREATE INDEX idx_office_queue ON document_recipients(office_id, action_state);

-- The status word a record wears on screen is this column, and it is also the word the
-- register export writes, so both have to change together or one page answers with two names.
-- "For Action" and "For Approval" are what an office writes on a routing slip: the first says
-- a desk owes a response, the second says the paper has reached the person who signs it.
UPDATE document_statuses SET name = 'For Action'  WHERE code = 'pending';
UPDATE document_statuses SET name = 'For Approval' WHERE code = 'endorsed';
