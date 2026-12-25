-- Only CONTENT_FACTORY_DB. Singleton daily reservation; no user content or credentials.
CREATE TABLE IF NOT EXISTS content_ai_usage (singleton INTEGER PRIMARY KEY CHECK(singleton=1),day TEXT NOT NULL,count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 10));
