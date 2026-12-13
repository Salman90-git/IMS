-- ============================================================================
-- StockRoom Indexes
-- Composite and covering indexes tailored to hot query paths.
-- ============================================================================

USE stockroom_ims;

-- Products search & category filtering
CREATE INDEX idx_products_category_active ON Products (category_id, is_active, product_name);
CREATE INDEX idx_products_name ON Products (product_name);

-- Inventory lookups by warehouse
CREATE INDEX idx_inventory_wh_prod ON Inventory (warehouse_id, product_id, quantity_on_hand);

-- Orders filtering by status, warehouse, and date
CREATE INDEX idx_po_status_wh_date ON PurchaseOrders (status, warehouse_id, order_date DESC);
CREATE INDEX idx_so_status_wh_date ON SalesOrders (status, warehouse_id, order_date DESC);

-- StockMovements timeline & warehouse-scoped queries
CREATE INDEX idx_sm_created_at ON StockMovements (created_at DESC, movement_id DESC);
CREATE INDEX idx_sm_wh_created ON StockMovements (warehouse_id, created_at DESC);
CREATE INDEX idx_sm_prod_type ON StockMovements (product_id, movement_type);

-- Alerts open-status lookup
CREATE INDEX idx_alerts_status_wh ON Alerts (alert_status, warehouse_id, product_id);

-- AuditLog filtering by table, action, and timestamp
CREATE INDEX idx_audit_changed_at ON AuditLog (changed_at DESC);
CREATE INDEX idx_audit_table_action ON AuditLog (table_name, action, changed_at DESC);
