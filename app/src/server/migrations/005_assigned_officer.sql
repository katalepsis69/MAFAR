-- 005_assigned_officer.sql: an action copy is addressed to one officer, not to a room.
--
-- The holder table already carried a user_id, and its comment in 001_init.sql is explicit that
-- it records the person who acted rather than the addressee (§7.4). Those stay separate facts:
-- this new column is who the copy is for, acted_by_user_id remains who actually clicked.
--
-- Rows written before this change get NULL, which the server reads as the older office-level
-- obligation. Refusing them outright would strand every document already in circulation with no
-- way to answer it.

ALTER TABLE document_recipients ADD COLUMN assigned_to_user_id INTEGER REFERENCES users(id);

-- One index because the response guard asks "is this copy mine" on every click, and the
-- record screen asks it for every holder row on every open.
CREATE INDEX idx_recipient_assignee ON document_recipients(assigned_to_user_id, action_state);
