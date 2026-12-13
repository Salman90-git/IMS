# StockRoom — Normalization & Relational Design (1NF → BCNF)

All 15 tables in StockRoom are designed to satisfy **Third Normal Form (3NF)** and **Boyce-Codd Normal Form (BCNF)**, with deliberate, documented historical-snapshot and audit exceptions where immutability is required.

---

## 1. Normal Form Verification

### First Normal Form (1NF) — Atomic Attributes, No Repeating Groups
- Every table has an explicit surrogate integer primary key (`*_id`) and scalar columns (`sku`, `email`, `status`, `quantity_on_hand`).
- Order line items are never stored as delimited lists inside `PurchaseOrders` or `SalesOrders`; they are separated into `PurchaseOrderItems` and `SalesOrderItems` (one row per `(order_id, product_id)`).
- *Note on JSON in `AuditLog`:* `old_values` and `new_values` use MySQL `JSON` strictly as an unstructured archival diff payload for schema-independent logging, not for relational querying or transactional business rules.

### Second Normal Form (2NF) — No Partial Key Dependencies
- Tables with single-column surrogate keys trivially eliminate partial dependencies.
- Natural composite candidate keys—`Inventory(product_id, warehouse_id)`, `PurchaseOrderItems(po_id, product_id)`, `SalesOrderItems(so_id, product_id)`, and `DailyLowStockSnapshots(snapshot_date, warehouse_id)`—store attributes (`quantity_on_hand`, `quantity`, `unit_price`, `open_alert_count`) that depend on the **entire** composite key, not on `product_id` or `warehouse_id` alone.

### Third Normal Form (3NF) — No Transitive Dependencies
- **`Products`:** `category_id` and `supplier_id` reference `Categories` and `Suppliers` via foreign keys; `category_name` and `supplier_name` are never duplicated in `Products`.
- **`Inventory`:** Stores only `quantity_on_hand`; product `cost_price`, `selling_price`, and `reorder_level` remain in `Products`, while `warehouse_name` and `city` stay in `Warehouses`.
- **`Users` (after migrations `002` & `003`):**
  - Staff warehouse scope stores only `assigned_warehouse_id` FK (`Warehouses`).
  - Customer accounts store only `customer_id` FK (`Customers`); customer contact fields (`customer_name`, `phone`, `address`) live solely in `Customers` (no duplicate email/address sync anomalies—though `Users.email` exists for login credentials and `Customers.email` is kept in sync at `register_customer`, both uniquely keyed).
  - Registration review stores `reviewed_by` FK (`Users.user_id`) rather than the reviewer's username or full name.
- **`SalesOrders` (after migration `003`):** Stores `customer_id` FK, `warehouse_id` FK, `created_by` FK, `placed_by_user_id` FK, and scalar `channel` (`'staff'` | `'online'`), avoiding transitive customer name/address duplication.
- **`DailyLowStockSnapshots` (`001`):** Stores `warehouse_id` FK rather than warehouse name/city, referencing `Warehouses(warehouse_id)`.

### Boyce-Codd Normal Form (BCNF) — Every Determinant Is a Candidate Key
- **`Customers` (`003` fix):** Originally `uq_customers_name` assumed `customer_name` was a candidate key; migration `003` replaced that flawed constraint with `UNIQUE (email)` (`uq_customers_email`), matching real-world uniqueness so two distinct customers with identical names do not collide.
- All remaining non-trivial functional dependencies in all 15 tables have a superkey on the left-hand side (`*_id`, `sku`, `username`, `email`, `po_number`, `so_number`, `(product_id, warehouse_id)`, `(snapshot_date, warehouse_id)`).

---

## 2. Intentional Historical Snapshots (Not Denormalization Bugs)
1. **`PurchaseOrderItems.unit_cost` and `SalesOrderItems.unit_price`:** Copied from `Products` at order creation so later price updates in `Products` never retroactively rewrite past invoices or revenue reports.
2. **`Alerts.current_quantity` and `Alerts.reorder_level`:** Captured at alert creation/update time so staff can inspect the threshold condition that originally triggered the alert.
3. **`DailyLowStockSnapshots.open_alert_count`:** Stores daily historical point-in-time alert counts before `evt_daily_low_stock_cleanup` purges old `RESOLVED` alerts (>90 days).
4. **`AuditLog` (`changed_by_username`, JSON payloads):** Captures the exact historical state and username at change time, intentionally decoupling audit logs from `ON UPDATE/DELETE` cascades.
