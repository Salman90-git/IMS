-- ============================================================================
-- StockRoom MySQL RBAC Roles & Least-Privilege Grants
-- Creates 4 MySQL 8.x database roles matching application roles.
-- ============================================================================

USE stockroom_ims;

CREATE ROLE IF NOT EXISTS 'role_admin', 'role_manager', 'role_warehouse_staff', 'role_viewer';

-- Admin: full control over stockroom_ims
GRANT ALL PRIVILEGES ON stockroom_ims.* TO 'role_admin';

-- Manager: read/write operational tables, execute all stock/order procedures, read views
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Categories TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Suppliers TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Customers TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Products TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.Inventory TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.PurchaseOrders TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.PurchaseOrderItems TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.SalesOrders TO 'role_manager';
GRANT SELECT, INSERT, UPDATE ON stockroom_ims.SalesOrderItems TO 'role_manager';
GRANT SELECT, INSERT ON stockroom_ims.StockMovements TO 'role_manager';
GRANT SELECT, UPDATE ON stockroom_ims.Alerts TO 'role_manager';
GRANT SELECT ON stockroom_ims.Warehouses TO 'role_manager';
GRANT SELECT ON stockroom_ims.current_stock_summary TO 'role_manager';
GRANT SELECT ON stockroom_ims.low_stock_items TO 'role_manager';
GRANT SELECT ON stockroom_ims.stock_valuation TO 'role_manager';
GRANT SELECT ON stockroom_ims.top_selling_products TO 'role_manager';
GRANT SELECT ON stockroom_ims.supplier_performance TO 'role_manager';
GRANT SELECT ON stockroom_ims.monthly_sales_report TO 'role_manager';
GRANT SELECT ON stockroom_ims.stock_movement_history TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.create_purchase_order TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.receive_purchase_order TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.create_sales_order TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.confirm_sales_order TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.cancel_order TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.transfer_stock TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.adjust_stock TO 'role_manager';
GRANT EXECUTE ON PROCEDURE stockroom_ims.generate_reorder_list TO 'role_manager';

-- Warehouse staff: scoped views + sales orders, transfers, adjustments, alerts
GRANT SELECT ON stockroom_ims.v_staff_my_stock TO 'role_warehouse_staff';
GRANT SELECT ON stockroom_ims.v_staff_my_movements TO 'role_warehouse_staff';
GRANT SELECT ON stockroom_ims.Products TO 'role_warehouse_staff';
GRANT SELECT ON stockroom_ims.Warehouses TO 'role_warehouse_staff';
GRANT SELECT ON stockroom_ims.Customers TO 'role_warehouse_staff';
GRANT SELECT, UPDATE ON stockroom_ims.Alerts TO 'role_warehouse_staff';
GRANT EXECUTE ON PROCEDURE stockroom_ims.create_sales_order TO 'role_warehouse_staff';
GRANT EXECUTE ON PROCEDURE stockroom_ims.confirm_sales_order TO 'role_warehouse_staff';
GRANT EXECUTE ON PROCEDURE stockroom_ims.cancel_order TO 'role_warehouse_staff';
GRANT EXECUTE ON PROCEDURE stockroom_ims.transfer_stock TO 'role_warehouse_staff';
GRANT EXECUTE ON PROCEDURE stockroom_ims.adjust_stock TO 'role_warehouse_staff';

-- Viewer: strictly read-only on reporting views and catalog
GRANT SELECT ON stockroom_ims.current_stock_summary TO 'role_viewer';
GRANT SELECT ON stockroom_ims.low_stock_items TO 'role_viewer';
GRANT SELECT ON stockroom_ims.stock_valuation TO 'role_viewer';
GRANT SELECT ON stockroom_ims.top_selling_products TO 'role_viewer';
GRANT SELECT ON stockroom_ims.supplier_performance TO 'role_viewer';
GRANT SELECT ON stockroom_ims.monthly_sales_report TO 'role_viewer';
GRANT SELECT ON stockroom_ims.stock_movement_history TO 'role_viewer';
GRANT SELECT ON stockroom_ims.PurchaseOrders TO 'role_viewer';
GRANT SELECT ON stockroom_ims.PurchaseOrderItems TO 'role_viewer';
GRANT SELECT ON stockroom_ims.SalesOrders TO 'role_viewer';
GRANT SELECT ON stockroom_ims.SalesOrderItems TO 'role_viewer';

-- Note: 'role_customer' (5th database role for the Customer Lite portal) is
-- created in database/migrations/003_customer_portal.sql with minimal grants:
--   SELECT on v_shop_catalog, v_customer_my_orders, v_customer_my_order_items
--   EXECUTE on register_customer, place_customer_order, cancel_customer_order
