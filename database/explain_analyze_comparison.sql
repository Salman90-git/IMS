-- ============================================================================
-- EXPLAIN ANALYZE Performance Comparison (Before vs. After Indexes)
-- Run in MySQL 8.x to demonstrate index impact during the viva.
-- ============================================================================

USE stockroom_ims;

-- Query 1: Recent stock movements for a specific warehouse
EXPLAIN ANALYZE
SELECT sm.movement_id, p.product_name, sm.movement_type, sm.quantity_change, sm.created_at
FROM StockMovements sm
JOIN Products p ON p.product_id = sm.product_id
WHERE sm.warehouse_id = 1
ORDER BY sm.created_at DESC
LIMIT 25;

-- Query 2: Confirmed sales orders by date range
EXPLAIN ANALYZE
SELECT so.so_number, c.customer_name, so.order_date, SUM(soi.quantity * soi.unit_price) AS total
FROM SalesOrders so
JOIN Customers c ON c.customer_id = so.customer_id
JOIN SalesOrderItems soi ON soi.so_id = so.so_id
WHERE so.status = 'Confirmed'
  AND so.order_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
GROUP BY so.so_id, so.so_number, c.customer_name, so.order_date
ORDER BY so.order_date DESC;

-- Query 3: AuditLog filter by table + action + date
EXPLAIN ANALYZE
SELECT audit_id, changed_at, changed_by_username, action, table_name, record_id
FROM AuditLog
WHERE table_name = 'Inventory' AND action = 'UPDATE'
ORDER BY changed_at DESC
LIMIT 50;
