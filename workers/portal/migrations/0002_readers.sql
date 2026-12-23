-- Reader (software buyer) accounts. One person is one row in users, as a vendor, a reader or both.
-- A row in reader_prefs means this person has a reader account.
CREATE TABLE reader_prefs (
  user_id TEXT PRIMARY KEY, reminders INTEGER NOT NULL DEFAULT 1, alerts INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL,
  -- The last day each kind of email went out, and the last listing change they were told about.
  reminded_on TEXT NOT NULL DEFAULT '', alerted_on TEXT NOT NULL DEFAULT '', last_event INTEGER NOT NULL DEFAULT 0
);
-- Separate from vendor sessions on purpose: a token from one table never opens the other side.
CREATE TABLE reader_sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX reader_sessions_user ON reader_sessions (user_id);
CREATE TABLE reader_workspaces (
  user_id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL
);
-- The part of a workspace that emails and the vendors' saves count need. Rebuilt on every save.
-- added: first saved. updated: the status, renewal date or notice days last changed.
CREATE TABLE reader_tools (
  user_id TEXT NOT NULL, slug TEXT NOT NULL, status TEXT NOT NULL, renewal TEXT NOT NULL DEFAULT '', notice_days INTEGER,
  added INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, slug)
);
CREATE INDEX reader_tools_slug ON reader_tools (slug);
CREATE INDEX reader_tools_renewal ON reader_tools (renewal) WHERE status = 'using' AND renewal != '';
-- Reminders already sent. A new renewal date or notice period is a new key, so the schedule starts again.
CREATE TABLE reader_sent (
  user_id TEXT NOT NULL, slug TEXT NOT NULL, renewal TEXT NOT NULL, notice_days INTEGER NOT NULL, step INTEGER NOT NULL,
  at INTEGER NOT NULL, PRIMARY KEY (user_id, slug, renewal, notice_days, step)
);
-- Listing changes found by the daily comparison, waiting to be told to the people who saved the tool.
CREATE TABLE reader_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL,
  was TEXT NOT NULL DEFAULT '', now TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, UNIQUE (day, slug, kind)
);
CREATE INDEX reader_events_slug ON reader_events (slug, id);
-- 'index': the last tool index compared. 'origin': this worker's own address, for links in scheduled email.
CREATE TABLE reader_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, day TEXT NOT NULL DEFAULT '');
-- What a reader says they pay. Only ever shown as grouped figures.
CREATE TABLE price_reports (
  user_id TEXT NOT NULL, slug TEXT NOT NULL, year INTEGER NOT NULL, monthly_usd REAL NOT NULL, basis TEXT NOT NULL,
  quantity INTEGER, term_months INTEGER, at INTEGER NOT NULL, PRIMARY KEY (user_id, slug, year)
);
CREATE INDEX price_reports_slug ON price_reports (slug);
