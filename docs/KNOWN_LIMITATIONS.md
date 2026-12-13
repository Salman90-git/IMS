# StockRoom — Known Limitations & Scope Boundaries

This document lists intentional scope boundaries and operational limitations of the current StockRoom build so they can be discussed transparently during viva defense or production planning.

---

## 1. Authentication & Anti-Bot Protections
- **No Email Verification or CAPTCHA:** Self-registration (`/register` for staff requests and customer instant sign-up) does not send confirmation emails or enforce CAPTCHA/Turnstile challenges.
- **Mitigation in place:** Duplicate usernames and lowercased emails are rejected (`1062`), registration endpoints are rate-limited (`5/min`) and CSRF-protected, staff sign-ups stay locked (`approval_status = 'pending'`) until an admin approves them, and repeated wrong logins lock the account for 15 minutes after 5 failed attempts.

## 2. E-Commerce Features Intentionally Out of Scope (Customer Lite)
- **No Online Payments or Gateways:** Orders are created as `Draft` (*Awaiting confirmation*) with no card processing, invoices paid externally, or payment webhooks.
- **No Delivery Tracking, Split Shipments, Reviews, or Coupons:** `place_customer_order` selects **one** warehouse capable of fulfilling the entire basket. Cross-warehouse split shipments, shipping carrier tracking numbers, product image uploads, reviews, and promo codes are not implemented.

## 3. Stock Reservation Trade-Off (`reserved_quantity`)
- **No Soft Hold at Cart/Draft Placement:** `Inventory` stores `quantity_on_hand` without `reserved_quantity`. Two customers can both submit `Draft` orders for the last unit in stock; inventory is deducted only when staff confirms the order inside `confirm_sales_order` (`SELECT ... FOR UPDATE`). If confirmed concurrently, the first succeeds and the second receives a clean insufficient-stock error.

## 4. Replication Demo Not Executed Locally
- **Status:** The GTID primary-replica setup under `database/replication/` (`docker-compose.replication.yml`, `primary-init.sql`, and `REPLICATION_DEMO.md`) is written and documented for demonstration, **but was not run in this Windows development environment** (Docker Desktop containers were not started against this project).
- All primary schema, trigger, procedure, view, index, event, and test checks *were* executed directly against local MySQL 8.0 (`stockroom_ims` and `stockroom_ims_test`).

## 5. Automated Testing Coverage (No Browser E2E Suite)
- **No Playwright / Browser E2E Tests:** `pytest` (25 API & live-MySQL integration tests) and `Vitest` (6 React component/guard/cart tests) pass against `stockroom_ims_test` and mocked fetch, respectively. However, no full browser E2E suite (Playwright/Cypress) was configured because headless browser binaries were not installed in this environment. End-to-end UI behavior is verified via `docs/MANUAL_TEST_CHECKLIST.md`.

## 6. Development Servers Only (Not Production Deployment)
- **Runtime:** Both Flask (`run.py` on `127.0.0.1:5000`) and React (`vite` on `localhost:5173`) run on single-node development servers over local HTTP (`SESSION_COOKIE_SECURE = False`).
- **Rate Limiter Storage:** `Flask-Limiter` uses `memory://` in-process storage, which resets on server restart and does not share counters across multiple worker processes.
- **Production Path:** Serve Flask behind Gunicorn/Waitress + Nginx with HTTPS (`SESSION_COOKIE_SECURE = True`), build static assets (`npm run build`), and configure Redis for Flask-Limiter.

## 7. Soft Delete Only
- Master entities (`Products`, `Users`, `Suppliers`, `Customers`) use `is_active = 0` deactivation instead of physical `DELETE` endpoints so historical `PurchaseOrders`, `SalesOrders`, `StockMovements`, and `AuditLog` entries retain full referential integrity (`ON DELETE RESTRICT`).

## 8. Database Connection Identity vs. MySQL Roles
- Flask connects with **one** pooled MySQL account (`stockroom_app`) across all 5 application roles and enforces user/warehouse/customer isolation through Flask session RBAC + `@current_*` connection variables (`fn_current_warehouse_id()`, `fn_current_customer_id()`).
- Least-privilege `role_customer` grants are enforced at the MySQL privilege layer and proven by `tests/test_db_isolation.py` using a separate `role_customer`-only DB account on `stockroom_ims_test`, rather than per-HTTP-request MySQL logins.

## 9. MySQL Event Scheduler Persistence (`my.ini`)
- Running `SET GLOBAL event_scheduler = ON;` enables `evt_daily_low_stock_cleanup` for the current server uptime only; it reverts if MySQL restarts unless configured persistently.
- **Permanent Fix on Windows:** Open your MySQL configuration file (`my.ini`, typically `C:\ProgramData\MySQL\MySQL Server 8.0\my.ini` or your MySQL data directory), add under `[mysqld]`:
  ```ini
  [mysqld]
  event_scheduler=ON
  ```
  Then restart the MySQL Windows service (`Restart-Service MySQL80` or Services console) and confirm with `SHOW VARIABLES LIKE 'event_scheduler';`.
