-- ============================================================================
-- Migration 004: Least-Privilege Application Database User (stockroom_app)
-- Grants ONLY the operational privileges required by the Flask backend:
--   - SELECT, INSERT, UPDATE on operational tables (no DROP/ALTER/CREATE)
--   - SELECT only on AuditLog & DailyLowStockSnapshots (append-only via triggers/events)
--   - SELECT on reporting/shop views and EXECUTE on procedures/functions
-- Placeholder password matches .env.example; rotate via ALTER USER in production.
-- ============================================================================

CREATE USER IF NOT EXISTS '{{DB_USER}}'@'127.0.0.1' IDENTIFIED BY '{{DB_PASSWORD}}';
CREATE USER IF NOT EXISTS '{{DB_USER}}'@'localhost' IDENTIFIED BY '{{DB_PASSWORD}}';

-- Operational tables (SELECT, INSERT, UPDATE — no DROP, ALTER, or AuditLog/StockMovements DELETE)
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Categories TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Suppliers TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Warehouses TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Users TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Products TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Inventory TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Customers TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.PurchaseOrders TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.PurchaseOrderItems TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.SalesOrders TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.SalesOrderItems TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT ON stockroom_ims.StockMovements TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Alerts TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.AuditLog TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.DailyLowStockSnapshots TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';

-- Views
GRANT SELECT ON stockroom_ims.current_stock_summary TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.low_stock_items TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.stock_valuation TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.top_selling_products TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.supplier_performance TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.monthly_sales_report TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.stock_movement_history TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_staff_my_stock TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_staff_my_movements TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_product_valuation_fn TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_warehouse_product_rank TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_monthly_sales_rollup TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_product_abc_analysis TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_shop_catalog TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_customer_my_orders TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT SELECT ON stockroom_ims.v_customer_my_order_items TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';

-- Stored Procedures & Functions
GRANT EXECUTE ON PROCEDURE stockroom_ims.create_purchase_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.receive_purchase_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.create_sales_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.confirm_sales_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.cancel_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.transfer_stock TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.adjust_stock TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.generate_reorder_list TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.approve_user TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.reject_user TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.register_customer TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.place_customer_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.cancel_customer_order TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON PROCEDURE stockroom_ims.setup_first_admin TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON FUNCTION stockroom_ims.fn_stock_value TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON FUNCTION stockroom_ims.fn_current_warehouse_id TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';
GRANT EXECUTE ON FUNCTION stockroom_ims.fn_current_customer_id TO '{{DB_USER}}'@'127.0.0.1', '{{DB_USER}}'@'localhost';

FLUSH PRIVILEGES;
