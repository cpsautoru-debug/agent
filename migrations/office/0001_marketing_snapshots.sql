CREATE TABLE IF NOT EXISTS office_marketing_snapshots (source TEXT NOT NULL, month TEXT NOT NULL, observed_at TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(source,month));
