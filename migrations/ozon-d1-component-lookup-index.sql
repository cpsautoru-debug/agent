-- Apply only to autosklad63-ozon-finance-sync-test after quota recovery and baseline measurement.
-- No financial row changes. Verify EXPLAIN QUERY PLAN and identical result sets before re-enabling Cron.
CREATE INDEX IF NOT EXISTS idx_ozon_components_accrual_lookup
ON ozon_api_accrual_components (accrual_id, sku, type_id, amount_kopecks);
