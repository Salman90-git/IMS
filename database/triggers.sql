-- ============================================================================
-- StockRoom Triggers
-- Business rules enforced at the database layer:
--   1. Validation via SIGNAL SQLSTATE '45000'
--   2. Automatic stock updates on PO receipt, SO confirmation, and SO cancellation
--   3. Automatic StockMovements logging for order state transitions
--   4. Automatic low-stock Alerts creation and auto-resolution
--   5. JSON AuditLog entries on Products and Inventory using @current_user_id / @current_username
-- ============================================================================

USE stockroom_ims;

DROP TRIGGER IF EXISTS trg_products_before_insert;
DROP TRIGGER IF EXISTS trg_products_before_update;
DROP TRIGGER IF EXISTS trg_products_after_insert;
DROP TRIGGER IF EXISTS trg_products_after_update;
DROP TRIGGER IF EXISTS trg_products_after_delete;

DROP TRIGGER IF EXISTS trg_inventory_before_update;
DROP TRIGGER IF EXISTS trg_inventory_after_insert;
DROP TRIGGER IF EXISTS trg_inventory_after_update;
DROP TRIGGER IF EXISTS trg_inventory_after_delete;

DROP TRIGGER IF EXISTS trg_po_before_update;
DROP TRIGGER IF EXISTS trg_po_after_update;
DROP TRIGGER IF EXISTS trg_so_before_update;
DROP TRIGGER IF EXISTS trg_so_after_update;

DELIMITER $$

-- ----------------------------------------------------------------------------
-- Products validation + AuditLog
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_products_before_insert
BEFORE INSERT ON Products
FOR EACH ROW
BEGIN
  IF NEW.cost_price < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cost price cannot be negative.';
  END IF;
  IF NEW.selling_price < NEW.cost_price THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selling price cannot be below cost price.';
  END IF;
  IF NEW.reorder_level < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Reorder level cannot be negative.';
  END IF;
END$$

CREATE TRIGGER trg_products_before_update
BEFORE UPDATE ON Products
FOR EACH ROW
BEGIN
  IF NEW.cost_price < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cost price cannot be negative.';
  END IF;
  IF NEW.selling_price < NEW.cost_price THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selling price cannot be below cost price.';
  END IF;
  IF NEW.reorder_level < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Reorder level cannot be negative.';
  END IF;
END$$

CREATE TRIGGER trg_products_after_insert
AFTER INSERT ON Products
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Products',
    NEW.sku,
    'INSERT',
    NULL,
    JSON_OBJECT(
      'product_id', NEW.product_id,
      'sku', NEW.sku,
      'product_name', NEW.product_name,
      'category_id', NEW.category_id,
      'cost_price', NEW.cost_price,
      'selling_price', NEW.selling_price,
      'reorder_level', NEW.reorder_level
    ),
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

CREATE TRIGGER trg_products_after_update
AFTER UPDATE ON Products
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Products',
    NEW.sku,
    'UPDATE',
    JSON_OBJECT(
      'sku', OLD.sku,
      'product_name', OLD.product_name,
      'category_id', OLD.category_id,
      'cost_price', OLD.cost_price,
      'selling_price', OLD.selling_price,
      'reorder_level', OLD.reorder_level,
      'is_active', OLD.is_active
    ),
    JSON_OBJECT(
      'sku', NEW.sku,
      'product_name', NEW.product_name,
      'category_id', NEW.category_id,
      'cost_price', NEW.cost_price,
      'selling_price', NEW.selling_price,
      'reorder_level', NEW.reorder_level,
      'is_active', NEW.is_active
    ),
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

CREATE TRIGGER trg_products_after_delete
AFTER DELETE ON Products
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Products',
    OLD.sku,
    'DELETE',
    JSON_OBJECT(
      'product_id', OLD.product_id,
      'sku', OLD.sku,
      'product_name', OLD.product_name
    ),
    NULL,
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

-- ----------------------------------------------------------------------------
-- Inventory validation, low-stock Alerts, and JSON AuditLog
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_inventory_before_update
BEFORE UPDATE ON Inventory
FOR EACH ROW
BEGIN
  IF NEW.quantity_on_hand < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Insufficient stock: quantity on hand cannot go below zero.';
  END IF;
END$$

CREATE TRIGGER trg_inventory_after_insert
AFTER INSERT ON Inventory
FOR EACH ROW
BEGIN
  DECLARE v_reorder INT DEFAULT 0;
  DECLARE v_sku VARCHAR(40);
  DECLARE v_wh VARCHAR(100);

  SELECT reorder_level, sku INTO v_reorder, v_sku FROM Products WHERE product_id = NEW.product_id;
  SELECT warehouse_name INTO v_wh FROM Warehouses WHERE warehouse_id = NEW.warehouse_id;

  IF NEW.quantity_on_hand <= v_reorder THEN
    INSERT INTO Alerts (product_id, warehouse_id, current_quantity, reorder_level, alert_status)
    VALUES (NEW.product_id, NEW.warehouse_id, NEW.quantity_on_hand, v_reorder, 'OPEN');
  END IF;

  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Inventory',
    CONCAT(v_sku, '@', v_wh),
    'INSERT',
    NULL,
    JSON_OBJECT('product_id', NEW.product_id, 'warehouse_id', NEW.warehouse_id, 'quantity_on_hand', NEW.quantity_on_hand),
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

CREATE TRIGGER trg_inventory_after_update
AFTER UPDATE ON Inventory
FOR EACH ROW
BEGIN
  DECLARE v_reorder INT DEFAULT 0;
  DECLARE v_sku VARCHAR(40);
  DECLARE v_wh VARCHAR(100);
  DECLARE v_open_id INT DEFAULT NULL;

  SELECT reorder_level, sku INTO v_reorder, v_sku FROM Products WHERE product_id = NEW.product_id;
  SELECT warehouse_name INTO v_wh FROM Warehouses WHERE warehouse_id = NEW.warehouse_id;

  -- Create or update OPEN alert when quantity drops to/below reorder level; resolve when replenished
  SELECT alert_id INTO v_open_id
  FROM Alerts
  WHERE product_id = NEW.product_id AND warehouse_id = NEW.warehouse_id AND alert_status = 'OPEN'
  ORDER BY alert_id DESC
  LIMIT 1;

  IF NEW.quantity_on_hand <= v_reorder THEN
    IF v_open_id IS NOT NULL THEN
      UPDATE Alerts
      SET current_quantity = NEW.quantity_on_hand, reorder_level = v_reorder
      WHERE alert_id = v_open_id;
    ELSE
      INSERT INTO Alerts (product_id, warehouse_id, current_quantity, reorder_level, alert_status)
      VALUES (NEW.product_id, NEW.warehouse_id, NEW.quantity_on_hand, v_reorder, 'OPEN');
    END IF;
  ELSE
    UPDATE Alerts
    SET alert_status = 'RESOLVED', resolved_at = NOW(), current_quantity = NEW.quantity_on_hand
    WHERE product_id = NEW.product_id AND warehouse_id = NEW.warehouse_id AND alert_status = 'OPEN';
  END IF;

  IF OLD.quantity_on_hand <> NEW.quantity_on_hand THEN
    INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
    VALUES (
      'Inventory',
      CONCAT(v_sku, '@', v_wh),
      'UPDATE',
      JSON_OBJECT('quantity_on_hand', OLD.quantity_on_hand, 'warehouse', v_wh),
      JSON_OBJECT('quantity_on_hand', NEW.quantity_on_hand, 'warehouse', v_wh),
      @current_user_id,
      COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
    );
  END IF;
END$$

CREATE TRIGGER trg_inventory_after_delete
AFTER DELETE ON Inventory
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Inventory',
    CONCAT(OLD.product_id, '@', OLD.warehouse_id),
    'DELETE',
    JSON_OBJECT('quantity_on_hand', OLD.quantity_on_hand),
    NULL,
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

-- ----------------------------------------------------------------------------
-- Purchase Order state validation + stock receipt
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_po_before_update
BEFORE UPDATE ON PurchaseOrders
FOR EACH ROW
BEGIN
  IF OLD.status = 'Received' AND NEW.status <> 'Received' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A received purchase order cannot be modified or cancelled.';
  END IF;
  IF OLD.status = 'Cancelled' AND NEW.status <> 'Cancelled' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A cancelled purchase order cannot be reopened.';
  END IF;
  IF OLD.status = 'Pending' AND NEW.status = 'Received' AND NEW.received_at IS NULL THEN
    SET NEW.received_at = NOW();
  END IF;
END$$

CREATE TRIGGER trg_po_after_update
AFTER UPDATE ON PurchaseOrders
FOR EACH ROW
BEGIN
  IF OLD.status = 'Pending' AND NEW.status = 'Received' THEN
    -- Upsert inventory quantities for all PO line items
    INSERT INTO Inventory (product_id, warehouse_id, quantity_on_hand)
    SELECT poi.product_id, NEW.warehouse_id, poi.quantity
    FROM PurchaseOrderItems poi
    WHERE poi.po_id = NEW.po_id
    ON DUPLICATE KEY UPDATE quantity_on_hand = quantity_on_hand + VALUES(quantity_on_hand);

    -- Log each receipt line in StockMovements
    INSERT INTO StockMovements (product_id, warehouse_id, movement_type, quantity_change, reference_type, reference_id, reason, created_by)
    SELECT poi.product_id, NEW.warehouse_id, 'PO_RECEIPT', poi.quantity, 'PurchaseOrder', NEW.po_id, CONCAT('Received ', NEW.po_number), COALESCE(@current_user_id, NEW.created_by)
    FROM PurchaseOrderItems poi
    WHERE poi.po_id = NEW.po_id;
  END IF;
END$$

-- ----------------------------------------------------------------------------
-- Sales Order state validation + stock deduction / cancellation restore
-- ----------------------------------------------------------------------------
CREATE TRIGGER trg_so_before_update
BEFORE UPDATE ON SalesOrders
FOR EACH ROW
BEGIN
  DECLARE v_short_msg VARCHAR(255) DEFAULT NULL;

  IF OLD.status = 'Cancelled' AND NEW.status <> 'Cancelled' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A cancelled sales order cannot be modified.';
  END IF;

  IF OLD.status = 'Draft' AND NEW.status = 'Confirmed' THEN
    SELECT CONCAT('Insufficient stock for ', p.product_name, ' at ', w.warehouse_name, ': ', COALESCE(i.quantity_on_hand, 0), ' available, ', soi.quantity, ' requested.')
    INTO v_short_msg
    FROM SalesOrderItems soi
    JOIN Products p ON p.product_id = soi.product_id
    JOIN Warehouses w ON w.warehouse_id = NEW.warehouse_id
    LEFT JOIN Inventory i ON i.product_id = soi.product_id AND i.warehouse_id = NEW.warehouse_id
    WHERE soi.so_id = NEW.so_id
      AND COALESCE(i.quantity_on_hand, 0) < soi.quantity
    LIMIT 1;

    IF v_short_msg IS NOT NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_short_msg;
    END IF;

    IF NEW.confirmed_at IS NULL THEN
      SET NEW.confirmed_at = NOW();
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_so_after_update
AFTER UPDATE ON SalesOrders
FOR EACH ROW
BEGIN
  IF OLD.status = 'Draft' AND NEW.status = 'Confirmed' THEN
    UPDATE Inventory i
    JOIN SalesOrderItems soi ON soi.product_id = i.product_id AND i.warehouse_id = NEW.warehouse_id
    SET i.quantity_on_hand = i.quantity_on_hand - soi.quantity
    WHERE soi.so_id = NEW.so_id;

    INSERT INTO StockMovements (product_id, warehouse_id, movement_type, quantity_change, reference_type, reference_id, reason, created_by)
    SELECT soi.product_id, NEW.warehouse_id, 'SALE', -soi.quantity, 'SalesOrder', NEW.so_id, CONCAT('Confirmed ', NEW.so_number), COALESCE(@current_user_id, NEW.created_by)
    FROM SalesOrderItems soi
    WHERE soi.so_id = NEW.so_id;
  ELSEIF OLD.status = 'Confirmed' AND NEW.status = 'Cancelled' THEN
    INSERT INTO Inventory (product_id, warehouse_id, quantity_on_hand)
    SELECT soi.product_id, NEW.warehouse_id, soi.quantity
    FROM SalesOrderItems soi
    WHERE soi.so_id = NEW.so_id
    ON DUPLICATE KEY UPDATE quantity_on_hand = quantity_on_hand + VALUES(quantity_on_hand);

    INSERT INTO StockMovements (product_id, warehouse_id, movement_type, quantity_change, reference_type, reference_id, reason, created_by)
    SELECT soi.product_id, NEW.warehouse_id, 'SALE_CANCELLED', soi.quantity, 'SalesOrder', NEW.so_id, CONCAT('Cancelled ', NEW.so_number), COALESCE(@current_user_id, NEW.created_by)
    FROM SalesOrderItems soi
    WHERE soi.so_id = NEW.so_id;
  END IF;
END$$

DELIMITER ;
