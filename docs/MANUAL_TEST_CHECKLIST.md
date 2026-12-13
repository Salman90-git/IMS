# StockRoom — Manual UI Test Checklist (All 5 Roles)

Start both servers first (`start.bat`, or Flask via `.\.venv\Scripts\python.exe run.py` + Frontend via `npm run dev` in `frontend/`) and open `http://localhost:5173`.

---

## Role 1: `admin` (`admin` / `Admin@123`)
1. **Role Picker Guard (Negative Check):**
   - On `/login`, select the **Manager** card, enter `admin` / `Admin@123`, and submit.
   - **Expected:** `403` inline error (*"This account is not a Manager account. Pick your correct role."*), no redirect, no session created.
2. **Valid Login & Navigation:**
   - Click **Change role** → pick **Admin** → sign in with `admin` / `Admin@123`.
   - **Expected:** Lands on Dashboard (`/`). Sidebar displays all staff pages plus **Users** (with pending badge if any requests exist) and **Audit Log**.
3. **Approve / Reject Registration Request:**
   - Register a test staff account on `/register` (e.g., requested role `Warehouse staff`, warehouse `Lahore`), then log in as `admin` → **Users** → **Pending requests** tab.
   - **Expected:** Pending request badge increments; clicking **Approve** lets you confirm final role/warehouse and moves the user to active; **Reject** prompts for reason and prevents login.
4. **Audit Log & Customer Deactivation:**
   - Open **Users** → verify `customer` appears with role **Customer** and can be toggled inactive/active.
   - Open **Audit Log** → filter by table or date range → expand JSON `Before`/`After`.
   - **Expected:** Rows display `changed_by_username` (`admin`, `manager`, etc.) and clean before/after diffs with no `password_hash`.
5. **Admin Boundary on Customer Storefront:**
   - Navigate manually to `/shop`.
   - **Expected:** Redirected back to staff home (`/`), never allowed into customer cart/order routes.

---

## Role 2: `manager` (`manager` / `Manager@123`)
1. **Sign In:** Pick **Manager** card → sign in. **Expected:** Dashboard loads with KPI cards, warehouse stock chart, sales chart, reorder list, and recent movements; **Users** and **Audit Log** are absent from sidebar.
2. **Products Add/Edit & Pricing Validation:**
   - Open **Products** → click **Add product** and enter `selling_price < cost_price`.
   - **Expected:** MySQL `SIGNAL 45000` error is displayed cleanly; fixing `selling_price >= cost_price` saves successfully.
3. **Purchase Order Flow:**
   - Open **Purchase Orders** → create a PO with multiple line items → click **Receive**.
   - **Expected:** PO status changes `Pending → Received`; product stock increases; **Stock Movements** logs `PO_RECEIPT`; matching `OPEN` low-stock alerts auto-resolve.
4. **Sales Order (Staff + Online) Flow:**
   - Open **Sales Orders** → verify customer dropdown lists `"Name (email)"` → toggle **Online only** to inspect `channel='online'` orders with `"Online"` badges.
   - Confirm an order that exceeds warehouse stock (e.g., `SO-2026-0008` if still `Draft`) → **Expected:** Friendly insufficient-stock error; order remains `Draft`.
   - Confirm a valid `Draft` order → **Expected:** Status becomes `Confirmed`, stock drops, **Print Invoice** opens clean print view.
5. **Transfer, Adjust & Reports:**
   - Perform a stock transfer between two warehouses and an adjustment with a reason → **Expected:** Dual `TRANSFER_OUT`/`TRANSFER_IN` or `ADJUSTMENT` rows appear in **Stock Movements**.
   - Open **Reports** → export CSV/Excel/PDF → **Expected:** Files download cleanly; visiting `/users` redirects/denies access (`403`).

---

## Role 3: `warehouse_staff` (`staff` / `Staff@123` — Assigned: `Lahore`)
1. **Warehouse Scoping on Products & Movements:**
   - Pick **Warehouse staff** card → sign in as `staff`.
   - **Expected:** Stock counts, alerts, and movements only reflect **Lahore**; **Purchase Orders**, **Suppliers**, **Reports**, **Users**, and **Audit Log** are hidden.
2. **Sales Orders & Stock Actions (Own Warehouse vs. Foreign Warehouse):**
   - Open **Sales Orders** → warehouse selector is locked/scoped to **Lahore**; create/confirm a **Lahore** sales order. **Expected:** Succeeds.
   - Open **Transfers** → transfer **from** Lahore to Karachi. **Expected:** Succeeds (`TRANSFER_OUT` Lahore, `TRANSFER_IN` Karachi).
   - Attempt to call `/api/stock/adjust` for Karachi (via browser dev tools or API) → **Expected:** Server returns `403` warehouse scope error.

---

## Role 4: `viewer` (`viewer` / `Viewer@123`)
1. **Read-Only UI & Navigation:**
   - Pick **Viewer** card → sign in.
   - **Expected:** Can inspect Dashboard, Products, Movements, Purchase Orders, Sales Orders, Suppliers, Customers, and Reports (plus export CSV/Excel/PDF).
2. **Zero Write Controls:**
   - Inspect Products, POs, SOs, Suppliers, and Customers screens.
   - **Expected:** No **Add**, **Edit**, **Receive**, **Confirm**, **Cancel**, **Transfer**, or **Adjust** buttons appear; navigating to `/transfers`, `/adjustments`, `/alerts`, `/users`, or `/audit-log` is blocked; any direct `POST`/`PUT` API call returns `403`.

---

## Role 5: `customer` (`customer` / `Customer@123`, plus Self Sign-Up)
1. **Instant Customer Registration (`/register`):**
   - Open `/register` → choose **Customer account (instant)** → enter full name, unique email, unique username, phone, address, password (`>= 8` chars with letter + number).
   - **Expected:** Live password strength meter updates; submitting logs the user straight in and redirects to `/shop` with no staff sidebar.
2. **Catalog & Information Hiding (`/shop`):**
   - Search by name/SKU and filter by category.
   - **Expected:** Cards show availability badge (`In stock` / `Low stock` / `Out of stock` with exact count only ≤ 10, otherwise `10+`), Add-to-cart disabled when out of stock; **cost price, supplier, reorder level, and warehouse names never appear**.
3. **Per-User Cart & Checkout (`/shop/cart`):**
   - Add items, change quantities, inspect `localStorage` (`stockroom_cart_<user_id>`), click **Place order** → confirm modal.
   - **Expected:** Order is created (`SO-...`) with status **Awaiting confirmation**; cart clears. Logging out clears the cart key so a second customer on the same browser never inherits items.
4. **My Orders, Cancel & Profile (`/shop/orders`, `/shop/profile`):**
   - Open **My orders** → inspect status tracker (`Placed → Confirmed` or `Cancelled`) → open detail page → click **Print Invoice**.
   - Cancel an **Awaiting confirmation** order → **Expected:** Changes to **Cancelled**; confirmed orders do **not** have a Cancel button.
   - Update phone/delivery address on **Profile** and verify persistence; verify visiting `/dashboard` or `/products` redirects back to `/shop` (and API calls to staff routes return `403`).
