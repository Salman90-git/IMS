-- ============================================================================
-- StockRoom Stored Procedures
-- All stock mutations run inside explicit ACID transactions with ROLLBACK
-- handlers and pessimistic row locking (SELECT ... FOR UPDATE).
-- ============================================================================

USE stockroom_ims;

DROP PROCEDURE IF EXISTS create_purchase_order;
DROP PROCEDURE IF EXISTS receive_purchase_order;
DROP PROCEDURE IF EXISTS create_sales_order;
DROP PROCEDURE IF EXISTS confirm_sales_order;
DROP PROCEDURE IF EXISTS cancel_order;
DROP PROCEDURE IF EXISTS transfer_stock;
DROP PROCEDURE IF EXISTS adjust_stock;
DROP PROCEDURE IF EXISTS generate_reorder_list;

DELIMITER $$

-- 1. Create Purchase Order (atomic header + JSON line items)
CREATE PROCEDURE create_purchase_order(
  IN  p_supplier_id  INT,
  IN  p_warehouse_id INT,
  IN  p_items        JSON,
  IN  p_created_by   INT,
  OUT p_po_id        INT,
  OUT p_po_number    VARCHAR(30)
)
BEGIN
  DECLARE v_next_seq INT;
  DECLARE v_bad_prod INT DEFAULT NULL;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_items IS NULL OR JSON_LENGTH(p_items) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Purchase order must contain at least one item.';
  END IF;

  START TRANSACTION;

  -- Lock supplier & warehouse rows to ensure they exist and are active
  IF NOT EXISTS (SELECT 1 FROM Suppliers WHERE supplier_id = p_supplier_id AND is_active = 1 FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selected supplier is invalid or inactive.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM Warehouses WHERE warehouse_id = p_warehouse_id AND is_active = 1 FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selected warehouse is invalid or inactive.';
  END IF;

  -- Validate line items
  IF EXISTS (
    SELECT 1
    FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
    WHERE jt.qty IS NULL OR jt.qty <= 0 OR jt.product_id IS NULL
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Every order item must have a valid product and quantity >= 1.';
  END IF;

  SELECT jt.product_id INTO v_bad_prod
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id')) jt
  LEFT JOIN Products p ON p.product_id = jt.product_id AND p.is_active = 1
  WHERE p.product_id IS NULL
  LIMIT 1;

  IF v_bad_prod IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'One or more selected products do not exist or are inactive.';
  END IF;

  SELECT COALESCE(MAX(po_id), 0) + 1 INTO v_next_seq FROM PurchaseOrders FOR UPDATE;
  SET p_po_number = CONCAT('PO-', YEAR(CURDATE()), '-', LPAD(v_next_seq, 4, '0'));

  INSERT INTO PurchaseOrders (po_number, supplier_id, warehouse_id, order_date, status, created_by)
  VALUES (p_po_number, p_supplier_id, p_warehouse_id, CURDATE(), 'Pending', p_created_by);

  SET p_po_id = LAST_INSERT_ID();

  INSERT INTO PurchaseOrderItems (po_id, product_id, quantity, unit_cost)
  SELECT p_po_id, jt.product_id, SUM(jt.qty), p.cost_price
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
  JOIN Products p ON p.product_id = jt.product_id
  GROUP BY jt.product_id, p.cost_price;

  COMMIT;
END$$

-- 2. Receive Purchase Order (locks PO and updates status -> triggers stock + movement)
CREATE PROCEDURE receive_purchase_order(IN p_po_id INT)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_wh_id INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT status, warehouse_id INTO v_status, v_wh_id
  FROM PurchaseOrders
  WHERE po_id = p_po_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Purchase order not found.';
  END IF;

  IF v_status <> 'Pending' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only pending purchase orders can be received.';
  END IF;

  -- Lock any existing inventory rows for the PO's items in this warehouse
  SELECT i.inventory_id
  FROM Inventory i
  JOIN PurchaseOrderItems poi ON poi.product_id = i.product_id
  WHERE poi.po_id = p_po_id AND i.warehouse_id = v_wh_id
  FOR UPDATE;

  UPDATE PurchaseOrders
  SET status = 'Received', received_at = NOW()
  WHERE po_id = p_po_id;

  COMMIT;
END$$

-- 3. Create Sales Order (atomic header + JSON line items)
CREATE PROCEDURE create_sales_order(
  IN  p_customer_id  INT,
  IN  p_warehouse_id INT,
  IN  p_items        JSON,
  IN  p_created_by   INT,
  OUT p_so_id        INT,
  OUT p_so_number    VARCHAR(30)
)
BEGIN
  DECLARE v_next_seq INT;
  DECLARE v_bad_prod INT DEFAULT NULL;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_items IS NULL OR JSON_LENGTH(p_items) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Sales order must contain at least one item.';
  END IF;

  START TRANSACTION;

  IF NOT EXISTS (SELECT 1 FROM Customers WHERE customer_id = p_customer_id AND is_active = 1 FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selected customer is invalid or inactive.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM Warehouses WHERE warehouse_id = p_warehouse_id AND is_active = 1 FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selected warehouse is invalid or inactive.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
    WHERE jt.qty IS NULL OR jt.qty <= 0 OR jt.product_id IS NULL
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Every order item must have a valid product and quantity >= 1.';
  END IF;

  SELECT jt.product_id INTO v_bad_prod
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id')) jt
  LEFT JOIN Products p ON p.product_id = jt.product_id AND p.is_active = 1
  WHERE p.product_id IS NULL
  LIMIT 1;

  IF v_bad_prod IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'One or more selected products do not exist or are inactive.';
  END IF;

  SELECT COALESCE(MAX(so_id), 0) + 1 INTO v_next_seq FROM SalesOrders FOR UPDATE;
  SET p_so_number = CONCAT('SO-', YEAR(CURDATE()), '-', LPAD(v_next_seq, 4, '0'));

  INSERT INTO SalesOrders (so_number, customer_id, warehouse_id, order_date, status, created_by)
  VALUES (p_so_number, p_customer_id, p_warehouse_id, CURDATE(), 'Draft', p_created_by);

  SET p_so_id = LAST_INSERT_ID();

  INSERT INTO SalesOrderItems (so_id, product_id, quantity, unit_price)
  SELECT p_so_id, jt.product_id, SUM(jt.qty), p.selling_price
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
  JOIN Products p ON p.product_id = jt.product_id
  GROUP BY jt.product_id, p.selling_price;

  COMMIT;
END$$

-- 4. Confirm Sales Order (locks inventory rows, validates via trigger, deducts stock)
CREATE PROCEDURE confirm_sales_order(IN p_so_id INT)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_wh_id INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT status, warehouse_id INTO v_status, v_wh_id
  FROM SalesOrders
  WHERE so_id = p_so_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Sales order not found.';
  END IF;

  IF v_status <> 'Draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only draft sales orders can be confirmed.';
  END IF;

  -- Lock inventory rows for all items in this SO to prevent concurrent overselling
  SELECT i.inventory_id
  FROM Inventory i
  JOIN SalesOrderItems soi ON soi.product_id = i.product_id
  WHERE soi.so_id = p_so_id AND i.warehouse_id = v_wh_id
  ORDER BY i.product_id
  FOR UPDATE;

  UPDATE SalesOrders
  SET status = 'Confirmed', confirmed_at = NOW()
  WHERE so_id = p_so_id;

  COMMIT;
END$$

-- 5. Cancel Order (Purchase or Sales; confirmed SO restores stock via trigger)
CREATE PROCEDURE cancel_order(
  IN p_order_kind VARCHAR(10),
  IN p_order_id   INT
)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_wh_id INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  IF p_order_kind = 'purchase' THEN
    SELECT status INTO v_status FROM PurchaseOrders WHERE po_id = p_order_id FOR UPDATE;
    IF v_status IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Purchase order not found.';
    END IF;
    IF v_status <> 'Pending' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only pending purchase orders can be cancelled.';
    END IF;
    UPDATE PurchaseOrders SET status = 'Cancelled' WHERE po_id = p_order_id;

  ELSEIF p_order_kind = 'sales' THEN
    SELECT status, warehouse_id INTO v_status, v_wh_id FROM SalesOrders WHERE so_id = p_order_id FOR UPDATE;
    IF v_status IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Sales order not found.';
    END IF;
    IF v_status = 'Cancelled' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Sales order is already cancelled.';
    END IF;
    IF v_status = 'Confirmed' THEN
      SELECT i.inventory_id
      FROM Inventory i
      JOIN SalesOrderItems soi ON soi.product_id = i.product_id
      WHERE soi.so_id = p_order_id AND i.warehouse_id = v_wh_id
      ORDER BY i.product_id
      FOR UPDATE;
    END IF;
    UPDATE SalesOrders SET status = 'Cancelled' WHERE so_id = p_order_id;

  ELSE
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid order kind. Use purchase or sales.';
  END IF;

  COMMIT;
END$$

-- 6. Transfer Stock between two warehouses (deadlock-safe deterministic lock order)
CREATE PROCEDURE transfer_stock(
  IN p_product_id INT,
  IN p_from_wh_id INT,
  IN p_to_wh_id   INT,
  IN p_qty        INT,
  IN p_user_id    INT
)
BEGIN
  DECLARE v_from_qty INT DEFAULT 0;
  DECLARE v_dummy INT DEFAULT 0;
  DECLARE v_prod_name VARCHAR(150);
  DECLARE v_from_name VARCHAR(100);
  DECLARE v_to_name VARCHAR(100);
  DECLARE v_err VARCHAR(255);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_from_wh_id = p_to_wh_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source and destination warehouse must be different.';
  END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Transfer quantity must be at least 1.';
  END IF;

  START TRANSACTION;

  SELECT product_name INTO v_prod_name FROM Products WHERE product_id = p_product_id AND is_active = 1;
  SELECT warehouse_name INTO v_from_name FROM Warehouses WHERE warehouse_id = p_from_wh_id AND is_active = 1;
  SELECT warehouse_name INTO v_to_name FROM Warehouses WHERE warehouse_id = p_to_wh_id AND is_active = 1;

  IF v_prod_name IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product not found or inactive.';
  END IF;
  IF v_from_name IS NULL OR v_to_name IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source or destination warehouse not found or inactive.';
  END IF;

  -- Ensure destination inventory row exists, then lock both rows in ascending warehouse_id order
  INSERT IGNORE INTO Inventory (product_id, warehouse_id, quantity_on_hand)
  VALUES (p_product_id, p_from_wh_id, 0), (p_product_id, p_to_wh_id, 0);

  IF p_from_wh_id < p_to_wh_id THEN
    SELECT quantity_on_hand INTO v_from_qty FROM Inventory WHERE product_id = p_product_id AND warehouse_id = p_from_wh_id FOR UPDATE;
    SELECT quantity_on_hand INTO v_dummy FROM Inventory WHERE product_id = p_product_id AND warehouse_id = p_to_wh_id FOR UPDATE;
  ELSE
    SELECT quantity_on_hand INTO v_dummy FROM Inventory WHERE product_id = p_product_id AND warehouse_id = p_to_wh_id FOR UPDATE;
    SELECT quantity_on_hand INTO v_from_qty FROM Inventory WHERE product_id = p_product_id AND warehouse_id = p_from_wh_id FOR UPDATE;
  END IF;

  IF v_from_qty < p_qty THEN
    SET v_err = CONCAT('Insufficient stock for ', v_prod_name, ' at ', v_from_name, ': ', v_from_qty, ' available, ', p_qty, ' requested.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_err;
  END IF;

  UPDATE Inventory SET quantity_on_hand = quantity_on_hand - p_qty
  WHERE product_id = p_product_id AND warehouse_id = p_from_wh_id;

  UPDATE Inventory SET quantity_on_hand = quantity_on_hand + p_qty
  WHERE product_id = p_product_id AND warehouse_id = p_to_wh_id;

  INSERT INTO StockMovements (product_id, warehouse_id, movement_type, quantity_change, reference_type, reason, created_by)
  VALUES
    (p_product_id, p_from_wh_id, 'TRANSFER_OUT', -p_qty, 'Transfer', CONCAT('To ', v_to_name), COALESCE(@current_user_id, p_user_id)),
    (p_product_id, p_to_wh_id,   'TRANSFER_IN',   p_qty, 'Transfer', CONCAT('From ', v_from_name), COALESCE(@current_user_id, p_user_id));

  COMMIT;
END$$

-- 7. Adjust Stock (damage, count correction, etc.)
CREATE PROCEDURE adjust_stock(
  IN p_product_id   INT,
  IN p_warehouse_id INT,
  IN p_change       INT,
  IN p_reason       VARCHAR(255),
  IN p_user_id      INT
)
BEGIN
  DECLARE v_have INT DEFAULT 0;
  DECLARE v_wh_name VARCHAR(100);
  DECLARE v_err VARCHAR(255);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_change IS NULL OR p_change = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Adjustment quantity must be non-zero.';
  END IF;

  START TRANSACTION;

  IF NOT EXISTS (SELECT 1 FROM Products WHERE product_id = p_product_id AND is_active = 1) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product not found or inactive.';
  END IF;

  SELECT warehouse_name INTO v_wh_name FROM Warehouses WHERE warehouse_id = p_warehouse_id AND is_active = 1;
  IF v_wh_name IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Warehouse not found or inactive.';
  END IF;

  INSERT IGNORE INTO Inventory (product_id, warehouse_id, quantity_on_hand)
  VALUES (p_product_id, p_warehouse_id, 0);

  SELECT quantity_on_hand INTO v_have
  FROM Inventory
  WHERE product_id = p_product_id AND warehouse_id = p_warehouse_id
  FOR UPDATE;

  IF v_have + p_change < 0 THEN
    SET v_err = CONCAT('Stock cannot go below zero. Only ', v_have, ' on hand at ', v_wh_name, '.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_err;
  END IF;

  UPDATE Inventory
  SET quantity_on_hand = quantity_on_hand + p_change
  WHERE product_id = p_product_id AND warehouse_id = p_warehouse_id;

  INSERT INTO StockMovements (product_id, warehouse_id, movement_type, quantity_change, reference_type, reason, created_by)
  VALUES (p_product_id, p_warehouse_id, 'ADJUSTMENT', p_change, 'Adjustment', COALESCE(NULLIF(TRIM(p_reason), ''), 'Manual adjustment'), COALESCE(@current_user_id, p_user_id));

  COMMIT;
END$$

-- 8. Generate Reorder List (optionally scoped to a warehouse)
CREATE PROCEDURE generate_reorder_list(IN p_warehouse_id INT)
BEGIN
  SELECT
    p.product_id,
    p.sku,
    p.product_name,
    c.category_name,
    w.warehouse_id,
    w.warehouse_name,
    COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand,
    p.reorder_level,
    GREATEST(p.reorder_level * 2 - COALESCE(i.quantity_on_hand, 0), 0) AS suggested_order_qty,
    s.supplier_name
  FROM Products p
  JOIN Categories c ON c.category_id = p.category_id
  CROSS JOIN Warehouses w
  LEFT JOIN Inventory i ON i.product_id = p.product_id AND i.warehouse_id = w.warehouse_id
  LEFT JOIN Suppliers s ON s.supplier_id = p.supplier_id
  WHERE p.is_active = 1
    AND w.is_active = 1
    AND (p_warehouse_id IS NULL OR w.warehouse_id = p_warehouse_id)
    AND COALESCE(i.quantity_on_hand, 0) <= p.reorder_level
  ORDER BY (p.reorder_level - COALESCE(i.quantity_on_hand, 0)) DESC, p.product_name;
END$$

DELIMITER ;
