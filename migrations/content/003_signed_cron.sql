CREATE TABLE IF NOT EXISTS content_cron_claim(singleton INTEGER PRIMARY KEY CHECK(singleton=1), slot INTEGER NOT NULL CHECK(slot>=0));
