-- Physical walk-in intake queue (External visitor -> R4 Municipal Office -> R1 Record Officer)
-- linked to official MAFAR documents upon R1 registration, plus read-only public tracking.
CREATE TABLE IF NOT EXISTS external_requests (
  id INTEGER PRIMARY KEY,
  req_code TEXT NOT NULL UNIQUE,
  office_id INTEGER NOT NULL REFERENCES offices(id),
  requester_name TEXT NOT NULL,
  requester_email TEXT,
  requester_phone TEXT NOT NULL,
  request_kind TEXT NOT NULL CHECK (request_kind IN ('Supplies','Documentation')),
  subject TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'r4_review'
    CHECK (status IN ('r4_review','forwarded_r1','registered','rejected')),
  rejection_reason TEXT,
  r4_notes TEXT,
  document_id INTEGER UNIQUE REFERENCES documents(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  forwarded_by INTEGER REFERENCES users(id),
  forwarded_at_utc TEXT,
  rejected_by INTEGER REFERENCES users(id),
  rejected_at_utc TEXT,
  registered_at_utc TEXT
);

CREATE INDEX IF NOT EXISTS idx_ext_req_office_status
  ON external_requests(office_id, status, created_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_ext_req_status
  ON external_requests(status, created_at_utc DESC);
