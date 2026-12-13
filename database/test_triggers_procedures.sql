-- ============================================================================
-- Automated Verification Script for Triggers & Stored Procedures
-- Resolves product/warehouse IDs dynamically and leaves net stock clean.
-- ============================================================================

USE stockroom_ims;

SET @current_user_id = 1;
SET @current_username = 'admin';
SET @p1 = (SELECT product_id FROM Products WHERE sku = 'SKU-1001' LIMIT 1);
SET @wh1 = (SELECT warehouse_id FROM Warehouses WHERE warehouse_name = 'Karachi Main' LIMIT 1);
SET @wh2 = (SELECT warehouse_id FROM Warehouses WHERE warehouse_name = 'Lahore' LIMIT 1);
SET @sup1 = (SELECT supplier_id FROM Suppliers ORDER BY supplier_id LIMIT 1);
SET @cust1 = (SELECT customer_id FROM Customers ORDER BY customer_id LIMIT 1);

-- Test 1: Create & Receive a Purchase Order -> stock increases + PO_RECEIPT logged
CALL create_purchase_order(@sup1, @wh1, JSON_ARRAY(JSON_OBJECT('product_id', @p1, 'qty', 10)), 1, @test_po_id, @test_po_no);
SELECT @test_po_id AS created_po_id, @test_po_no AS created_po_no;

SELECT quantity_on_hand INTO @before_qty FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh1;
CALL receive_purchase_order(@test_po_id);
SELECT quantity_on_hand INTO @after_qty FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh1;
SELECT @before_qty AS before_po, @after_qty AS after_po, (@after_qty - @before_qty) AS delta_expected_10;

-- Test 2: Transfer Stock (Karachi Main -> Lahore, qty 5)
SELECT quantity_on_hand INTO @wh2_before FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh2;
CALL transfer_stock(@p1, @wh1, @wh2, 5, 1);
SELECT quantity_on_hand INTO @wh1_after_tr FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh1;
SELECT quantity_on_hand INTO @wh2_after_tr FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh2;
SELECT @wh1_after_tr AS wh1_after_transfer, @wh2_before AS wh2_before, @wh2_after_tr AS wh2_after_transfer;

-- Test 3: Adjust Stock (+2 and then -2 to restore)
CALL adjust_stock(@p1, @wh1, 2, 'Verification count +2', 1);
CALL adjust_stock(@p1, @wh1, -2, 'Verification count -2', 1);

-- Test 4: Create, Confirm, then Cancel a Sales Order -> deducts and restores stock
CALL create_sales_order(@cust1, @wh1, JSON_ARRAY(JSON_OBJECT('product_id', @p1, 'qty', 3)), 1, @test_so_id, @test_so_no);
CALL confirm_sales_order(@test_so_id);
SELECT quantity_on_hand AS after_so_confirm FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh1;
CALL cancel_order('sales', @test_so_id);
SELECT quantity_on_hand AS after_so_cancel_restored FROM Inventory WHERE product_id = @p1 AND warehouse_id = @wh1;

-- Test 5: Reorder list procedure
CALL generate_reorder_list(NULL);

-- Verify AuditLog & StockMovements captured @current_username
SELECT audit_id, table_name, record_id, action, changed_by_username, changed_at
FROM AuditLog
ORDER BY audit_id DESC
LIMIT 5;

SELECT movement_id, movement_type, quantity_change, reason, created_at
FROM StockMovements
ORDER BY movement_id DESC
LIMIT 6;
