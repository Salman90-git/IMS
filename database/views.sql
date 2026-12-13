-- ============================================================================
-- StockRoom Reporting & Scoped Views
-- Includes core reporting views plus warehouse-scoped views for staff.
-- ============================================================================

USE stockroom_ims;

-- 1. Current stock summary per product across all warehouses
CREATE OR REPLACE VIEW current_stock_summary AS
SELECT
  p.product_id,
  p.sku,
  p.product_name,
  c.category_name,
  COALESCE(SUM(i.quantity_on_hand), 0) AS total_quantity,
  p.reorder_level,
  p.cost_price,
  p.selling_price,
  COALESCE(SUM(i.quantity_on_hand), 0) * p.cost_price AS total_cost_value
FROM Products p
JOIN Categories c ON c.category_id = p.category_id
LEFT JOIN Inventory i ON i.product_id = p.product_id
WHERE p.is_active = 1
GROUP BY p.product_id, p.sku, p.product_name, c.category_name, p.reorder_level, p.cost_price, p.selling_price;

-- 2. Low-stock items (per product & warehouse where on-hand <= reorder_level)
CREATE OR REPLACE VIEW low_stock_items AS
SELECT
  p.product_id,
  p.sku,
  p.product_name,
  w.warehouse_id,
  w.warehouse_name,
  COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand,
  p.reorder_level,
  (p.reorder_level - COALESCE(i.quantity_on_hand, 0)) AS deficit
FROM Products p
CROSS JOIN Warehouses w
LEFT JOIN Inventory i ON i.product_id = p.product_id AND i.warehouse_id = w.warehouse_id
WHERE p.is_active = 1
  AND w.is_active = 1
  AND COALESCE(i.quantity_on_hand, 0) <= p.reorder_level;

-- 3. Stock valuation grouped by category
CREATE OR REPLACE VIEW stock_valuation AS
SELECT
  c.category_id,
  c.category_name AS category,
  COALESCE(SUM(i.quantity_on_hand), 0) AS total_units,
  COALESCE(SUM(i.quantity_on_hand * p.cost_price), 0.00) AS cost_value,
  COALESCE(SUM(i.quantity_on_hand * p.selling_price), 0.00) AS retail_value
FROM Categories c
LEFT JOIN Products p ON p.category_id = c.category_id AND p.is_active = 1
LEFT JOIN Inventory i ON i.product_id = p.product_id
GROUP BY c.category_id, c.category_name;

-- 4. Top selling products (confirmed sales orders only)
CREATE OR REPLACE VIEW top_selling_products AS
SELECT
  p.product_id,
  p.sku,
  p.product_name AS name,
  COALESCE(SUM(soi.quantity), 0) AS units,
  COALESCE(SUM(soi.quantity * soi.unit_price), 0.00) AS revenue
FROM Products p
JOIN SalesOrderItems soi ON soi.product_id = p.product_id
JOIN SalesOrders so ON so.so_id = soi.so_id
WHERE so.status = 'Confirmed'
GROUP BY p.product_id, p.sku, p.product_name
ORDER BY units DESC, revenue DESC;

-- 5. Supplier performance (PO counts, received rate, total spend)
CREATE OR REPLACE VIEW supplier_performance AS
SELECT
  s.supplier_id,
  s.supplier_name,
  COUNT(DISTINCT po.po_id) AS total_orders,
  SUM(CASE WHEN po.status = 'Received' THEN 1 ELSE 0 END) AS received_orders,
  SUM(CASE WHEN po.status = 'Pending' THEN 1 ELSE 0 END) AS pending_orders,
  SUM(CASE WHEN po.status = 'Cancelled' THEN 1 ELSE 0 END) AS cancelled_orders,
  COALESCE(SUM(CASE WHEN po.status = 'Received' THEN poi.quantity * poi.unit_cost ELSE 0 END), 0.00) AS total_spend
FROM Suppliers s
LEFT JOIN PurchaseOrders po ON po.supplier_id = s.supplier_id
LEFT JOIN PurchaseOrderItems poi ON poi.po_id = po.po_id
GROUP BY s.supplier_id, s.supplier_name;

-- 6. Monthly sales report (confirmed orders)
CREATE OR REPLACE VIEW monthly_sales_report AS
SELECT
  DATE_FORMAT(so.order_date, '%Y-%m') AS month_key,
  DATE_FORMAT(so.order_date, '%b %Y') AS month_label,
  COUNT(DISTINCT so.so_id) AS order_count,
  COALESCE(SUM(soi.quantity), 0) AS units_sold,
  COALESCE(SUM(soi.quantity * soi.unit_price), 0.00) AS total_revenue
FROM SalesOrders so
JOIN SalesOrderItems soi ON soi.so_id = so.so_id
WHERE so.status = 'Confirmed'
GROUP BY DATE_FORMAT(so.order_date, '%Y-%m'), DATE_FORMAT(so.order_date, '%b %Y')
ORDER BY month_key ASC;

-- 7. Full stock movement history
CREATE OR REPLACE VIEW stock_movement_history AS
SELECT
  sm.movement_id AS id,
  sm.product_id,
  p.sku,
  p.product_name AS product,
  sm.warehouse_id,
  w.warehouse_name AS warehouse_name,
  sm.movement_type,
  sm.quantity_change AS qty,
  sm.reference_type,
  sm.reference_id,
  sm.reason,
  COALESCE(u.full_name, u.username, 'System') AS actor,
  sm.created_at
FROM StockMovements sm
JOIN Products p ON p.product_id = sm.product_id
JOIN Warehouses w ON w.warehouse_id = sm.warehouse_id
LEFT JOIN Users u ON u.user_id = sm.created_by
ORDER BY sm.created_at DESC, sm.movement_id DESC;

-- Helper function so views can read the @current_warehouse_id session variable
-- (MySQL forbids @user_vars directly inside CREATE VIEW, but permits stored functions).
DROP FUNCTION IF EXISTS fn_current_warehouse_id;
DELIMITER $$
CREATE FUNCTION fn_current_warehouse_id()
RETURNS INT
NO SQL
BEGIN
  RETURN @current_warehouse_id;
END$$
DELIMITER ;

-- 8. Warehouse-scoped staff stock view (filters by @current_warehouse_id session var when set)
CREATE OR REPLACE VIEW v_staff_my_stock AS
SELECT
  p.product_id,
  p.sku,
  p.product_name,
  c.category_name,
  w.warehouse_id,
  w.warehouse_name,
  COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand,
  p.reorder_level,
  p.cost_price,
  p.selling_price
FROM Products p
JOIN Categories c ON c.category_id = p.category_id
CROSS JOIN Warehouses w
LEFT JOIN Inventory i ON i.product_id = p.product_id AND i.warehouse_id = w.warehouse_id
WHERE p.is_active = 1
  AND w.is_active = 1
  AND (fn_current_warehouse_id() IS NULL OR w.warehouse_id = fn_current_warehouse_id());

-- 9. Warehouse-scoped staff movement view
CREATE OR REPLACE VIEW v_staff_my_movements AS
SELECT *
FROM stock_movement_history
WHERE (fn_current_warehouse_id() IS NULL OR warehouse_id = fn_current_warehouse_id());
