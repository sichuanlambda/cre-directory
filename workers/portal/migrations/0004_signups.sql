-- Terms, marketing consent and where sign-ups come from.
-- Marketing email is only for people with marketing = 1. Agreeing to the terms never sets it.
ALTER TABLE users ADD COLUMN terms_version TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN terms_at INTEGER;
ALTER TABLE users ADD COLUMN marketing INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN marketing_at INTEGER;
-- The page or place that brought them here, such as '/products/yardi/' or 'search:Google'.
ALTER TABLE users ADD COLUMN signup_from TEXT NOT NULL DEFAULT '';
ALTER TABLE login_challenges ADD COLUMN src TEXT NOT NULL DEFAULT '';
-- Daily totals before someone has an account. step: 'visit' (opened the portal signed out) or 'code'
-- (asked for a sign-in code with an email we did not know). No visitor is stored.
CREATE TABLE portal_daily (day TEXT NOT NULL, step TEXT NOT NULL, src TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, step, src));
-- Clicks on a tool's own link from a guide, comparison or alternatives page.
CREATE TABLE stats_out (slug TEXT NOT NULL, day TEXT NOT NULL, path TEXT NOT NULL, clicks INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, day, path));
