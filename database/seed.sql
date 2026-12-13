-- ============================================================================
-- StockRoom Seed Data (Idempotent, resolves natural keys dynamically)
-- Demo users (all active, one per role) with PBKDF2-SHA256 hashes:
--   admin   / Admin@123   (admin, all warehouses)
--   manager / Manager@123 (manager, Karachi Main)
--   staff   / Staff@123   (warehouse_staff, Lahore)
--   viewer  / Viewer@123  (viewer, read-only)
-- ============================================================================

USE stockroom_ims;

SET @current_user_id = 1;
SET @current_username = 'seed';

-- Categories
INSERT INTO Categories (category_name, description) VALUES
  ('Hardware', 'Fasteners, bolts, hinges and structural fittings'),
  ('Electrical', 'Wiring, LED lighting, breakers and switchgear'),
  ('Plumbing', 'PVC pipes, valves and water fittings'),
  ('Safety', 'Personal protective equipment and site gear'),
  ('Tools', 'Power tool accessories and hand tools')
ON DUPLICATE KEY UPDATE description = VALUES(description);

-- Warehouses
INSERT INTO Warehouses (warehouse_name, city, address) VALUES
  ('Karachi Main', 'Karachi', 'Plot 14, SITE Industrial Area, Karachi'),
  ('Lahore', 'Lahore', 'Block C, Sundar Industrial Estate, Lahore'),
  ('Islamabad', 'Islamabad', 'Sector I-9/3 Industrial Area, Islamabad')
ON DUPLICATE KEY UPDATE city = VALUES(city), address = VALUES(address);

-- Suppliers
INSERT INTO Suppliers (supplier_name, contact_person, email, phone, address) VALUES
  ('Al-Noor Traders', 'Tariq Mahmood', 'sales@alnoortraders.pk', '+92-21-32561001', 'Jodia Bazaar, Karachi'),
  ('Metro Supplies', 'Faisal Iqbal', 'orders@metrosupplies.pk', '+92-42-35884412', 'Brandreth Road, Lahore'),
  ('Lahore Wire Works', 'Kamran Siddiqui', 'kamran@lahorewire.pk', '+92-42-37509188', 'Kot Lakhpat, Lahore'),
  ('Indus Safety Corp', 'Nadia Farooq', 'supply@indussafety.pk', '+92-21-35067721', 'Korangi Industrial Area, Karachi')
ON DUPLICATE KEY UPDATE contact_person = VALUES(contact_person);

-- Customers
INSERT INTO Customers (customer_name, contact_person, email, phone, address) VALUES
  ('Metro Builders', 'Hamza Qureshi', 'procurement@metrobuilders.pk', '+92-42-36369900', 'Gulberg III, Lahore'),
  ('Karachi Hardware Mart', 'Imran Raza', 'imran@khm.pk', '+92-21-32418822', 'Bohrapir, Karachi'),
  ('Zeeshan Traders', 'Zeeshan Ali', 'zeeshan@zeeshantraders.pk', '+92-51-4432110', 'Blue Area, Islamabad'),
  ('Clifton Engineering', 'Sanaullah Khan', 'eng@cliftoneng.pk', '+92-21-35834410', 'Clifton Block 5, Karachi')
ON DUPLICATE KEY UPDATE contact_person = VALUES(contact_person);

-- Users (PBKDF2-SHA256 260,000 iterations)
INSERT INTO Users (username, email, password_hash, full_name, role, assigned_warehouse_id, is_active) VALUES
  ('admin',   'salman@stockroom.pk', 'pbkdf2:sha256:260000$8c6976e5b5410415$3fb23c81409761536ab1ddf10f772e73c6b51c492a474ea425ed90657a3d3575', 'Salman Hassan', 'admin',           NULL, 1),
  ('manager', 'ayesha@stockroom.pk', 'pbkdf2:sha256:260000$6ee4a469cd4e9105$8f72a6a66928f65643f72f82059141e8d11f60d6ba569a09a264a2fdf17da53d', 'Ayesha Khan',   'manager',         (SELECT warehouse_id FROM Warehouses WHERE warehouse_name='Karachi Main'), 1),
  ('staff',   'bilal@stockroom.pk',  'pbkdf2:sha256:260000$1562206543da7641$907134e659e572ea747dd4da2f1a5bb76e4da680cb33ebc36a32af7b6c0ba8a8', 'Bilal Ahmed',   'warehouse_staff', (SELECT warehouse_id FROM Warehouses WHERE warehouse_name='Lahore'),       1),
  ('viewer',  'sara@stockroom.pk',   'pbkdf2:sha256:260000$d35ca5051b82ffc3$ac7940a6c2f31b1e0a3f116c45e126befc4b71590afd8c811acffa54d8d5392d', 'Sara Malik',    'viewer',          NULL, 1)
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), role = VALUES(role), is_active = VALUES(is_active);

-- Resolve natural-key IDs
SET @wh_khi = (SELECT warehouse_id FROM Warehouses WHERE warehouse_name='Karachi Main');
SET @wh_lhr = (SELECT warehouse_id FROM Warehouses WHERE warehouse_name='Lahore');
SET @wh_isb = (SELECT warehouse_id FROM Warehouses WHERE warehouse_name='Islamabad');

SET @u_mgr = (SELECT user_id FROM Users WHERE username='manager');
SET @u_stf = (SELECT user_id FROM Users WHERE username='staff');

-- Products
INSERT INTO Products (sku, product_name, category_id, supplier_id, cost_price, selling_price, reorder_level) VALUES
  ('SKU-1001', 'Steel Bolt M8',   (SELECT category_id FROM Categories WHERE category_name='Hardware'),   (SELECT supplier_id FROM Suppliers WHERE supplier_name='Al-Noor Traders'),   30.00,   45.00, 50),
  ('SKU-1002', 'Copper Wire 2mm', (SELECT category_id FROM Categories WHERE category_name='Electrical'), (SELECT supplier_id FROM Suppliers WHERE supplier_name='Lahore Wire Works'), 240.00,  320.00, 40),
  ('SKU-1003', 'LED Panel 40W',   (SELECT category_id FROM Categories WHERE category_name='Electrical'), (SELECT supplier_id FROM Suppliers WHERE supplier_name='Metro Supplies'),   1100.00, 1450.00, 30),
  ('SKU-1004', 'PVC Pipe 1in',    (SELECT category_id FROM Categories WHERE category_name='Plumbing'),   (SELECT supplier_id FROM Suppliers WHERE supplier_name='Al-Noor Traders'),  150.00,  210.00, 25),
  ('SKU-1005', 'Safety Gloves',   (SELECT category_id FROM Categories WHERE category_name='Safety'),     (SELECT supplier_id FROM Suppliers WHERE supplier_name='Indus Safety Corp'),120.00,  180.00, 60),
  ('SKU-1006', 'Drill Bit Set',   (SELECT category_id FROM Categories WHERE category_name='Tools'),      (SELECT supplier_id FROM Suppliers WHERE supplier_name='Metro Supplies'),    700.00,  950.00, 20),
  ('SKU-1007', 'MCB Breaker 32A', (SELECT category_id FROM Categories WHERE category_name='Electrical'), (SELECT supplier_id FROM Suppliers WHERE supplier_name='Lahore Wire Works'), 480.00,  650.00, 25),
  ('SKU-1008', 'Safety Helmet',   (SELECT category_id FROM Categories WHERE category_name='Safety'),     (SELECT supplier_id FROM Suppliers WHERE supplier_name='Indus Safety Corp'),520.00,  750.00, 30)
ON DUPLICATE KEY UPDATE product_name = VALUES(product_name);

SET @p1 = (SELECT product_id FROM Products WHERE sku='SKU-1001');
SET @p2 = (SELECT product_id FROM Products WHERE sku='SKU-1002');
SET @p3 = (SELECT product_id FROM Products WHERE sku='SKU-1003');
SET @p4 = (SELECT product_id FROM Products WHERE sku='SKU-1004');
SET @p5 = (SELECT product_id FROM Products WHERE sku='SKU-1005');
SET @p6 = (SELECT product_id FROM Products WHERE sku='SKU-1006');
SET @p7 = (SELECT product_id FROM Products WHERE sku='SKU-1007');
SET @p8 = (SELECT product_id FROM Products WHERE sku='SKU-1008');

-- Inventory across the 3 warehouses
INSERT INTO Inventory (product_id, warehouse_id, quantity_on_hand) VALUES
  (@p1, @wh_khi, 70), (@p1, @wh_lhr, 30), (@p1, @wh_isb, 20),
  (@p2, @wh_khi, 10), (@p2, @wh_lhr,  5), (@p2, @wh_isb,  3),
  (@p3, @wh_khi, 40), (@p3, @wh_lhr, 25), (@p3, @wh_isb, 10),
  (@p4, @wh_khi,  4), (@p4, @wh_lhr,  3), (@p4, @wh_isb,  1),
  (@p5, @wh_khi,100), (@p5, @wh_lhr, 60), (@p5, @wh_isb, 40),
  (@p6, @wh_khi, 14), (@p6, @wh_lhr, 12), (@p6, @wh_isb,  8),
  (@p7, @wh_khi, 55), (@p7, @wh_lhr, 35), (@p7, @wh_isb, 18),
  (@p8, @wh_khi, 45), (@p8, @wh_lhr, 22), (@p8, @wh_isb, 15)
ON DUPLICATE KEY UPDATE quantity_on_hand = VALUES(quantity_on_hand);

-- Purchase Orders
INSERT IGNORE INTO PurchaseOrders (po_number, supplier_id, warehouse_id, order_date, status, created_by, received_at) VALUES
  ('PO-2026-0001', (SELECT supplier_id FROM Suppliers WHERE supplier_name='Al-Noor Traders'),   @wh_khi, DATE_SUB(CURDATE(), INTERVAL 14 DAY), 'Received', @u_mgr, DATE_SUB(NOW(), INTERVAL 12 DAY)),
  ('PO-2026-0002', (SELECT supplier_id FROM Suppliers WHERE supplier_name='Metro Supplies'),    @wh_lhr, DATE_SUB(CURDATE(), INTERVAL 10 DAY), 'Received', @u_mgr, DATE_SUB(NOW(), INTERVAL 8 DAY)),
  ('PO-2026-0003', (SELECT supplier_id FROM Suppliers WHERE supplier_name='Lahore Wire Works'), @wh_khi, DATE_SUB(CURDATE(), INTERVAL 2 DAY),  'Pending',  @u_mgr, NULL);

INSERT IGNORE INTO PurchaseOrderItems (po_id, product_id, quantity, unit_cost) VALUES
  ((SELECT po_id FROM PurchaseOrders WHERE po_number='PO-2026-0001'), @p1, 100,  30.00),
  ((SELECT po_id FROM PurchaseOrders WHERE po_number='PO-2026-0001'), @p4,  50, 150.00),
  ((SELECT po_id FROM PurchaseOrders WHERE po_number='PO-2026-0002'), @p5, 200, 120.00),
  ((SELECT po_id FROM PurchaseOrders WHERE po_number='PO-2026-0003'), @p2, 100, 240.00);

-- Sales Orders
SET @c1 = (SELECT customer_id FROM Customers WHERE customer_name='Metro Builders');
SET @c2 = (SELECT customer_id FROM Customers WHERE customer_name='Karachi Hardware Mart');
SET @c3 = (SELECT customer_id FROM Customers WHERE customer_name='Zeeshan Traders');
SET @c4 = (SELECT customer_id FROM Customers WHERE customer_name='Clifton Engineering');

INSERT IGNORE INTO SalesOrders (so_number, customer_id, warehouse_id, order_date, status, created_by, confirmed_at) VALUES
  ('SO-2026-0001', @c1, @wh_lhr, DATE_SUB(CURDATE(), INTERVAL 150 DAY), 'Confirmed', @u_mgr, DATE_SUB(NOW(), INTERVAL 150 DAY)),
  ('SO-2026-0002', @c2, @wh_khi, DATE_SUB(CURDATE(), INTERVAL 120 DAY), 'Confirmed', @u_mgr, DATE_SUB(NOW(), INTERVAL 120 DAY)),
  ('SO-2026-0003', @c3, @wh_isb, DATE_SUB(CURDATE(), INTERVAL 90 DAY),  'Confirmed', @u_mgr, DATE_SUB(NOW(), INTERVAL 90 DAY)),
  ('SO-2026-0004', @c4, @wh_khi, DATE_SUB(CURDATE(), INTERVAL 60 DAY),  'Confirmed', @u_mgr, DATE_SUB(NOW(), INTERVAL 60 DAY)),
  ('SO-2026-0005', @c1, @wh_lhr, DATE_SUB(CURDATE(), INTERVAL 30 DAY),  'Confirmed', @u_stf, DATE_SUB(NOW(), INTERVAL 30 DAY)),
  ('SO-2026-0006', @c2, @wh_khi, DATE_SUB(CURDATE(), INTERVAL 5 DAY),   'Confirmed', @u_mgr, DATE_SUB(NOW(), INTERVAL 5 DAY)),
  ('SO-2026-0007', @c1, @wh_lhr, DATE_SUB(CURDATE(), INTERVAL 2 DAY),   'Draft',     @u_stf, NULL),
  ('SO-2026-0008', @c3, @wh_isb, CURDATE(),                              'Draft',     @u_mgr, NULL);

INSERT IGNORE INTO SalesOrderItems (so_id, product_id, quantity, unit_price) VALUES
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0001'), @p3, 120, 1450.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0001'), @p5, 250,  180.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0002'), @p1, 400,   45.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0002'), @p6,  45,  950.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0003'), @p2,  80,  320.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0003'), @p7,  60,  650.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0004'), @p3, 160, 1450.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0004'), @p8,  70,  750.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0005'), @p5, 320,  180.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0005'), @p3, 110, 1450.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0006'), @p6,  35,  950.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0006'), @p1, 220,   45.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0007'), @p3,  10, 1450.00),
  ((SELECT so_id FROM SalesOrders WHERE so_number='SO-2026-0008'), @p1, 500,   45.00);

-- Sample historical StockMovements (inserted only if StockMovements is currently empty)
INSERT INTO StockMovements (product_id, warehouse_id, movement_type, quantity_change, reference_type, reference_id, reason, created_by, created_at)
SELECT * FROM (
  SELECT @p1, @wh_khi, 'PO_RECEIPT',   100, 'PurchaseOrder', 1,    'Received PO-2026-0001', @u_mgr, DATE_SUB(NOW(), INTERVAL 12 DAY)
  UNION ALL SELECT @p5, @wh_lhr, 'PO_RECEIPT',   200, 'PurchaseOrder', 2,    'Received PO-2026-0002', @u_mgr, DATE_SUB(NOW(), INTERVAL 8 DAY)
  UNION ALL SELECT @p6, @wh_khi, 'SALE',         -35, 'SalesOrder',    6,    'Confirmed SO-2026-0006',@u_mgr, DATE_SUB(NOW(), INTERVAL 5 DAY)
  UNION ALL SELECT @p2, @wh_khi, 'TRANSFER_OUT', -20, 'Transfer',      NULL, 'To Lahore',             @u_stf, DATE_SUB(NOW(), INTERVAL 3 DAY)
  UNION ALL SELECT @p2, @wh_lhr, 'TRANSFER_IN',   20, 'Transfer',      NULL, 'From Karachi Main',     @u_stf, DATE_SUB(NOW(), INTERVAL 3 DAY)
  UNION ALL SELECT @p5, @wh_isb, 'ADJUSTMENT',    -3, 'Adjustment',    NULL, 'Damaged',               @u_stf, DATE_SUB(NOW(), INTERVAL 1 DAY)
) AS seed_moves
WHERE NOT EXISTS (SELECT 1 FROM StockMovements LIMIT 1);
