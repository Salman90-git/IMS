-- ============================================================================
-- Migration 003: Customer Lite Portal
--   1. Normalizes Customers.email (lowercased), drops uq_customers_name (allows
--      two customers with the same full name), and adds UNIQUE(email).
--   2. Extends Users with 'customer' role, nullable customer_id FK, and CHECK
--      constraint enforcing (role = 'customer' <-> customer_id IS NOT NULL).
--   3. Extends SalesOrders with channel ('staff'|'online') and placed_by_user_id.
--   4. Adds AuditLog triggers on Customers and SalesOrders (insert + update).
--   5. Adds ACID procedures: register_customer, place_customer_order, cancel_customer_order.
--      Note: Stock is NOT reserved/deducted at placement (no reserved_quantity column);
--      orders start as 'Draft' and staff confirmation deducts stock under row locks.
--   6. Adds fn_current_customer_id(), v_shop_catalog, v_customer_my_orders,
--      v_customer_my_order_items, and least-privilege role_customer.
--   7. Seeds demo customer account: customer / Customer@123.
-- ============================================================================

USE stockroom_ims;

-- ----------------------------------------------------------------------------
-- 1. Customers: lowercase existing emails, drop name uniqueness, enforce unique email
-- ----------------------------------------------------------------------------
UPDATE Customers
SET email = LOWER(TRIM(email))
WHERE email IS NOT NULL;

ALTER TABLE Customers
  DROP INDEX uq_customers_name,
  ADD CONSTRAINT uq_customers_email UNIQUE (email);

-- ----------------------------------------------------------------------------
-- 2. Users: add 'customer' role + customer_id FK + role/customer_id CHECK
-- ----------------------------------------------------------------------------
ALTER TABLE Users
  MODIFY COLUMN role ENUM('admin', 'manager', 'warehouse_staff', 'viewer', 'customer') NOT NULL,
  ADD COLUMN customer_id INT NULL AFTER assigned_warehouse_id,
  ADD CONSTRAINT fk_users_customer FOREIGN KEY (customer_id)
    REFERENCES Customers(customer_id) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce customer <-> customer_id invariant via BEFORE triggers (MySQL 8 forbids
-- CHECK constraints on columns referenced by FK ON UPDATE/DELETE referential actions).
DROP TRIGGER IF EXISTS trg_users_before_insert;
DROP TRIGGER IF EXISTS trg_users_before_update;

DELIMITER $$
CREATE TRIGGER trg_users_before_insert
BEFORE INSERT ON Users
FOR EACH ROW
BEGIN
  IF NEW.role = 'customer' AND NEW.customer_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A customer user must be linked to a Customers record.';
  END IF;
  IF NEW.role <> 'customer' AND NEW.customer_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Staff users cannot be linked to a customer_id.';
  END IF;
END$$

CREATE TRIGGER trg_users_before_update
BEFORE UPDATE ON Users
FOR EACH ROW
BEGIN
  IF NEW.role = 'customer' AND NEW.customer_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A customer user must be linked to a Customers record.';
  END IF;
  IF NEW.role <> 'customer' AND NEW.customer_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Staff users cannot be linked to a customer_id.';
  END IF;
END$$
DELIMITER ;

-- ----------------------------------------------------------------------------
-- 3. SalesOrders: add channel ('staff' | 'online') and placed_by_user_id
-- ----------------------------------------------------------------------------
ALTER TABLE SalesOrders
  ADD COLUMN channel ENUM('staff', 'online') NOT NULL DEFAULT 'staff' AFTER status,
  ADD COLUMN placed_by_user_id INT NULL AFTER created_by,
  ADD INDEX idx_so_channel_status (channel, status, order_date DESC),
  ADD INDEX idx_so_customer_id (customer_id, so_id DESC),
  ADD CONSTRAINT fk_so_placed_by FOREIGN KEY (placed_by_user_id)
    REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- 4. AuditLog Triggers for Customers and SalesOrders
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_customers_after_insert;
DROP TRIGGER IF EXISTS trg_customers_after_update;
DROP TRIGGER IF EXISTS trg_so_after_insert;
DROP TRIGGER IF EXISTS trg_so_after_update_audit;

DELIMITER $$

CREATE TRIGGER trg_customers_after_insert
AFTER INSERT ON Customers
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Customers',
    COALESCE(NEW.email, CONCAT('CUST-', NEW.customer_id)),
    'INSERT',
    NULL,
    JSON_OBJECT(
      'customer_id', NEW.customer_id,
      'customer_name', NEW.customer_name,
      'email', NEW.email,
      'phone', NEW.phone
    ),
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

CREATE TRIGGER trg_customers_after_update
AFTER UPDATE ON Customers
FOR EACH ROW
BEGIN
  IF OLD.customer_name <> NEW.customer_name
     OR COALESCE(OLD.email, '') <> COALESCE(NEW.email, '')
     OR COALESCE(OLD.phone, '') <> COALESCE(NEW.phone, '')
     OR COALESCE(OLD.address, '') <> COALESCE(NEW.address, '')
     OR OLD.is_active <> NEW.is_active THEN
    INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
    VALUES (
      'Customers',
      COALESCE(NEW.email, CONCAT('CUST-', NEW.customer_id)),
      'UPDATE',
      JSON_OBJECT('customer_name', OLD.customer_name, 'phone', OLD.phone, 'address', OLD.address, 'is_active', OLD.is_active),
      JSON_OBJECT('customer_name', NEW.customer_name, 'phone', NEW.phone, 'address', NEW.address, 'is_active', NEW.is_active),
      @current_user_id,
      COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
    );
  END IF;
END$$

CREATE TRIGGER trg_so_after_insert
AFTER INSERT ON SalesOrders
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'SalesOrders',
    NEW.so_number,
    'INSERT',
    NULL,
    JSON_OBJECT(
      'so_id', NEW.so_id,
      'customer_id', NEW.customer_id,
      'warehouse_id', NEW.warehouse_id,
      'status', NEW.status,
      'channel', NEW.channel
    ),
    COALESCE(@current_user_id, NEW.placed_by_user_id, NEW.created_by),
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
  );
END$$

CREATE TRIGGER trg_so_after_update_audit
AFTER UPDATE ON SalesOrders
FOR EACH ROW
FOLLOWS trg_so_after_update
BEGIN
  IF OLD.status <> NEW.status THEN
    INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
    VALUES (
      'SalesOrders',
      NEW.so_number,
      'UPDATE',
      JSON_OBJECT('status', OLD.status, 'channel', OLD.channel),
      JSON_OBJECT('status', NEW.status, 'channel', NEW.channel),
      @current_user_id,
      COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
    );
  END IF;
END$$

DELIMITER ;

-- ----------------------------------------------------------------------------
-- 5. Stored Procedures: register_customer, place_customer_order, cancel_customer_order
-- ----------------------------------------------------------------------------
DROP PROCEDURE IF EXISTS register_customer;
DROP PROCEDURE IF EXISTS place_customer_order;
DROP PROCEDURE IF EXISTS cancel_customer_order;

DELIMITER $$

-- 5a. Atomically create Customers + Users ('customer', approved, active)
CREATE PROCEDURE register_customer(
  IN  p_full_name     VARCHAR(120),
  IN  p_username      VARCHAR(60),
  IN  p_email         VARCHAR(120),
  IN  p_phone         VARCHAR(30),
  IN  p_address       VARCHAR(255),
  IN  p_password_hash VARCHAR(255),
  OUT p_user_id       INT,
  OUT p_customer_id   INT
)
BEGIN
  DECLARE v_name VARCHAR(120);
  DECLARE v_user VARCHAR(60);
  DECLARE v_email VARCHAR(120);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  SET v_name = TRIM(COALESCE(p_full_name, ''));
  SET v_user = TRIM(COALESCE(p_username, ''));
  SET v_email = LOWER(TRIM(COALESCE(p_email, '')));

  IF v_name = '' OR v_user = '' OR v_email = '' OR COALESCE(p_password_hash, '') = '' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Full name, username, email, and password are required.';
  END IF;

  START TRANSACTION;

  -- Bind @current_username so Customers & Users insert triggers record the customer
  IF @current_username IS NULL THEN
    SET @current_username = v_user;
  END IF;

  IF EXISTS (SELECT 1 FROM Users WHERE LOWER(email) = v_email FOR UPDATE)
     OR EXISTS (SELECT 1 FROM Customers WHERE LOWER(email) = v_email FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'That email address is already registered.';
  END IF;

  IF EXISTS (SELECT 1 FROM Users WHERE username = v_user FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'That username is already taken.';
  END IF;

  INSERT INTO Customers (customer_name, contact_person, email, phone, address, is_active)
  VALUES (v_name, v_name, v_email, NULLIF(TRIM(COALESCE(p_phone, '')), ''), NULLIF(TRIM(COALESCE(p_address, '')), ''), 1);

  SET p_customer_id = LAST_INSERT_ID();

  INSERT INTO Users (
    username, email, password_hash, full_name, role,
    assigned_warehouse_id, customer_id, is_active, approval_status, requested_role
  )
  VALUES (
    v_user, v_email, p_password_hash, v_name, 'customer',
    NULL, p_customer_id, 1, 'approved', NULL
  );

  SET p_user_id = LAST_INSERT_ID();

  COMMIT;
END$$

-- 5b. Place online customer order: validates 1..100 qty & <= 20 lines, locks candidate
--     warehouse inventory in ascending warehouse_id order, picks ONE warehouse
--     that can fulfill the whole order, reads price from Products.selling_price,
--     and inserts as Draft (online). Stock is deducted at staff confirmation.
CREATE PROCEDURE place_customer_order(
  IN  p_customer_id INT,
  IN  p_user_id     INT,
  IN  p_items       JSON,
  OUT p_so_id       INT,
  OUT p_so_number   VARCHAR(30)
)
BEGIN
  DECLARE v_line_count INT DEFAULT 0;
  DECLARE v_distinct_count INT DEFAULT 0;
  DECLARE v_bad_prod INT DEFAULT NULL;
  DECLARE v_chosen_wh INT DEFAULT NULL;
  DECLARE v_short_name VARCHAR(150) DEFAULT NULL;
  DECLARE v_next_seq INT DEFAULT 1;
  DECLARE v_err VARCHAR(255);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_items IS NULL OR JSON_TYPE(p_items) <> 'ARRAY' OR JSON_LENGTH(p_items) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Your cart is empty. Add at least one item.';
  END IF;

  SET v_line_count = JSON_LENGTH(p_items);
  IF v_line_count > 20 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An order can contain at most 20 items.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
    WHERE jt.product_id IS NULL OR jt.qty IS NULL OR jt.qty < 1 OR jt.qty > 100
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Each item quantity must be between 1 and 100.';
  END IF;

  START TRANSACTION;

  IF NOT EXISTS (SELECT 1 FROM Customers WHERE customer_id = p_customer_id AND is_active = 1 FOR UPDATE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Customer account is invalid or inactive.';
  END IF;

  -- Aggregate duplicate product_id rows and re-validate per-product max 100
  IF EXISTS (
    SELECT jt.product_id
    FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
    GROUP BY jt.product_id
    HAVING SUM(jt.qty) > 100
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Each item quantity must be between 1 and 100.';
  END IF;

  SELECT jt.product_id INTO v_bad_prod
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id')) jt
  LEFT JOIN Products p ON p.product_id = jt.product_id AND p.is_active = 1
  WHERE p.product_id IS NULL
  LIMIT 1;

  IF v_bad_prod IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'One or more products are unavailable.';
  END IF;

  SELECT COUNT(DISTINCT jt.product_id) INTO v_distinct_count
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id')) jt;

  -- Deterministic ascending lock order on candidate Inventory rows prevents deadlocks
  PERFORM_LOCKS: BEGIN
    DECLARE v_done INT DEFAULT 0;
    DECLARE v_inv_id INT;
    DECLARE lock_cur CURSOR FOR
      SELECT i.inventory_id
      FROM Inventory i
      JOIN Warehouses w ON w.warehouse_id = i.warehouse_id AND w.is_active = 1
      JOIN (
        SELECT DISTINCT product_id
        FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id')) jt
      ) req ON req.product_id = i.product_id
      ORDER BY i.warehouse_id ASC, i.product_id ASC
      FOR UPDATE;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

    OPEN lock_cur;
    lock_loop: LOOP
      FETCH lock_cur INTO v_inv_id;
      IF v_done = 1 THEN
        LEAVE lock_loop;
      END IF;
    END LOOP;
    CLOSE lock_cur;
  END PERFORM_LOCKS;

  -- Pick the lowest warehouse_id that can fulfill every requested line item
  SELECT w.warehouse_id INTO v_chosen_wh
  FROM Warehouses w
  JOIN (
    SELECT jt.product_id, SUM(jt.qty) AS req_qty
    FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
    GROUP BY jt.product_id
  ) req ON 1 = 1
  LEFT JOIN Inventory i ON i.warehouse_id = w.warehouse_id AND i.product_id = req.product_id
  WHERE w.is_active = 1
  GROUP BY w.warehouse_id
  HAVING COUNT(DISTINCT CASE WHEN COALESCE(i.quantity_on_hand, 0) >= req.req_qty THEN req.product_id END) = v_distinct_count
  ORDER BY w.warehouse_id ASC
  LIMIT 1;

  IF v_chosen_wh IS NULL THEN
    -- Identify the first product with insufficient single-warehouse stock for a friendly message
    SELECT p.product_name INTO v_short_name
    FROM (
      SELECT jt.product_id, SUM(jt.qty) AS req_qty
      FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
      GROUP BY jt.product_id
    ) req
    JOIN Products p ON p.product_id = req.product_id
    LEFT JOIN (
      SELECT i.product_id, MAX(i.quantity_on_hand) AS max_wh_qty
      FROM Inventory i
      JOIN Warehouses w ON w.warehouse_id = i.warehouse_id AND w.is_active = 1
      GROUP BY i.product_id
    ) avail ON avail.product_id = req.product_id
    ORDER BY (COALESCE(avail.max_wh_qty, 0) < req.req_qty) DESC, p.product_id ASC
    LIMIT 1;

    SET v_err = CONCAT('Not enough stock available to fulfil ', COALESCE(v_short_name, 'your requested items'), '.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_err;
  END IF;

  SELECT COALESCE(MAX(so_id), 0) + 1 INTO v_next_seq FROM SalesOrders FOR UPDATE;
  SET p_so_number = CONCAT('SO-', YEAR(CURDATE()), '-', LPAD(v_next_seq, 4, '0'));

  INSERT INTO SalesOrders (so_number, customer_id, warehouse_id, order_date, status, channel, created_by, placed_by_user_id)
  VALUES (p_so_number, p_customer_id, v_chosen_wh, CURDATE(), 'Draft', 'online', p_user_id, p_user_id);

  SET p_so_id = LAST_INSERT_ID();

  -- Authoritative pricing always comes from Products.selling_price in DB
  INSERT INTO SalesOrderItems (so_id, product_id, quantity, unit_price)
  SELECT p_so_id, jt.product_id, SUM(jt.qty), p.selling_price
  FROM JSON_TABLE(p_items, '$[*]' COLUMNS (product_id INT PATH '$.product_id', qty INT PATH '$.qty')) jt
  JOIN Products p ON p.product_id = jt.product_id
  GROUP BY jt.product_id, p.selling_price;

  COMMIT;
END$$

-- 5c. Cancel customer order: only owner, only while status = 'Draft'
CREATE PROCEDURE cancel_customer_order(
  IN p_order_id    INT,
  IN p_customer_id INT
)
BEGIN
  DECLARE v_owner INT DEFAULT NULL;
  DECLARE v_status VARCHAR(20) DEFAULT NULL;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT customer_id, status INTO v_owner, v_status
  FROM SalesOrders
  WHERE so_id = p_order_id
  FOR UPDATE;

  IF v_owner IS NULL OR v_owner <> p_customer_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Order not found.';
  END IF;

  IF v_status <> 'Draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only orders awaiting confirmation can be cancelled.';
  END IF;

  -- Reuse existing SalesOrders update trigger validation & AuditLog trail atomically
  UPDATE SalesOrders
  SET status = 'Cancelled'
  WHERE so_id = p_order_id;

  COMMIT;
END$$

DELIMITER ;

-- ----------------------------------------------------------------------------
-- 6. Customer Views & Session Helper fn_current_customer_id()
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS fn_current_customer_id;
DELIMITER $$
CREATE FUNCTION fn_current_customer_id()
RETURNS INT
NO SQL
BEGIN
  RETURN @current_customer_id;
END$$
DELIMITER ;

-- Catalog view: hides cost_price, supplier, reorder_level, and per-warehouse quantities.
-- Shows exact stock count only up to 10; above 10 displays '10+'.
CREATE OR REPLACE VIEW v_shop_catalog AS
SELECT
  p.product_id AS id,
  p.sku,
  p.product_name AS name,
  c.category_name AS category,
  CAST(p.selling_price AS DECIMAL(12, 2)) AS selling_price,
  CASE
    WHEN COALESCE(SUM(CASE WHEN w.is_active = 1 THEN i.quantity_on_hand ELSE 0 END), 0) <= 0 THEN 'Out of stock'
    WHEN COALESCE(SUM(CASE WHEN w.is_active = 1 THEN i.quantity_on_hand ELSE 0 END), 0) <= p.reorder_level THEN 'Low stock'
    ELSE 'In stock'
  END AS availability,
  CASE
    WHEN COALESCE(SUM(CASE WHEN w.is_active = 1 THEN i.quantity_on_hand ELSE 0 END), 0) <= 10
      THEN CAST(COALESCE(SUM(CASE WHEN w.is_active = 1 THEN i.quantity_on_hand ELSE 0 END), 0) AS CHAR(10))
    ELSE '10+'
  END AS stock_display,
  CASE
    WHEN COALESCE(MAX(CASE WHEN w.is_active = 1 THEN i.quantity_on_hand ELSE 0 END), 0) > 0 THEN 1
    ELSE 0
  END AS in_stock
FROM Products p
JOIN Categories c ON c.category_id = p.category_id
LEFT JOIN Inventory i ON i.product_id = p.product_id
LEFT JOIN Warehouses w ON w.warehouse_id = i.warehouse_id
WHERE p.is_active = 1
GROUP BY p.product_id, p.sku, p.product_name, c.category_name, p.selling_price, p.reorder_level;

-- Customer-scoped orders view (no warehouse details exposed)
CREATE OR REPLACE VIEW v_customer_my_orders AS
SELECT
  so.so_id AS id,
  so.so_number AS no,
  so.customer_id,
  CAST(so.order_date AS CHAR(10)) AS order_date,
  so.status,
  so.channel,
  CAST(so.confirmed_at AS CHAR(19)) AS confirmed_at,
  CAST(so.created_at AS CHAR(19)) AS created_at,
  COALESCE(SUM(soi.quantity * soi.unit_price), 0.00) AS total_amount,
  COALESCE(SUM(soi.quantity), 0) AS total_units
FROM SalesOrders so
LEFT JOIN SalesOrderItems soi ON soi.so_id = so.so_id
WHERE so.customer_id = fn_current_customer_id()
GROUP BY so.so_id, so.so_number, so.customer_id, so.order_date, so.status, so.channel, so.confirmed_at, so.created_at;

CREATE OR REPLACE VIEW v_customer_my_order_items AS
SELECT
  soi.so_id,
  soi.product_id,
  p.sku,
  p.product_name AS name,
  soi.quantity AS qty,
  CAST(soi.unit_price AS DECIMAL(12, 2)) AS price,
  CAST(soi.quantity * soi.unit_price AS DECIMAL(12, 2)) AS line_total
FROM SalesOrderItems soi
JOIN SalesOrders so ON so.so_id = soi.so_id
JOIN Products p ON p.product_id = soi.product_id
WHERE so.customer_id = fn_current_customer_id();

-- ----------------------------------------------------------------------------
-- 7. Least-Privilege MySQL Role: role_customer
-- ----------------------------------------------------------------------------
CREATE ROLE IF NOT EXISTS 'role_customer';

GRANT SELECT ON stockroom_ims.v_shop_catalog TO 'role_customer';
GRANT SELECT ON stockroom_ims.v_customer_my_orders TO 'role_customer';
GRANT SELECT ON stockroom_ims.v_customer_my_order_items TO 'role_customer';
GRANT EXECUTE ON PROCEDURE stockroom_ims.register_customer TO 'role_customer';
GRANT EXECUTE ON PROCEDURE stockroom_ims.place_customer_order TO 'role_customer';
GRANT EXECUTE ON PROCEDURE stockroom_ims.cancel_customer_order TO 'role_customer';

-- ----------------------------------------------------------------------------
-- 8. Demo Customer Account (customer / Customer@123) linked to Karachi Hardware Mart
-- ----------------------------------------------------------------------------
SET @current_user_id = 1;
SET @current_username = 'seed';

INSERT INTO Users (
  username, email, password_hash, full_name, role,
  assigned_warehouse_id, customer_id, is_active, approval_status, requested_role
)
SELECT
  'customer',
  'imran@khm.pk',
  'pbkdf2:sha256:260000$b6c45863875e3448$0268bb6096e80bc21de55d46fd7d837f7d2379e4510a12588fdbd6b5f582cfa1',
  'Imran Raza',
  'customer',
  NULL,
  c.customer_id,
  1,
  'approved',
  NULL
FROM Customers c
WHERE c.email = 'imran@khm.pk'
ON DUPLICATE KEY UPDATE
  role = 'customer',
  customer_id = VALUES(customer_id),
  is_active = 1,
  approval_status = 'approved';
