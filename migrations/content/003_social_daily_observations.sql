-- Dedicated CONTENT_FACTORY_DB only; no finance/order/token data.
-- Index receipt dates instead of scanning content_posts for each dashboard visit.
CREATE INDEX IF NOT EXISTS content_posts_social_published ON content_posts(state,published_at,id);
CREATE INDEX IF NOT EXISTS content_posts_social_metrics ON content_posts(metrics_at,id) WHERE metrics_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS content_social_daily_observations (
  post_id TEXT NOT NULL REFERENCES content_posts(id),
  observation_day TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('telegram','vk')),
  external_url TEXT,
  observed_at TEXT NOT NULL,
  reach INTEGER, clicks INTEGER, leads INTEGER, metrics_source TEXT NOT NULL,
  PRIMARY KEY(observation_day,post_id)
);
CREATE INDEX IF NOT EXISTS content_social_daily_by_day ON content_social_daily_observations(observation_day DESC,observed_at DESC,post_id);
-- Keep only evidence actually entered by Content Factory. Never duplicate yesterday's
-- counters as today's; newest confirmed observation wins for the same post/day.
CREATE TRIGGER IF NOT EXISTS content_social_record_observation AFTER UPDATE OF metrics_at ON content_posts
WHEN NEW.state='published' AND NEW.metrics_at IS NOT NULL
 AND NEW.metrics_at IS NOT OLD.metrics_at AND NEW.metrics_source IS NOT NULL
 AND (NEW.reach IS NOT NULL OR NEW.clicks IS NOT NULL OR NEW.leads IS NOT NULL)
BEGIN
 INSERT INTO content_social_daily_observations(post_id,observation_day,channel,external_url,observed_at,reach,clicks,leads,metrics_source)
 VALUES(NEW.id,date(NEW.metrics_at,'+4 hours'),NEW.channel,NEW.external_url,NEW.metrics_at,NEW.reach,NEW.clicks,NEW.leads,NEW.metrics_source)
 ON CONFLICT(observation_day,post_id) DO UPDATE SET
 external_url=excluded.external_url,observed_at=excluded.observed_at,reach=excluded.reach,clicks=excluded.clicks,leads=excluded.leads,metrics_source=excluded.metrics_source
 WHERE excluded.observed_at>content_social_daily_observations.observed_at;
END;
-- Seed only the most recent 200 existing confirmed records; no unbounded backfill.
INSERT OR IGNORE INTO content_social_daily_observations(post_id,observation_day,channel,external_url,observed_at,reach,clicks,leads,metrics_source)
SELECT id,date(metrics_at,'+4 hours'),channel,external_url,metrics_at,reach,clicks,leads,metrics_source
FROM content_posts
WHERE metrics_at IS NOT NULL AND state='published' AND metrics_source IS NOT NULL AND date(metrics_at,'+4 hours') IS NOT NULL
AND (reach IS NOT NULL OR clicks IS NOT NULL OR leads IS NOT NULL)
ORDER BY metrics_at DESC,id DESC LIMIT 200;
