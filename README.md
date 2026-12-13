# StockRoom — Inventory & Warehouse Management System (ADBMS Project)

**Author:** Salman Hassan (Computer Science Undergraduate, Karachi)  
**Stack:** MySQL 8.0 (InnoDB) · Python Flask 3.x (`mysql-connector-python` pool) · React 18 + Vite 5 + Recharts

---

## Project Layout
```
D:\IMS\
├── app/                     # Flask 3.x backend & JSON API (/api)
│   ├── __init__.py          # App factory, Limiter, error handlers
│   ├── config.py            # Environment config, cookie & lockout settings
│   ├── db.py                # Pool, @current_* session vars, call_proc, friendly_db_error
│   ├── auth.py              # PBKDF2-SHA256 hashing, RBAC, warehouse scoping, CSRF
│   └── api/                 # auth, inventory, orders, reports, admin, shop blueprints
├── database/
│   ├── schema.sql           # 14 core InnoDB tables
│   ├── triggers.sql         # SIGNAL 45000 checks, stock/alert automation, JSON AuditLog
│   ├── procedures.sql       # Transactional procedures with SELECT ... FOR UPDATE
│   ├── views.sql            # Reporting & warehouse-scoped staff views
│   ├── indexes.sql          # Composite & covering indexes
│   ├── security.sql         # 4 staff MySQL roles + role_customer documentation
│   ├── seed.sql             # Initial catalog, warehouses, orders, and 4 staff users
│   ├── migrations/
│   │   ├── 001_adbms_enhancements.sql  # AuditLog partitioning, event, CTE/ROLLUP views, fn_stock_value
│   │   ├── 002_user_approval.sql       # Staff registration approval workflow & Users AuditLog
│   │   ├── 003_customer_portal.sql     # Customer Lite role, shop views/procedures, demo customer
│   │   ├── 004_app_db_user.sql         # Least-privilege stockroom_app MySQL user template
│   │   └── 005_safe_admin_onboarding.sql # First-run setup_first_admin() + last-admin triggers
│   ├── replication/         # Docker Compose GTID primary-replica demo
│   ├── rebuild_db.ps1       # Full clean rebuild script (requires -ConfirmReset)
│   └── ...                  # explain_analyze_comparison.sql, transactions_demo.sql, backup_recovery.md
├── frontend/                # React 18 + Vite 5 SPA
├── tests/                   # Pytest unit & live-MySQL integration tests (stockroom_ims_test)
├── docs/                    # VIVA_NOTES, VIVA_QA, ER_diagram, normalization, checklist, limitations
├── .env.example             # Safe configuration template (copy to .env)
├── start.bat                # Launch Flask + Vite dev servers in two windows
├── requirements.txt
└── run.py
```

---

## 1. Setup From Zero on Windows

### Prerequisites
- **MySQL Server 8.0+** (`mysql.exe` and `mysqldump.exe`, e.g., under `D:\SQL_files\bin\`)
- **Python 3.11+** (tested on Python 3.15.3)
- **Node.js 20+** and **npm**

### Step 1 — Configure `.env`
Copy `.env.example` to `.env` in `D:\IMS\` and replace the placeholder values with your real credentials (never commit `.env`):
```powershell
cd D:\IMS
Copy-Item .env.example .env
```
Edit `.env`:
- Set a strong random `SECRET_KEY` (e.g., `python -c "import secrets; print(secrets.token_hex(32))"`).
- Set `DB_USER=stockroom_app` and `DB_PASSWORD=<your_app_user_password>` (after running Step 3 below).

### Step 2 — Build `stockroom_ims` Database
Run the scripts in order as MySQL `root`:
```powershell
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\schema.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\triggers.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\procedures.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\views.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\indexes.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\security.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\seed.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\migrations\001_adbms_enhancements.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\migrations\002_user_approval.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\migrations\003_customer_portal.sql
D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p < database\migrations\005_safe_admin_onboarding.sql
```
Enable the event scheduler:
```sql
SET GLOBAL event_scheduler = ON;
```

### Step 3 — Create the Limited App DB User (`stockroom_app`)
Replace `{{DB_USER}}` and `{{DB_PASSWORD}}` in `database\migrations\004_app_db_user.sql` with your chosen credentials (matching `.env`), then execute as `root`:
```powershell
$sql = (Get-Content -Raw database\migrations\004_app_db_user.sql) `
  -replace '\{\{DB_USER\}\}', 'stockroom_app' `
  -replace '\{\{DB_PASSWORD\}\}', '<YOUR_STRONG_APP_PASSWORD>'
$sql | D:\SQL_files\bin\mysql.exe --default-character-set=utf8mb4 -u root -p
```
*(In `D:\IMS\.env`, set `DB_USER=stockroom_app` and `DB_PASSWORD=<YOUR_STRONG_APP_PASSWORD>`.)*

### Step 4 — Create the Isolated Test Database (`stockroom_ims_test`) & Rebuild Usage
Live-MySQL `pytest` suites run against **`stockroom_ims_test`** so `stockroom_ims` is never polluted. Use `database\rebuild_db.ps1`:
```powershell
.\database\rebuild_db.ps1 -Database stockroom_ims_test -ConfirmReset
```
> **Warning:** `rebuild_db.ps1` **drops and recreates** the target database when `-ConfirmReset` is supplied. Only run it against `stockroom_ims` when you intentionally want a clean reset before your viva (and take a `mysqldump` backup first).

### Step 5 — Install & Run Backend (Flask)
```powershell
cd D:\IMS
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe run.py
```
Flask listens on `http://127.0.0.1:5000`.

### Step 6 — Install & Run Frontend (React + Vite)
Ensure `frontend\.env` has `VITE_DEMO=false` (default).
```powershell
cd D:\IMS\frontend
npm install
npm run dev
```
Vite listens on `http://localhost:5173` and proxies `/api` requests to `http://127.0.0.1:5000`.  
Or double-click `start.bat` from `D:\IMS\` to open both servers in separate windows.

---

## 2. Running Tests & Quality Checks
```powershell
# Backend tests (unit + live stockroom_ims_test integration tests)
cd D:\IMS
.\.venv\Scripts\python.exe -m pytest -v

# Frontend lint, unit/component tests, and production build
cd D:\IMS\frontend
npm run lint
npm test
npm run build
```

---

## 3. Roles & Permissions Matrix
| Role | Can Do | Cannot Do |
|---|---|---|
| **Admin** (`admin`) | Full staff workspace: products, POs, SOs, transfers, adjustments, alerts, reports, suppliers, customers, **user management & registration approvals**, **AuditLog** | Cannot access `/shop/*` customer storefront endpoints (`403`) |
| **Manager** (`manager`) | Products add/edit, Purchase & Sales Orders (create/receive/confirm/cancel), transfers, adjustments, alerts, movements, suppliers/customers add/edit, reports | Cannot view/manage Users, approve registrations, or view AuditLog (`403`); cannot access `/shop/*` (`403`) |
| **Warehouse staff** (`warehouse_staff`) | View products & movements, resolve alerts, transfer **from** own warehouse, adjust stock in own warehouse, create/confirm/cancel Sales Orders **in assigned warehouse only** | Cannot touch other warehouses (`403`), cannot access Purchase Orders, Suppliers, Reports, Users, AuditLog, or `/shop/*` (`403`) |
| **Viewer** (`viewer`) | Read-only across Dashboard, Products, Movements, Purchase & Sales Orders, Suppliers, Customers, Reports + CSV/Excel/PDF export | Zero write actions (`403` on all creates/edits/confirms/transfers/adjustments), no Alerts, Users, AuditLog, or `/shop/*` (`403`) |
| **Customer** (`customer`) | Instant self sign-up, browse `/shop` catalog, manage cart, place `Draft` online orders, view/print/cancel **own** `Draft` orders, edit own profile & password | Cannot access any staff endpoint (`403`), cannot see cost prices/suppliers/warehouse stock counts, cannot view or cancel another customer's order (`404`) |

---

## 4. Demo Accounts (Seeded)
| Role | Username | Password | Scope |
|---|---|---|---|
| Admin | `admin` | `Admin@123` | All warehouses + admin panel |
| Manager | `manager` | `Manager@123` | Karachi Main + all operations |
| Warehouse Staff | `staff` | `Staff@123` | Lahore warehouse only |
| Viewer | `viewer` | `Viewer@123` | Read-only |
| Customer | `customer` | `Customer@123` | Customer Lite storefront (`Karachi Hardware Mart`) |

### Safe Admin Onboarding Lifecycle
- **First-run `/setup` (`GET/POST /api/setup`):** Active only when zero approved active admins exist (serialized via `setup_first_admin()` with `GET_LOCK` + `START TRANSACTION` + `FOR UPDATE`); returns `404` and redirects `/setup` → `/login` once any admin exists.
- **No public admin registration:** `/register` only accepts `manager`, `warehouse_staff`, `viewer`, or `customer` accounts, and the Admin login card displays *"Admin accounts are created by an existing admin."*
- **Admin-creates-admin & Last-Admin Guard:** Existing admins can create or promote another `admin` in **Users** only after re-entering their own password (`403` on mismatch, rate-limited `5/min`, logged in `AuditLog`). Both Flask (`409`) and MySQL triggers (`trg_users_before_update` / `trg_users_before_delete`) prevent deactivating, demoting, or deleting the last active admin.

---

## 5. Further Documentation
- [Viva Notes & Architecture](docs/VIVA_NOTES.md)
- [Viva Q&A (25+ Examiner Questions)](docs/VIVA_QA.md)
- [ER Diagram](docs/ER_diagram.md) & [Normalization Analysis](docs/normalization.md)
- [Manual Test Checklist](docs/MANUAL_TEST_CHECKLIST.md)
- [Known Limitations](docs/KNOWN_LIMITATIONS.md)
