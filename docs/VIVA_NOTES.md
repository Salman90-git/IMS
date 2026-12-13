# StockRoom — ADBMS Viva Defense Notes

**Author:** Salman Hassan (Computer Science Undergraduate, Karachi)  
**Project:** StockRoom Inventory & Warehouse Management System  
**Stack:** MySQL 8.0 (InnoDB) · Python Flask 3.x (`mysql-connector-python` pool) · React 18 + Vite 5

---

## 1. Architecture Diagram (Database-First Design)

```text
+-----------------------------------------------------------------------+
| Presentation Tier (frontend/ - React 18 + Vite 5, localhost:5173)     |
|  - 5-Card Accessible Role Picker (/login) + Staff/Customer (/register)|
|  - Staff Workspace (Admin / Manager / Warehouse Staff / Viewer)       |
|  - Customer Lite Storefront (/shop, /shop/cart, /shop/orders)         |
|  - Sends HttpOnly session cookie + X-CSRF-Token via /api Vite proxy   |
+-----------------------------------+-----------------------------------+
                                    | HTTPS/HTTP JSON (/api/*)
                                    v
+-----------------------------------------------------------------------+
| Application Tier (app/ - Flask 3.x JSON API, 127.0.0.1:5000)          |
|  - Auth & RBAC: PBKDF2-SHA256, role_required(), Flask-Limiter, CSRF   |
|  - Connects using ONE pooled limited MySQL user: `stockroom_app`      |
|  - Before every query/proc, injects MySQL connection session vars:    |
|      @current_user_id, @current_username,                             |
|      @current_warehouse_id, @current_customer_id                      |
|  - Calls Stored Procedures (call_proc) & maps DB errors via           |
|    friendly_db_error() (1644, 1062, 1451, 1452, 3819, 1213, 1205...)  |
|  - NEVER computes stock balances or overrides business rules in Python|
+-----------------------------------+-----------------------------------+
                                    | MySQL Protocol (127.0.0.1:3306)
                                    v
+-----------------------------------------------------------------------+
| Data & Integrity Tier (database/ - MySQL 8.0 InnoDB `stockroom_ims`)  |
|  - 15 InnoDB Tables (PK, FK, UNIQUE, CHECK, NOT NULL)                 |
|  - 22 Triggers (validation, stock ledger, auto-alerts, JSON AuditLog) |
|  - 14 ACID Stored Procedures (START TRANSACTION + FOR UPDATE)         |
|  - 16 Views + 3 Functions + 1 Scheduled Event + AuditLog Partitioning |
+-----------------------------------------------------------------------+
```

> **Why retire legacy Jinja pages?** Maintaining both server-rendered Jinja routes and a React SPA duplicates authentication/CSRF paths and business queries. Retiring them leaves one clean JSON `/api/*` contract.

---

## 2. Complete Inventory of Database Objects (And Why Each Exists)

### Core Schema (`database/schema.sql` — 14 Tables) + `DailyLowStockSnapshots` (`001`)
1. `Categories` — Product taxonomy with unique `category_name` to prevent duplicate categories.
2. `Suppliers` — Vendor master records linked to products and purchase orders.
3. `Warehouses` — Physical storage sites (`Karachi Main`, `Lahore`, `Islamabad`) used for multi-warehouse stock and staff scoping.
4. `Users` — Application accounts (`admin`, `manager`, `warehouse_staff`, `viewer`, `customer`), PBKDF2 hashes, approval workflow metadata, `assigned_warehouse_id`, and `customer_id`.
5. `Products` — Catalog master with unique `sku`, `cost_price`, `selling_price`, and `reorder_level`, guarded by `CHECK` constraints (`selling_price >= cost_price`).
6. `Inventory` — Per-product, per-warehouse stock with `UNIQUE(product_id, warehouse_id)` and `CHECK (quantity_on_hand >= 0)`.
7. `Customers` — Buyer records with lowercased unique `email` (`uq_customers_email` in `003`), supporting both B2B/staff sales and Customer Lite online sign-ups.
8. `PurchaseOrders` — Inbound procurement headers (`Pending` → `Received` / `Cancelled`).
9. `PurchaseOrderItems` — Normalized line items per purchase order (`UNIQUE(po_id, product_id)`, positive qty/cost checks).
10. `SalesOrders` — Outbound order headers (`Draft` → `Confirmed` / `Cancelled`) plus `channel` (`staff` | `online`) and `placed_by_user_id`.
11. `SalesOrderItems` — Normalized line items per sales order storing point-in-time `unit_price`.
12. `StockMovements` — Append-only inventory ledger (`PO_RECEIPT`, `SALE`, `SALE_CANCELLED`, `TRANSFER_OUT`, `TRANSFER_IN`, `ADJUSTMENT`).
13. `Alerts` — Stateful `OPEN` / `RESOLVED` low-stock notifications managed automatically by triggers.
14. `AuditLog` — Tamper-evident JSON before/after audit trail (unconstrained by FKs so logs survive deletions and support range partitioning).
15. `DailyLowStockSnapshots` (`001`) — Daily historical rollup of open alerts per warehouse populated by the scheduled MySQL Event.

---

### Triggers (22 Total)

#### `database/triggers.sql` (13)
| Trigger | Why It Exists |
|---|---|
| `trg_products_before_insert` | Blocks invalid negative prices/reorder levels or `selling_price < cost_price` via `SIGNAL 45000` with human-readable error text. |
| `trg_products_before_update` | Re-enforces product pricing and reorder invariants on every `UPDATE`. |
| `trg_products_after_insert` | Writes `INSERT` JSON snapshot to `AuditLog` attributed to `@current_user_id` / `@current_username`. |
| `trg_products_after_update` | Records field-level before/after JSON values when a product changes. |
| `trg_products_after_delete` | Preserves deleted product details in `AuditLog` even after row removal. |
| `trg_inventory_before_update` | Last-line defense preventing negative `quantity_on_hand` (`SIGNAL 45000`) regardless of which SQL client runs the update. |
| `trg_inventory_after_insert` | Audits initial warehouse stock creation and opens a low-stock `Alerts` row if initial stock ≤ `reorder_level`. |
| `trg_inventory_after_update` | Audits stock changes and automatically opens (`OPEN`) or resolves (`RESOLVED`) `Alerts` as stock crosses `reorder_level`. |
| `trg_inventory_after_delete` | Audits `Inventory` row deletions in `AuditLog`. |
| `trg_po_before_update` | Enforces valid PO state transitions (forbids altering already-`Received` or `Cancelled` POs). |
| `trg_po_after_update` | When a PO moves `Pending` → `Received`, upserts `Inventory` quantities and writes `PO_RECEIPT` ledger rows to `StockMovements`. |
| `trg_so_before_update` | Blocks invalid SO transitions and verifies sufficient `Inventory` for every line item before allowing `Draft` → `Confirmed`. |
| `trg_so_after_update` | Deducts `Inventory` + logs `SALE` on `Draft` → `Confirmed`, and restores `Inventory` + logs `SALE_CANCELLED` on `Confirmed` → `Cancelled`. |

#### `database/migrations/002_user_approval.sql` (2)
| Trigger | Why It Exists |
|---|---|
| `trg_users_after_insert` | Audits new user registrations and admin creations while intentionally excluding `password_hash` from JSON logs. |
| `trg_users_after_update` | Audits approvals, rejections, role/warehouse assignments, and active toggles without leaking `password_hash`. |

#### `database/migrations/003_customer_portal.sql` & `005_safe_admin_onboarding.sql` (7 Triggers)
| Trigger | Why It Exists |
|---|---|
| `trg_users_before_insert` | Enforces the invariant `role = 'customer' ↔ customer_id IS NOT NULL` at insert time (since MySQL forbids `CHECK` on FK columns). |
| `trg_users_before_update` | Re-enforces `role = 'customer' ↔ customer_id IS NOT NULL` AND (`005`) blocks deactivating, demoting, or un-approving the last active approved admin (`SIGNAL 45000`). |
| `trg_users_before_delete` (`005`) | Blocks deleting the last active approved admin even via direct SQL (`SIGNAL 45000`). |
| `trg_customers_after_insert` | Audits self sign-ups and staff customer creations in `AuditLog`. |
| `trg_customers_after_update` | Audits customer profile updates (name, phone, address, email, active flag) with before/after JSON. |
| `trg_so_after_insert` | Records `INSERT` metadata (`so_number`, `channel`, `customer_id`, `status`) into `AuditLog` when online or staff orders are placed. |
| `trg_so_after_update_audit` | Records `SalesOrders` status transitions (`Draft` → `Confirmed`/`Cancelled`) into `AuditLog` attributed to the acting user. |

---

### Stored Procedures (14 Total)

#### `database/procedures.sql` (8)
| Procedure | Why It Exists |
|---|---|
| `create_purchase_order` | Atomically creates a `PurchaseOrders` header and parses JSON line items via `JSON_TABLE()` using current product cost. |
| `receive_purchase_order` | Locks the PO row (`FOR UPDATE`) and sets status to `Received`, firing PO triggers inside one ACID transaction. |
| `create_sales_order` | Atomically creates a `Draft` staff `SalesOrders` header + items from JSON using authoritative `Products.selling_price`. |
| `confirm_sales_order` | Locks the SO header and warehouse `Inventory` rows (`FOR UPDATE`) before marking `Confirmed` so concurrent requests cannot oversell. |
| `cancel_order` | Cancels a `PurchaseOrder` (`Pending`) or `SalesOrder` (`Draft`/`Confirmed`) safely inside a locked transaction. |
| `transfer_stock` | Moves stock between warehouses while locking source and destination rows in **ascending `warehouse_id` order** to prevent deadlocks. |
| `adjust_stock` | Applies a signed inventory correction with reason validation (`quantity_on_hand + change >= 0`) and writes an `ADJUSTMENT` movement. |
| `generate_reorder_list` | Computes shortage and suggested reorder quantities (`2 * reorder_level - quantity`) per warehouse for restocking. |

#### `database/migrations/002_user_approval.sql` (2)
| Procedure | Why It Exists |
|---|---|
| `approve_user` | Locks a `pending` staff registration row (`FOR UPDATE`), sets final role/warehouse/`is_active=1`, and audits the approval. |
| `reject_user` | Locks a `pending` registration row (`FOR UPDATE`), records `rejection_reason` + reviewer metadata, and keeps `is_active=0`. |

#### `database/migrations/003_customer_portal.sql` & `005_safe_admin_onboarding.sql` (4 Procedures)
| Procedure | Why It Exists |
|---|---|
| `register_customer` | Creates the `Customers` row and linked `Users` (`customer`, `approved`, `is_active=1`) in one ACID transaction with friendly duplicate checks. |
| `place_customer_order` | Validates 1–20 lines and qty 1–100, reads authoritative `Products.selling_price`, locks warehouses in ascending `warehouse_id` order to select one fulfillable warehouse, and inserts a `Draft` (`channel='online'`) order. |
| `cancel_customer_order` | Locks the order row and lets only the owning customer cancel while status is still `Draft`. |
| `setup_first_admin` (`005`) | Uses `GET_LOCK` + `START TRANSACTION` + `FOR UPDATE` to create the initial approved active admin only while zero active approved admins exist. |

---

### Views, Functions, Event & Migrations

#### Views (16 Total)
- **Operational & Staff Reporting (`database/views.sql` — 9):**
  - `current_stock_summary`: Flattens product + warehouse stock status (`OUT_OF_STOCK`, `LOW_STOCK`, `IN_STOCK`).
  - `low_stock_items`: Lists active product-warehouse pairs currently at or below `reorder_level`.
  - `stock_valuation`: Aggregates units, inventory cost value, and retail value per category.
  - `top_selling_products`: Ranks products by confirmed sold units and revenue.
  - `supplier_performance`: Summarizes active SKUs and received PO volume per supplier.
  - `monthly_sales_report`: Groups confirmed sales order counts and revenue by `YYYY-MM`.
  - `stock_movement_history`: Joins `StockMovements` with product, warehouse, and actor username for the ledger feed.
  - `v_staff_my_stock`: Scopes `current_stock_summary` to `@current_warehouse_id` via `fn_current_warehouse_id()`.
  - `v_staff_my_movements`: Scopes `stock_movement_history` to `@current_warehouse_id` via `fn_current_warehouse_id()`.
- **ADBMS Analytical Views (`001_adbms_enhancements.sql` — 4):**
  - `v_product_valuation_fn`: Demonstrates calling stored function `fn_stock_value(product_id)` directly inside a reporting view.
  - `v_warehouse_product_rank`: Uses `RANK() OVER (PARTITION BY warehouse_name ...)` and running `SUM() OVER` stock valuation.
  - `v_monthly_sales_rollup`: Uses CTE + `GROUP BY sales_year, sales_month WITH ROLLUP` for yearly subtotals and grand totals.
  - `v_product_abc_analysis`: Uses multi-stage CTEs + cumulative revenue `SUM() OVER` to classify products into Pareto tiers (`A`, `B`, `C`).
- **Customer Portal Views (`003_customer_portal.sql` — 3):**
  - `v_shop_catalog`: Exposes only active products (`id, sku, name, category, selling_price`) plus safe availability labels and capped display counts (`"10+"`), hiding cost price, suppliers, and per-warehouse counts.
  - `v_customer_my_orders`: Returns only orders where `customer_id = fn_current_customer_id()` (returns 0 rows if unset).
  - `v_customer_my_order_items`: Returns line items scoped to `fn_current_customer_id()`.

#### Stored Functions (3 Total)
1. `fn_current_warehouse_id()` (`views.sql`): Exposes `@current_warehouse_id` to views (because MySQL views reject direct session `@var` references).
2. `fn_stock_value(p_product_id)` (`001`): Encapsulates `SUM(quantity_on_hand * cost_price)` for a product across all warehouses.
3. `fn_current_customer_id()` (`003`): Exposes `@current_customer_id` to customer-scoped views safely (returning `NULL` when unset).

#### Scheduled Event (1 Total)
- `evt_daily_low_stock_cleanup` (`001`): Runs every 1 day to upsert open-alert counts per active warehouse into `DailyLowStockSnapshots` and purge `RESOLVED` alerts older than 90 days.

#### Migrations (`database/migrations/`)
1. `001_adbms_enhancements.sql` — Adds `AuditLog` yearly range partitioning, `fn_stock_value`, 4 CTE/window/`ROLLUP` views, `DailyLowStockSnapshots`, and `evt_daily_low_stock_cleanup`.
2. `002_user_approval.sql` — Adds `Users` self-registration approval columns, `trg_users_after_*` audit triggers, and `approve_user` / `reject_user`.
3. `003_customer_portal.sql` — Adds Customer Lite schema changes, 6 triggers, 3 procedures, 3 customer views, `fn_current_customer_id()`, `role_customer`, and demo user `customer`.
4. `004_app_db_user.sql` — Template creating the single least-privilege MySQL application user (`stockroom_app`) granted only the tables, views, procedures, and functions Flask needs.
5. `005_safe_admin_onboarding.sql` — Adds `setup_first_admin()`, `trg_users_before_delete`, and updates `trg_users_before_update` to lock first-run setup and protect the last active admin.

---

## 3. Safe Admin Onboarding & Last-Admin Protection
- **First-Run Bootstrap (`/setup`, `GET/POST /api/setup`):** Active only while `Users` has **zero** approved active admins. `setup_first_admin()` acquires `GET_LOCK('stockroom_first_admin_setup', 10)` before running `START TRANSACTION` and `SELECT COUNT(*) ... FOR UPDATE`—preventing InnoDB empty-gap deadlocks (`Error 1213`) if two concurrent requests hit `/api/setup` together, guaranteeing one `201` and one `404`. Once an admin exists, `/api/setup` returns `404` and `/setup` redirects to `/login`.
- **No Public Admin Sign-Up:** `/api/auth/register` strictly rejects `admin`, and picking the **Admin** card on `/login` hides *"Create an account"* in favor of *"Admin accounts are created by an existing admin."*
- **Admin-Creates-Admin / Promotion:** Creating a new `admin`, promoting an existing user (`PUT /api/users/<id>`), or approving a pending request as `admin` (`POST /api/users/<id>/approve`) requires the acting admin to re-enter their own password (`admin_password`). Server verification uses `403` (not `401`, so the SPA global `401` interceptor does not log out the admin), applies Flask-Limiter (`5/min` on admin elevation requests), and writes attribution (`changed_by_username`) to `AuditLog` via `trg_users_after_insert` / `trg_users_after_update`.
- **Last-Admin Guard:** Both Flask (`409` in `PUT /api/users/<id>`) and MySQL triggers (`trg_users_before_update` + `trg_users_before_delete`, raising `SIGNAL 45000`) refuse to deactivate, demote, or delete the last active approved admin.

---

## 3. Three-Layer Customer Isolation (Accurate Architecture Note)

How does StockRoom guarantee that Customer A can never view or modify Customer B's orders or access staff data?

> **Important Viva Clarification:** The Flask backend connects to MySQL using **one limited database user (`stockroom_app`) for all 5 roles** rather than opening separate MySQL connections per end user. Therefore, `role_customer` least-privilege SQL permissions are **verified separately by `tests/test_db_isolation.py`** connecting directly to `stockroom_ims_test` as a temporary user with only `role_customer` (not on the live Flask pooled connection).

Customer isolation rests on **three distinct layers**:
1. **Flask Application & Session Layer (`app/auth.py`, `app/api/shop_routes.py`):**
   - Every `/api/shop/*` endpoint is gated by `@role_required("customer")`.
   - Every existing staff blueprint checks staff roles, so any customer session receives `403 Forbidden` across every staff endpoint (enforced automatically by the route-map test in `tests/test_customer_portal_db.py`).
   - `customer_id` is read strictly from `session["customer_id"]`, never from client JSON; requests for another customer's order ID return `404` (preventing order ID enumeration); response payloads are strictly whitelisted to exclude `cost_price`, `supplier`, `reorder_level`, warehouse names, or stock counts.
2. **MySQL View & Session Variable Layer (`v_customer_my_orders`, `v_customer_my_order_items`):**
   - `app/db.py` sets `@current_customer_id` on the connection before executing customer queries.
   - Both views filter `WHERE customer_id = fn_current_customer_id()`. If `@current_customer_id` is unset (`NULL`), `customer_id = NULL` evaluates to UNKNOWN and returns **zero rows** (verified by `tests/test_db_isolation.py`).
3. **Database Privilege Layer (`role_customer`):**
   - `role_customer` is granted `SELECT` on `v_shop_catalog`, `v_customer_my_orders`, `v_customer_my_order_items` and `EXECUTE` on `register_customer`, `place_customer_order`, `cancel_customer_order` — with zero privileges on `Users`, `Products`, `Inventory`, `SalesOrders`, `AuditLog`, or staff procedures. Proven against live MySQL in `tests/test_db_isolation.py`.

---

## 4. Concurrency Design, Stock-Deduction Trade-Off & Last-Unit Test

### Why Stock Is Deducted Only at Staff Confirmation (No `reserved_quantity`)
- `Inventory` tracks `quantity_on_hand` without a `reserved_quantity` column.
- **Deliberate Trade-Off:** When an online customer calls `place_customer_order`, the procedure verifies that at least one warehouse currently has sufficient stock for all requested items (locking candidate rows in ascending `warehouse_id` order) and inserts the order as `Draft` (`channel = 'online'`) **without deducting stock**.
- Two customers can therefore both place `Draft` orders for the last remaining unit in stock.
- Actual deduction happens atomically inside `confirm_sales_order` under InnoDB `SELECT ... FOR UPDATE` row locks + `trg_so_before_update` + `trg_inventory_before_update`. The **first** staff confirmation succeeds and sets `quantity_on_hand = 0`; the **second** hits `SIGNAL 45000` (*Insufficient stock...*) and rolls back cleanly, so `quantity_on_hand` can **never** go negative.
- *Two-thread verification:* `tests/test_customer_portal_db.py` spawns two concurrent threads with a threading barrier confirming two `Draft` orders competing for the last unit; exactly **1** confirmation succeeds and **1** receives the friendly insufficient-stock error, leaving stock at `0`.

### Deadlock Avoidance
- Both `transfer_stock` and `place_customer_order` acquire row locks on `Inventory` in deterministic **ascending `warehouse_id` order**, eliminating circular lock waits (`Error 1213`).
- `app/db.py` also maps InnoDB `1213` (deadlock) and `1205` (lock wait timeout) into friendly retry prompts.

---

## 5. Partitioning Limitation (Why `AuditLog`, Not `StockMovements`)
- MySQL InnoDB **forbids foreign keys on partitioned tables** (`ERROR 1506: Foreign keys are not yet supported in conjunction with partitioning`).
- `StockMovements` requires strict foreign keys (`fk_sm_product`, `fk_sm_warehouse`, `fk_sm_user`) to guarantee ledger referential integrity, so it stays unpartitioned with composite indexes (`idx_sm_wh_created`, `idx_sm_created_at`).
- `AuditLog` intentionally has **no foreign keys** (so audit trails survive deleted records), allowing `001_adbms_enhancements.sql` to partition it by `RANGE (YEAR(changed_at))` (`PRIMARY KEY (audit_id, changed_at)`).

---

## 6. Real MySQL Bugs Discovered & Fixed During Live Verification
1. **`ERROR 1351` (View contains variable/parameter):** MySQL forbids referencing `@user_variables` directly in a `CREATE VIEW` definition. **Fix:** Wrapped `@current_warehouse_id` and `@current_customer_id` inside deterministic SQL functions `fn_current_warehouse_id()` and `fn_current_customer_id()`.
2. **`ERROR 1267` (Illegal mix of collations in `AuditLog` triggers):** Windows `mysql.exe` (`cp850` client collation) conflicted with `USER()` (`utf8mb3_general_ci`) inside `COALESCE(@current_username, USER())`. **Fix:** Normalized strings explicitly with `CONVERT(... USING utf8mb4)`.
3. **`ProgrammingError: Not enough parameters` in `mysql-connector-python`:** SQL format specifiers containing `%s` (such as `DATE_FORMAT(..., '%Y-%m-%d %H:%i:%s')`) collided with Python's `%s` parameter placeholder parser even in parameterless queries. **Fix:** Replaced `%s` formatting inside SQL strings with `CAST(... AS CHAR(...))`.
4. **`ERROR 1055` (`ONLY_FULL_GROUP_BY` with `WITH ROLLUP`):** MySQL 8 rejected `CAST(YEAR(order_date) AS CHAR(10))` alongside `GROUP BY YEAR(order_date) WITH ROLLUP`. **Fix:** Pre-aggregated rows inside a `monthly_base` CTE before applying `WITH ROLLUP` in `v_monthly_sales_rollup`.
5. *(Discovered in Phase 2/3)* **`ERROR 3823` (CHECK constraint on FK column)** when trying to write `CHECK ((role = 'customer') = (customer_id IS NOT NULL))` on `Users` (`customer_id` has an FK action), solved via `trg_users_before_insert`/`update`; and **`mysql-connector-python` `callproc` returning `dict` rows** when the connection pool uses `dictionary=True`, fixed by normalizing tuple/dict extraction in `app/db.py:call_proc()`.

---

## 7. Three-Minute Viva Demo Script (Customer → Staff → AuditLog)
1. **Customer Self Sign-Up & Storefront (`/register`, `/shop`):**
   - Open `/register`, choose **Customer account (instant)**, sign up a fresh customer (password ≥ 8 chars with letter + number), and show automatic sign-in landing on `/shop`.
   - Search the catalog, point out the capped stock badge (`10+` or exact qty ≤ 10 — **no cost price, supplier, or warehouse stock shown**), add items to the cart, open `/shop/cart`, and click **Place order** (show confirmation modal + created `SO-...` number in `"Awaiting confirmation"` state).
2. **Role-Picker Security Check & Staff Confirmation (`/login`, `/orders/sales`):**
   - Log out. On `/login`, click **Manager** and try logging in as `customer` → show `403` role-mismatch error (proving the UI role card is never trusted).
   - Sign in as `manager` (`Manager@123`), open **Sales Orders**, toggle **"Online only"**, spot the new `"Online"` badge on the `Draft` order, and click **Confirm**.
   - Show the product's warehouse quantity drop on **Products** and the new `SALE` row in **Stock Movements**.
3. **Customer Order Tracker & JSON Audit Trail (`/shop/orders`, `/audit-log`):**
   - Sign back in as the customer → open **My orders** → show status updated to **Confirmed** and click **Print Invoice**.
   - Sign in as `admin` (`Admin@123`) → open **Audit Log** → expand the `Customers` `INSERT`, `SalesOrders` `INSERT`/`UPDATE`, and `Inventory` `UPDATE` JSON diffs showing exact user attribution (`changed_by_username`).
   - *(Optional bonus)* Open **Users** → **Pending requests** to show staff registration approval (`approve_user` / `reject_user`), or run `EXPLAIN ANALYZE` in MySQL terminal (`idx_sm_wh_created` ≈ 0.08 ms).
