-- Authentication bookkeeping only; no business records are modified.
CREATE TABLE IF NOT EXISTS jarvis_overview_nonces (nonce TEXT PRIMARY KEY NOT NULL, expires_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS jarvis_overview_nonces_expiry ON jarvis_overview_nonces(expires_ms);
