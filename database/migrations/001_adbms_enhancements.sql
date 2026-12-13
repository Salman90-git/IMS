-- ============================================================================
-- Migration 001: ADBMS Enhancements
--   1. Range partitioning on AuditLog (with explanation of StockMovements FK constraint)
--   2. Stored function fn_stock_value(product_id) used inside a view
--   3. Analytical views using CTEs, Window Functions (RANK, running SUM), and WITH ROLLUP
--   4. MySQL EVENT for daily low-stock snapshots & cleanup of old resolved alerts
-- ============================================================================

USE stockroom_ims;

-- ----------------------------------------------------------------------------
-- 1. RANGE PARTITIONING ON AuditLog
-- Why AuditLog and not StockMovements?
--   MySQL InnoDB rejects foreign keys on partitioned tables (Error 1506:
--   "Foreign keys are not yet supported in conjunction with partitioning").
--   StockMovements enforces referential integrity via FKs to Products,
--   Warehouses, and Users, so we keep those FKs intact. AuditLog intentionally
--   has no FKs (logs must survive user/product deletes), making it ideal for
--   date-range partitioning. Every partitioning column must be part of the PK.
-- ----------------------------------------------------------------------------
ALTER TABLE AuditLog
  MODIFY audit_id BIGINT NOT NULL AUTO_INCREMENT,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (audit_id, changed_at);

ALTER TABLE AuditLog
  PARTITION BY RANGE (YEAR(changed_at)) (
    PARTITION p2025 VALUES LESS THAN (2026),
    PARTITION p2026 VALUES LESS THAN (2027),
    PARTITION p2027 VALUES LESS THAN (2028),
    PARTITION p_future VALUES LESS THAN MAXVALUE
  );

-- ----------------------------------------------------------------------------
-- 2. STORED FUNCTION: fn_stock_value(product_id)
-- Computes total cost valuation for one product across all active warehouses.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS fn_stock_value;
DELIMITER $$
CREATE FUNCTION fn_stock_value(p_product_id INT)
RETURNS DECIMAL(14, 2)
READS SQL DATA
BEGIN
  DECLARE v_value DECIMAL(14, 2) DEFAULT 0.00;
  SELECT COALESCE(SUM(i.quantity_on_hand * p.cost_price), 0.00)
  INTO v_value
  FROM Products p
  LEFT JOIN Inventory i ON i.product_id = p.product_id
  WHERE p.product_id = p_product_id;
  RETURN COALESCE(v_value, 0.00);
END$$
DELIMITER ;

CREATE OR REPLACE VIEW v_product_valuation_fn AS
SELECT
  p.product_id,
  p.sku,
  p.product_name,
  c.category_name,
  fn_stock_value(p.product_id) AS stock_value
FROM Products p
JOIN Categories c ON c.category_id = p.category_id
WHERE p.is_active = 1
ORDER BY stock_value DESC;

-- ----------------------------------------------------------------------------
-- 3. ANALYTICAL VIEWS (CTEs, Window Functions, WITH ROLLUP)
-- ----------------------------------------------------------------------------

-- 3a. CTE + Window Functions: Rank top products per warehouse + running value
CREATE OR REPLACE VIEW v_warehouse_product_rank AS
WITH warehouse_stock AS (
  SELECT
    w.warehouse_id,
    w.warehouse_name,
    p.product_id,
    p.sku,
    p.product_name,
    COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand,
    COALESCE(i.quantity_on_hand, 0) * p.cost_price AS stock_value
  FROM Warehouses w
  CROSS JOIN Products p
  LEFT JOIN Inventory i ON i.warehouse_id = w.warehouse_id AND i.product_id = p.product_id
  WHERE w.is_active = 1 AND p.is_active = 1
)
SELECT
  warehouse_id,
  warehouse_name,
  product_id,
  sku,
  product_name,
  quantity_on_hand,
  stock_value,
  RANK() OVER (PARTITION BY warehouse_id ORDER BY stock_value DESC, product_name) AS value_rank,
  SUM(stock_value) OVER (
    PARTITION BY warehouse_id
    ORDER BY stock_value DESC, product_name
    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
  ) AS running_warehouse_value
FROM warehouse_stock;

-- 3b. WITH ROLLUP: Monthly sales revenue with yearly subtotals and grand total
CREATE OR REPLACE VIEW v_monthly_sales_rollup AS
WITH monthly_base AS (
  SELECT
    CAST(YEAR(so.order_date) AS CHAR(10)) AS sales_year,
    DATE_FORMAT(so.order_date, '%Y-%m') AS sales_month,
    so.so_id,
    soi.quantity,
    soi.unit_price
  FROM SalesOrders so
  JOIN SalesOrderItems soi ON soi.so_id = so.so_id
  WHERE so.status = 'Confirmed'
)
SELECT
  sales_year,
  sales_month,
  COUNT(DISTINCT so_id) AS order_count,
  COALESCE(SUM(quantity), 0) AS units_sold,
  COALESCE(SUM(quantity * unit_price), 0.00) AS total_revenue
FROM monthly_base
GROUP BY sales_year, sales_month WITH ROLLUP;

-- 3c. CTE + Cumulative Window Share: ABC Inventory Classification
CREATE OR REPLACE VIEW v_product_abc_analysis AS
WITH prod_rev AS (
  SELECT
    p.product_id,
    p.sku,
    p.product_name,
    COALESCE(SUM(soi.quantity * soi.unit_price), 0.00) AS revenue
  FROM Products p
  LEFT JOIN SalesOrderItems soi ON soi.product_id = p.product_id
  LEFT JOIN SalesOrders so ON so.so_id = soi.so_id AND so.status = 'Confirmed'
  WHERE p.is_active = 1
  GROUP BY p.product_id, p.sku, p.product_name
),
ranked AS (
  SELECT
    product_id,
    sku,
    product_name,
    revenue,
    SUM(revenue) OVER () AS grand_total_revenue,
    SUM(revenue) OVER (ORDER BY revenue DESC, product_id) AS cumulative_revenue
  FROM prod_rev
)
SELECT
  product_id,
  sku,
  product_name,
  revenue,
  CASE
    WHEN grand_total_revenue = 0 THEN 0.00
    ELSE ROUND((cumulative_revenue / grand_total_revenue) * 100, 2)
  END AS cumulative_pct,
  CASE
    WHEN grand_total_revenue = 0 THEN 'C'
    WHEN (cumulative_revenue / grand_total_revenue) <= 0.70 THEN 'A'
    WHEN (cumulative_revenue / grand_total_revenue) <= 0.90 THEN 'B'
    ELSE 'C'
  END AS abc_class
FROM ranked
ORDER BY revenue DESC;

-- ----------------------------------------------------------------------------
-- 4. MYSQL EVENT SCHEDULER: Daily low-stock summary + old alert cleanup
-- Note: Enable globally with `SET GLOBAL event_scheduler = ON;`
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS DailyLowStockSnapshots (
  snapshot_id      INT AUTO_INCREMENT PRIMARY KEY,
  snapshot_date    DATE NOT NULL,
  warehouse_id     INT NOT NULL,
  open_alert_count INT NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_snapshot_date_wh UNIQUE (snapshot_date, warehouse_id),
  CONSTRAINT fk_snap_wh FOREIGN KEY (warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE CASCADE
) ENGINE=InnoDB;

DROP EVENT IF EXISTS evt_daily_low_stock_cleanup;
DELIMITER $$
CREATE EVENT evt_daily_low_stock_cleanup
ON SCHEDULE EVERY 1 DAY
STARTS CURRENT_TIMESTAMP
COMMENT 'Logs daily open alert counts per warehouse and purges resolved alerts > 90 days old.'
DO
BEGIN
  INSERT INTO DailyLowStockSnapshots (snapshot_date, warehouse_id, open_alert_count)
  SELECT CURDATE(), w.warehouse_id, COUNT(a.alert_id)
  FROM Warehouses w
  LEFT JOIN Alerts a ON a.warehouse_id = w.warehouse_id AND a.alert_status = 'OPEN'
  WHERE w.is_active = 1
  GROUP BY w.warehouse_id
  ON DUPLICATE KEY UPDATE open_alert_count = VALUES(open_alert_count);

  DELETE FROM Alerts
  WHERE alert_status = 'RESOLVED'
    AND resolved_at IS NOT NULL
    AND resolved_at < DATE_SUB(NOW(), INTERVAL 90 DAY);
END$$
DELIMITER ;
