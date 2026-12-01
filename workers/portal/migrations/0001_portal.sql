-- Vendor portal tables. They live beside the existing "submissions" table in cre-submissions.
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '',
  notify TEXT NOT NULL DEFAULT 'each',
  status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, last_login_at INTEGER
);
-- One-time sign-in codes. Only a keyed hash of the code is stored.
CREATE TABLE login_challenges (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
-- Who may propose edits to which listing. Edits still need approval.
CREATE TABLE listing_access (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, slug TEXT NOT NULL, status TEXT NOT NULL,
  method TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
  decided_at INTEGER, decided_by TEXT, UNIQUE (user_id, slug)
);
-- status: draft, submitted, changes_requested, approving, approved, published, failed, rejected
CREATE TABLE change_requests (
  id TEXT PRIMARY KEY, user_id TEXT, kind TEXT NOT NULL, slug TEXT, status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1, base TEXT, data TEXT NOT NULL,
  -- Edits made while a submission is in review. Reviewers never see these until the vendor sends them.
  work TEXT, work_version INTEGER NOT NULL DEFAULT 0, vendor_note TEXT NOT NULL DEFAULT '',
  reviewer_note TEXT NOT NULL DEFAULT '', internal_note TEXT NOT NULL DEFAULT '', source_submission TEXT, review TEXT, publish_id TEXT, commit_sha TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, submitted_at INTEGER, decided_at INTEGER, decided_by TEXT
);
CREATE INDEX change_requests_user ON change_requests (user_id, updated_at);
CREATE INDEX change_requests_queue ON change_requests (status, submitted_at);
-- A person can have one open proposal per listing.
CREATE UNIQUE INDEX one_open_edit ON change_requests (user_id, slug)
  WHERE kind = 'edit' AND status IN ('draft', 'submitted', 'changes_requested');
CREATE TABLE uploads (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
  ext TEXT NOT NULL, bytes BLOB NOT NULL, caption TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
  -- staged: added after sending. removed: taken out after sending. Both wait for the next send.
  staged INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX uploads_request ON uploads (request_id);
-- Conversation between a vendor and our reviewers about one submission.
CREATE TABLE messages (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL, author TEXT NOT NULL, user_id TEXT, body TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX messages_request ON messages (request_id, at);
-- Things only we can change: guide inclusion, pros and cons, other corrections.
CREATE TABLE editorial_requests (
  id TEXT PRIMARY KEY, user_id TEXT, slug TEXT NOT NULL, topic TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  reply TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, decided_at INTEGER, decided_by TEXT
);
CREATE INDEX editorial_open ON editorial_requests (status, created_at);
CREATE TABLE invites (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, slug TEXT NOT NULL, invited_by TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (email, slug)
);
-- Daily totals per listing. No visitor is stored: stats_seen holds a daily scrambled key for two days so
-- the same person is counted once a day.
CREATE TABLE stats_daily (
  slug TEXT NOT NULL, day TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,
  badge INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, day)
);
-- Views per page. Impressions are worked out from these: a view of any page a product appears on.
CREATE TABLE stats_pages (path TEXT NOT NULL, day TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (path, day));
CREATE TABLE stats_seen (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE badge_checks (slug TEXT PRIMARY KEY, found INTEGER NOT NULL, page TEXT NOT NULL DEFAULT '', checked_at INTEGER NOT NULL);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX audit_target ON audit_log (target, at);
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL
);
-- Local development only: the worker writes here instead of sending mail, and only on localhost.
CREATE TABLE dev_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL
);
