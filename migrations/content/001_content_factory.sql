-- Apply ONLY to dedicated CONTENT_FACTORY_DB, never finance D1.
CREATE TABLE IF NOT EXISTS content_posts (
 id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1,
 channel TEXT NOT NULL CHECK(channel IN ('telegram','vk')),
 category TEXT NOT NULL,title TEXT NOT NULL, text TEXT NOT NULL,
 asset_type TEXT NOT NULL CHECK(asset_type IN ('text','photo','video')),
 asset TEXT NOT NULL DEFAULT '', facts_source TEXT NOT NULL,
 scheduled_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('draft','scheduled','external_scheduled','publishing','published','review_required','cancelled')),
 approved_revision INTEGER, approved_at TEXT, claimed_at TEXT, published_at TEXT,
 external_id TEXT, external_url TEXT, delivery_evidence TEXT, last_error TEXT,
 reach INTEGER, clicks INTEGER, leads INTEGER, metrics_source TEXT, metrics_at TEXT
);
CREATE INDEX IF NOT EXISTS content_posts_due ON content_posts(state,channel,scheduled_at,id);
CREATE INDEX IF NOT EXISTS content_posts_calendar ON content_posts(scheduled_at,id);
CREATE INDEX IF NOT EXISTS content_posts_claim ON content_posts(state,claimed_at);
CREATE UNIQUE INDEX IF NOT EXISTS content_posts_receipt ON content_posts(channel,external_id) WHERE external_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS content_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, post_id TEXT NOT NULL REFERENCES content_posts(id),
 event TEXT NOT NULL, revision INTEGER NOT NULL, happened_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS content_events_post ON content_events(post_id,id DESC);
-- Triggers keep lifecycle audit atomic even when a process is interrupted.
CREATE TRIGGER IF NOT EXISTS content_posts_created AFTER INSERT ON content_posts
BEGIN INSERT INTO content_events(post_id,event,revision,happened_at) VALUES(NEW.id,'draft_created',NEW.revision,NEW.updated_at); END;
CREATE TRIGGER IF NOT EXISTS content_posts_transition AFTER UPDATE ON content_posts
WHEN OLD.state<>NEW.state OR OLD.revision<>NEW.revision OR OLD.metrics_at IS NOT NEW.metrics_at
BEGIN INSERT INTO content_events(post_id,event,revision,happened_at)
VALUES(NEW.id,CASE WHEN OLD.revision<>NEW.revision THEN 'edited' WHEN OLD.state<>NEW.state THEN NEW.state ELSE 'metrics_recorded' END,NEW.revision,NEW.updated_at); END;
CREATE TABLE IF NOT EXISTS content_runtime_status (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  checked_at TEXT NOT NULL, mode TEXT NOT NULL,
  telegram_configured INTEGER NOT NULL, telegram_enabled INTEGER NOT NULL,
  vk_configured INTEGER NOT NULL, vk_enabled INTEGER NOT NULL,
  last_result TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS content_posts_same_slot ON content_posts(channel,scheduled_at,text,asset_type,asset) WHERE state<>'cancelled';
