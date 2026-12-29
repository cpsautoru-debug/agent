-- CONTENT_FACTORY_DB ONLY. One bounded public preview snapshot per day/source, no PII.
CREATE TABLE IF NOT EXISTS content_telegram_public_days (
 day TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('telegram_public_preview','owner_browser_public_preview')),
 observed_at TEXT NOT NULL, subscribers INTEGER CHECK(subscribers IS NULL OR subscribers BETWEEN 0 AND 1000000000),
 posts_json TEXT NOT NULL CHECK(json_valid(posts_json) AND json_array_length(posts_json) BETWEEN 1 AND 30),
 truncated INTEGER NOT NULL CHECK(truncated IN (0,1)), PRIMARY KEY(day,source)
);
CREATE INDEX IF NOT EXISTS content_telegram_public_days_recent ON content_telegram_public_days(day DESC,observed_at DESC);
CREATE TABLE IF NOT EXISTS content_telegram_public_runs (
 day TEXT PRIMARY KEY, checked_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('started','observed','preview_unavailable','storage_failed'))
);
