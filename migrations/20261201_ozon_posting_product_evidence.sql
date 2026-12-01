CREATE TABLE IF NOT EXISTS ozon_api_posting_product_evidence (
 accrual_id TEXT PRIMARY KEY NOT NULL REFERENCES ozon_api_accruals(accrual_id) ON DELETE CASCADE,
 products_json TEXT NOT NULL CHECK(json_valid(products_json)),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);