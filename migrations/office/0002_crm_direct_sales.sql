-- Russian local SQLite CRM only. Do not apply to any Cloudflare D1 binding for personal data.
-- Purely additive. No existing financial tables or order source mirrors are changed.
CREATE TABLE IF NOT EXISTS ceh_private_register_v2(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,payload TEXT NOT NULL,updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ceh_register_kind_id ON ceh_private_register_v2(json_extract(payload,'$.kind'),id);
CREATE TABLE IF NOT EXISTS ceh_crm_manager_access(
 email TEXT PRIMARY KEY, google_sub TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ceh_crm_order_history(
 order_id TEXT NOT NULL, revision INTEGER NOT NULL, changed_at TEXT NOT NULL,
 stage TEXT, person TEXT, unit INTEGER, paid INTEGER, note TEXT,
 PRIMARY KEY(order_id,revision)
);
CREATE TRIGGER IF NOT EXISTS ceh_crm_insert_history AFTER INSERT ON ceh_private_register_v2
WHEN json_extract(NEW.payload,'$.kind')='order'
BEGIN
 INSERT INTO ceh_crm_order_history VALUES(NEW.id,NEW.rev,NEW.updated,json_extract(NEW.payload,'$.stage'),json_extract(NEW.payload,'$.person'),json_extract(NEW.payload,'$.unit'),json_extract(NEW.payload,'$.paid'),json_extract(NEW.payload,'$.note'));
END;
CREATE TRIGGER IF NOT EXISTS ceh_crm_update_history AFTER UPDATE ON ceh_private_register_v2
WHEN json_extract(NEW.payload,'$.kind')='order'
BEGIN
 INSERT INTO ceh_crm_order_history VALUES(NEW.id,NEW.rev,NEW.updated,json_extract(NEW.payload,'$.stage'),json_extract(NEW.payload,'$.person'),json_extract(NEW.payload,'$.unit'),json_extract(NEW.payload,'$.paid'),json_extract(NEW.payload,'$.note'));
END;
