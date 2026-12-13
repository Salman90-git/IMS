# StockRoom — ADBMS Viva Questions & Honest Answers (31 Q&As)

Prepared for Salman Hassan's ADBMS university viva defense. Every answer matches the actual code, SQL definitions, and test outputs in this repository.

---

### Triggers vs. Stored Procedures
**Q1. Why do you have both triggers and stored procedures instead of putting everything in Python or only in procedures?**  
**A:** Stored procedures orchestrate multi-step workflows (transactions, row locks, JSON parsing, parameter validation), while triggers act as row-level invariants (`trg_inventory_before_update`, `trg_products_before_update`, `trg_users_after_update`). Even if someone connects through MySQL Workbench or another script and updates `Inventory` or `Products` directly, triggers still enforce `quantity_on_hand >= 0`, `selling_price >= cost_price`, low-stock `Alerts`, and `AuditLog` attribution.

**Q2. What happens if `trg_so_before_update` detects insufficient stock during `confirm_sales_order`?**  
**A:** `trg_so_before_update` raises `SIGNAL SQLSTATE '45000'` naming the short SKU/product. Because `confirm_sales_order` wraps the update in `START TRANSACTION` with an `EXIT HANDLER FOR SQLEXCEPTION` that executes `ROLLBACK; RESIGNAL;`, the entire transaction rolls back cleanly and Flask translates MySQL error `1644` via `friendly_db_error()` into a clean `400` JSON error.

**Q3. Why did you add `BEFORE` triggers on `Users` (`003_customer_portal.sql`) instead of a table `CHECK` constraint for `customer_id`?**  
**A:** MySQL 8 returned `ERROR 3823`: a `CHECK` constraint cannot reference a column (`customer_id`) used in a foreign key referential action (`ON UPDATE CASCADE` / `ON DELETE RESTRICT`). Using `trg_users_before_insert` and `trg_users_before_update` enforces `role = 'customer' ↔ customer_id IS NOT NULL` at the database tier without dropping the FK.

**Q4. Why do `AuditLog` triggers use `CONVERT(... USING utf8mb4)` on `@current_username` and `USER()`?**  
**A:** During live testing on Windows, `mysql.exe` used `cp850` while `USER()` returned `utf8mb3_general_ci`, raising `ERROR 1267: Illegal mix of collations` inside `COALESCE`. Normalizing with `CONVERT(... USING utf8mb4)` fixed it for all clients.

---

### Transactions, Concurrency & Deadlock Avoidance
**Q5. How do you prevent two managers from confirming orders for the last unit simultaneously?**  
**A:** `confirm_sales_order` opens an explicit transaction (`START TRANSACTION`), locks the `SalesOrders` row with `SELECT ... FOR UPDATE`, and locks matching `Inventory` rows for that warehouse (`FOR UPDATE`). Only one transaction can hold the row lock at a time; the second waits and then sees the reduced quantity (`0`) and fails cleanly in `trg_so_before_update`.

**Q6. Explain your deadlock-avoidance strategy in `transfer_stock` and `place_customer_order`.**  
**A:** Deadlocks (`Error 1213`) occur when Transaction A locks Warehouse 1 then wants Warehouse 2 while Transaction B locks Warehouse 2 then wants Warehouse 1. Both `transfer_stock` (`LEAST`/`GREATEST` warehouse IDs) and `place_customer_order` (`ORDER BY warehouse_id ASC` cursor with `FOR UPDATE`) acquire `Inventory` locks strictly in **ascending `warehouse_id` order**, eliminating circular wait.

**Q7. Why did you decide NOT to add a `reserved_quantity` column for Customer Lite orders?**  
**A:** It was a deliberate trade-off to keep existing triggers and `Inventory` semantics clean: online placement inserts a `Draft` order (`channel='online'`) after verifying stock exists, without deducting or holding stock. Two customers can place `Draft` orders for the last unit, but stock is deducted solely at `confirm_sales_order` under InnoDB row locks—proven by our 2-thread concurrency test in `tests/test_customer_portal_db.py`, where exactly 1 confirmation succeeds and stock never goes negative.

**Q8. What isolation level does MySQL InnoDB default to here, and how does `transactions_demo.sql` show it?**  
**A:** MySQL 8 InnoDB defaults to `REPEATABLE READ` (using MVCC snapshots for consistent reads and next-key/row locks for `FOR UPDATE`). `database/transactions_demo.sql` demonstrates pessimistic locking (Demo 1), deadlock prevention via lock ordering (Demo 2), `READ COMMITTED` vs `REPEATABLE READ` non-repeatable reads (Demo 3), and concurrent last-unit customer orders (Demo 4).

---

### Indexes & `EXPLAIN ANALYZE` Performance
**Q9. Which composite indexes did you add, and what real `EXPLAIN ANALYZE` results did you measure?**  
**A:** `database/indexes.sql` adds 11 composite/covering indexes (e.g., `idx_sm_wh_created (warehouse_id, created_at DESC)`, `idx_so_status_wh_date (status, warehouse_id, order_date DESC)`, `idx_audit_table_action (table_name, action, changed_at DESC)`). Running `explain_analyze_comparison.sql` showed index lookups taking:
- `StockMovements` by `warehouse_id = 1`: `idx_sm_wh_created` in **0.0576–0.0804 ms** (joined query **0.0758–0.115 ms**).
- `SalesOrders` confirmed in last 90 days: `idx_so_status_wh_date` in **0.131–0.138 ms** (0.621–0.623 ms with sort).
- `AuditLog` filtered by `table_name` and `action`: `idx_audit_table_action` in **0.0914–0.158 ms**.

**Q10. Why does column order in `idx_so_status_wh_date (status, warehouse_id, order_date DESC)` matter?**  
**A:** Under the leftmost-prefix rule, equality filters (`status = 'Confirmed'`, `warehouse_id = ?`) come first so InnoDB narrows to a contiguous B+Tree range sorted by `order_date DESC`, avoiding extra filesorts on range queries.

**Q11. Can indexes slow down writes in your system?**  
**A:** Yes—every `INSERT`/`UPDATE` on `StockMovements` or `Inventory` updates its B+Tree indexes. That is why we kept secondary indexes focused on actual UI queries (ledger pagination, open alerts, audit log filters, warehouse orders) and avoided redundant single-column indexes already covered by composite prefixes or `UNIQUE` constraints.

---

### Partitioning, Views, Functions, Window Functions & `ROLLUP`
**Q12. Why did you partition `AuditLog` by `YEAR(changed_at)` instead of `StockMovements`?**  
**A:** MySQL InnoDB **forbids foreign keys on partitioned tables (`ERROR 1506`)**. `StockMovements` needs FKs to `Products`, `Warehouses`, and `Users` for relational integrity, so it remains unpartitioned with composite indexes. `AuditLog` intentionally has **no FKs** (so audit trails survive deletions), making it the ideal candidate for `PARTITION BY RANGE (YEAR(changed_at))` with composite `PRIMARY KEY (audit_id, changed_at)`.

**Q13. Why did you wrap `@current_warehouse_id` and `@current_customer_id` in stored functions inside views?**  
**A:** MySQL forbids session `@user_variables` directly in `CREATE VIEW` definitions (`ERROR 1351: View's SELECT contains a variable or parameter`). Wrapping them in `fn_current_warehouse_id()` and `fn_current_customer_id()` satisfies the parser while dynamically filtering `v_staff_my_stock`, `v_staff_my_movements`, `v_customer_my_orders`, and `v_customer_my_order_items` per connection.

**Q14. How did you solve the `ONLY_FULL_GROUP_BY` error with `WITH ROLLUP` in `v_monthly_sales_rollup`?**  
**A:** MySQL 8 rejected selecting `CAST(YEAR(order_date) AS CHAR(10))` while grouping by `YEAR(order_date) WITH ROLLUP` (`ERROR 1055`). Wrapping the base extraction in a `monthly_base` CTE so `WITH ROLLUP` groups directly on exposed CTE columns resolved it cleanly.

**Q15. Where do you use window functions and stored functions for analytics?**  
**A:** `v_warehouse_product_rank` (`001`) uses `RANK() OVER (PARTITION BY warehouse_name ORDER BY ...)` and a running `SUM() OVER` valuation; `v_product_abc_analysis` uses CTEs + cumulative `SUM() OVER` revenue to assign Pareto `A/B/C` tiers; and `fn_stock_value(product_id)` is reused inside `v_product_valuation_fn`.

**Q16. What does `evt_daily_low_stock_cleanup` do, and why is `SET GLOBAL event_scheduler = ON` needed?**  
**A:** The daily MySQL Event snapshots open alert counts per active warehouse into `DailyLowStockSnapshots` (`ON DUPLICATE KEY UPDATE`) and prunes `RESOLVED` alerts older than 90 days. Without `event_scheduler = ON` (at runtime or in `my.ini`), MySQL stores the event definition but will not execute it automatically.

---

### Roles, Privileges & Customer Isolation
**Q17. Does Flask log into MySQL with a different database user for each of the 5 roles?**  
**A:** No—be honest about this: Flask connects using **one** limited pooled user (`stockroom_app`, `004_app_db_user.sql`) granted access only to the app's tables, views, procedures, and functions (`airline_db` or other schemas are denied). We enforce end-user role separation in Flask RBAC (`@role_required`, warehouse scope, session `customer_id`), while **also** proving MySQL-level `role_customer` isolation separately via `tests/test_db_isolation.py` connecting directly to `stockroom_ims_test` with a `role_customer`-only DB account.

**Q18. Summarize the 3 layers protecting Customer Lite data.**  
**A:** (1) **Flask API/Session:** `@role_required("customer")`, every non-shop staff route returns `403` (verified over the full Flask URL map), `customer_id` comes solely from server session, foreign order IDs return `404` (anti-enumeration), responses whitelist out cost/supplier/warehouse/hash keys, and carts in `localStorage` are keyed per `user_id` and wiped on logout. (2) **MySQL Views:** `v_customer_my_orders` and `v_customer_my_order_items` filter by `fn_current_customer_id()`, returning **0 rows** if unset. (3) **Database Grants:** `role_customer` can only `SELECT` 3 shop views and `EXECUTE` 3 customer procedures.

**Q19. Why does the login role-picker card not introduce a security flaw?**  
**A:** Because the server never trusts the client-supplied `role`. `POST /api/auth/login` first verifies the username/email and PBKDF2-SHA256 hash (`app/auth.py`) so invalid passwords always return one generic `401` (no user enumeration). Only after password verification does Flask check `approval_status`, `is_active`, and `user["role"] == chosen_role`—returning `403` on mismatch without setting any session cookie.

**Q20. How is staff registration protected from privilege escalation?**  
**A:** `POST /api/auth/register` only accepts `manager`, `warehouse_staff`, or `viewer` (never `admin`), hashes passwords with PBKDF2-SHA256 (min 8 chars with letter + digit), creates the row with `approval_status='pending'` and `is_active=0`, and requires an authenticated `admin` to call `approve_user()` before login succeeds.

---

### Audit Log, Data Integrity & Schema Design
**Q21. Why does `AuditLog` have no foreign keys to `Users` or audited tables?**  
**A:** Two reasons: (1) audit history must persist permanently even if an entity were ever removed, and (2) InnoDB forbids foreign keys on range-partitioned tables (`AuditLog` is partitioned by year). Also, `trg_users_after_insert` and `trg_users_after_update` explicitly omit `password_hash` from JSON payloads.

**Q22. How do triggers know which Flask user made a change when Flask uses one pooled MySQL account?**  
**A:** Before running queries or stored procedures, `app/db.py` executes `SET @current_user_id = %s, @current_username = %s, @current_warehouse_id = %s, @current_customer_id = %s` on that checked-out connection and resets them when returning/reusing connections. Triggers read `@current_user_id` and `@current_username`.

**Q23. Why did `003_customer_portal.sql` drop `uq_customers_name`?**  
**A:** Treating `customer_name` as unique violated real-world modeling and BCNF intent—two distinct people can share the same name. We lowercased existing emails, added `UNIQUE (email)` (`uq_customers_email`), and updated `GET /api/parties/sales` and `Orders.jsx` to select by `customer_id` displayed as `"Name (email)"`.

**Q24. How do `PurchaseOrderItems` and `SalesOrderItems` prevent historical price drift?**  
**A:** Both store `unit_cost` / `unit_price` copied from `Products` on the server at creation time (client-submitted prices are always ignored in both `create_sales_order` and `place_customer_order`). Future updates to `Products.selling_price` never corrupt past order totals.

---

### Backup, PITR & Engineering Trade-Offs
**Q25. How do you take a consistent backup without locking out online readers, and how do you do Point-in-Time Recovery (PITR)?**  
**A:** Using `mysqldump --single-transaction --routines --triggers --events --databases stockroom_ims` (`database/backup_recovery.md`), which starts an InnoDB MVCC snapshot without global read locks while exporting all procedures, triggers, and events (we used this exact command to create `backups/before_customer_portal.sql`). For PITR up to just before a mistake, restore the snapshot and replay binary logs (`log_bin=ON`, `binlog_format=ROW`) with `mysqlbinlog --stop-datetime="..." binlog.000001 | mysql`.

**Q26. What caused the `mysql-connector-python` `%s` bug and `callproc` tuple bug, and how did you fix them?**  
**A:** First, `DATE_FORMAT(..., '%Y-%m-%d %H:%i:%s')` inside raw SQL strings tripped `mysql-connector-python`'s `%s` placeholder parser (`Not enough parameters`), fixed by using `CAST(... AS CHAR(...))`. Second, connections pooled with `dictionary=True` returned `dict` results from `callproc`, breaking tuple indexing in `app/db.py:call_proc()`, fixed by checking `isinstance(..., dict)` cleanly.

**Q27. Why do `stockroom_ims` and `stockroom_ims_test` both exist?**  
**A:** Running destructive or concurrent integration tests against `stockroom_ims` leaves test products, orders, and `AuditLog`/`StockMovements` entries in the demo database. Isolating `pytest` onto `stockroom_ims_test` (rebuilt cleanly via `database/rebuild_db.ps1 -Database stockroom_ims_test -ConfirmReset`) keeps `stockroom_ims` clean for the live viva.

**Q28. If you had another month to extend StockRoom, what would you improve?**  
**A:** (1) Run Flask behind Gunicorn/Waitress + Nginx with HTTPS (`SESSION_COOKIE_SECURE=True`) and Redis-backed `Flask-Limiter`; (2) add email verification/reset tokens and CAPTCHA on public registration; (3) optionally introduce `reserved_quantity` if business rules require holding stock immediately at online checkout; (4) run the Docker GTID primary-replica stack (`database/replication/`) and add Playwright browser E2E CI tests.

---

### Safe Admin Onboarding & Last-Admin Protection
**Q29. How does `/api/setup` prevent two concurrent requests from both creating a "first admin" when the table has zero admins?**  
**A:** `setup_first_admin()` (`005_safe_admin_onboarding.sql`) acquires MySQL's named lock `GET_LOCK('stockroom_first_admin_setup', 10)` before executing `START TRANSACTION` and `SELECT COUNT(*) ... FOR UPDATE`. Without `GET_LOCK`, two concurrent `REPEATABLE READ` gap locks on zero rows can deadlock (`Error 1213`) on insert intention; with `GET_LOCK` + `FOR UPDATE`, the first request inserts (`201`) and commits while the second reads `count = 1`, hits `SIGNAL 45000`, and returns `404`—proven by our 2-thread concurrency test in `tests/test_safe_admin_onboarding.py`.

**Q30. Why does re-entering an admin password on user creation/promotion return HTTP 403 instead of 401 when wrong?**  
**A:** In `frontend/src/api.js`, any `401` response outside `/auth/login` and `/auth/me` triggers the global unauthorized handler that clears the session and redirects to `/login`. Returning `403` (*"Your admin password is incorrect."*) alongside `5/min` Flask-Limiter throttling keeps the admin inside the modal with a clear inline error while still logging successful elevations in `AuditLog`.

**Q31. How do you guarantee the system can never be locked out by losing its last admin?**  
**A:** Dual enforcement: `PUT /api/users/<id>` checks remaining approved active admins and returns `409`, while `trg_users_before_update` and `trg_users_before_delete` (`005`) query remaining active approved admins inside MySQL (`user_id <> OLD.user_id`) and raise `SIGNAL SQLSTATE '45000'`. Even a direct SQL `UPDATE` or `DELETE` cannot remove the last active admin.
