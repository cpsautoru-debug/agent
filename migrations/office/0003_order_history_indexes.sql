-- Add indexes for bounded, date-sorted read-only history. No rows are changed.
CREATE INDEX IF NOT EXISTS office_order_history_date_key ON office_order_queue(COALESCE(json_extract(items_json,'$[0].orderTransaction.createdAt'),'' ) DESC,order_key DESC);
CREATE INDEX IF NOT EXISTS office_order_history_source_date_key ON office_order_queue(source,COALESCE(json_extract(items_json,'$[0].orderTransaction.createdAt'),'' ) DESC,order_key DESC);
