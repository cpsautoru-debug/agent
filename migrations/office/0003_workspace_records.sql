-- Apply only to the owner office OZON_FINANCE_DB binding.
-- Additive, preserves the existing CEH order/task/ad register.
CREATE TABLE IF NOT EXISTS ceh_workspace_records (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('employee','document')),
  rev INTEGER NOT NULL CHECK (rev >= 1),
  order_id TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ceh_workspace_records_kind_id
  ON ceh_workspace_records(kind,id);
CREATE INDEX IF NOT EXISTS ceh_workspace_records_order_id
  ON ceh_workspace_records(order_id) WHERE kind='document';
CREATE TABLE IF NOT EXISTS ceh_workspace_record_audit (
  event_id INTEGER PRIMARY KEY,
  record_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  rev INTEGER NOT NULL,
  action TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ceh_workspace_audit_record_rev
  ON ceh_workspace_record_audit(record_id,rev);
CREATE TRIGGER IF NOT EXISTS ceh_workspace_record_insert
AFTER INSERT ON ceh_workspace_records BEGIN
 INSERT INTO ceh_workspace_record_audit(record_id,kind,rev,action) VALUES(NEW.id,NEW.kind,NEW.rev,'create');
END;
CREATE TRIGGER IF NOT EXISTS ceh_workspace_record_update
AFTER UPDATE ON ceh_workspace_records BEGIN
 INSERT INTO ceh_workspace_record_audit(record_id,kind,rev,action) VALUES(NEW.id,NEW.kind,NEW.rev,'update');
END;
