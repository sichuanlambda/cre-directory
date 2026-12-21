-- Listing insights for vendors: people against automated visits, where people came from, where they
-- are, and what else they looked at. Only daily totals are kept. stats_trail links one visitor's pages
-- within a single day through a scrambled key that changes every day; it is deleted after two days.

-- loads: visits to the listing page that ran our script, once per person per day.
-- auto: those that looked automated (a crawler, a headless browser or a data center) and never acted
-- like a person. People are the existing views; the rest left within a few seconds.
ALTER TABLE stats_daily ADD COLUMN loads INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stats_daily ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;

-- src: 'search:Google', 'ai:ChatGPT', 'social:LinkedIn', 'own' (their site), 'site:<host>', 'direct',
-- or a directory page path such as '/categories/site-selection/'.
CREATE TABLE stats_from (slug TEXT NOT NULL, day TEXT NOT NULL, src TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, day, src));
CREATE TABLE stats_geo (slug TEXT NOT NULL, day TEXT NOT NULL, cc TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, day, cc));
-- ref: another listing's slug, or a page path (starts with '/') that people who viewed this listing
-- also viewed the same day.
CREATE TABLE stats_also (slug TEXT NOT NULL, day TEXT NOT NULL, ref TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, day, ref));
-- item: 'L<slug>' a listing load, 'V<slug>' a listing view, 'P<path>' a page view.
CREATE TABLE stats_trail (vk TEXT NOT NULL, item TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (vk, item));
CREATE INDEX stats_trail_at ON stats_trail (at);
