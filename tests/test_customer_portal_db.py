"""Real-MySQL integration tests for the Customer Lite portal against `stockroom_ims_test`."""
import threading
import uuid
import pytest

from app import create_app, limiter
from app.config import Config
from app.db import execute, query_one
from tests.db_test_helpers import admin_execute


class CustomerLiveConfig(Config):
    DB_NAME = "stockroom_ims_test"
    TESTING = False
    CSRF_ENABLED = True
    RATELIMIT_ENABLED = True


FORBIDDEN_CUSTOMER_KEYS = {
    "cost",
    "cost_price",
    "supplier",
    "supplier_id",
    "reorder_level",
    "reorder",
    "warehouse",
    "warehouse_id",
    "inventory",
    "password_hash",
    "hash",
    "secret",
    "created_by",
}


def _tag():
    return uuid.uuid4().hex[:8]


def _collect_keys_and_values(obj, keys=None, strings=None):
    if keys is None:
        keys = set()
    if strings is None:
        strings = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            keys.add(str(k).lower())
            _collect_keys_and_values(v, keys, strings)
    elif isinstance(obj, list):
        for item in obj:
            _collect_keys_and_values(item, keys, strings)
    elif isinstance(obj, str):
        strings.append(obj.lower())
    return keys, strings


def _csrf(client):
    res = client.get("/api/auth/csrf")
    assert res.status_code == 200
    return {"X-CSRF-Token": res.get_json()["csrf_token"]}


def _cleanup_customer(username, email):
    admin_execute("DELETE FROM StockMovements WHERE reference_type = 'SalesOrder' AND reference_id IN (SELECT so_id FROM SalesOrders WHERE customer_id IN (SELECT customer_id FROM Customers WHERE email = %s))", (email,))
    admin_execute("DELETE FROM SalesOrders WHERE customer_id IN (SELECT customer_id FROM Customers WHERE email = %s)", (email,))
    admin_execute("DELETE FROM Users WHERE username = %s", (username,))
    admin_execute("DELETE FROM Customers WHERE email = %s", (email,))
    admin_execute("DELETE FROM AuditLog WHERE changed_by_username = %s OR record_id IN (%s, %s)", (username, username, email))


def _login(client, username, password, role):
    res = client.post("/api/auth/login", json={"username": username, "password": password, "role": role})
    assert res.status_code == 200, res.get_json()
    return {"X-CSRF-Token": res.get_json()["csrf_token"]}, res.get_json()


@pytest.fixture()
def app():
    application = create_app(CustomerLiveConfig)
    limiter.reset()
    return application


@pytest.fixture()
def client(app):
    return app.test_client()


def test_customer_signup_same_name_duplicate_rejection_and_audit(client):
    t1, t2 = _tag(), _tag()
    u1, e1 = f"cu1_{t1}", f"cu1_{t1}@stockroom.pk"
    u2, e2 = f"cu2_{t2}", f"cu2_{t2}@stockroom.pk"
    try:
        hdr = _csrf(client)
        r1 = client.post(
            "/api/auth/register-customer",
            headers=hdr,
            json={
                "full_name": "Ali Khan",
                "username": u1,
                "email": e1.upper(),
                "phone": "+92-300-1111111",
                "address": "DHA Phase 6, Karachi",
                "password": "Password9",
            },
        )
        assert r1.status_code == 201, r1.get_json()
        d1 = r1.get_json()
        assert d1["role"] == "customer" and d1["customer_id"]

        # Duplicate email rejected
        dup_email = client.post(
            "/api/auth/register-customer",
            headers={"X-CSRF-Token": d1["csrf_token"]},
            json={
                "full_name": "Another Name",
                "username": f"other_{t1}",
                "email": e1,
                "password": "Password9",
            },
        )
        assert dup_email.status_code in (400, 409)

        # Duplicate username rejected
        dup_user = client.post(
            "/api/auth/register-customer",
            headers={"X-CSRF-Token": d1["csrf_token"]},
            json={
                "full_name": "Another Name",
                "username": u1,
                "email": f"unique_{t1}@stockroom.pk",
                "password": "Password9",
            },
        )
        assert dup_user.status_code in (400, 409)

        # Second customer with the SAME full_name "Ali Khan" and different email succeeds
        r2 = client.post(
            "/api/auth/register-customer",
            headers={"X-CSRF-Token": d1["csrf_token"]},
            json={
                "full_name": "Ali Khan",
                "username": u2,
                "email": e2,
                "password": "Password9",
            },
        )
        assert r2.status_code == 201, r2.get_json()
        assert r2.get_json()["customer_id"] != d1["customer_id"]

        # Staff parties/sales returns "Ali Khan (<email>)" and POST /api/orders/sales uses customer_id
        client.post("/api/auth/logout", headers={"X-CSRF-Token": r2.get_json()["csrf_token"]})
        mgr_hdr, _ = _login(client, "manager", "Manager@123", "manager")
        parties = client.get("/api/parties/sales").get_json()
        labels = [p["label"] for p in parties]
        assert f"Ali Khan ({e1})" in labels and f"Ali Khan ({e2})" in labels

        so_res = client.post(
            "/api/orders/sales",
            headers=mgr_hdr,
            json={"customer_id": r2.get_json()["customer_id"], "warehouse": "Karachi Main", "items": [{"product_id": 1, "qty": 1}]},
        )
        assert so_res.status_code == 201, so_res.get_json()
        so_row = query_one("SELECT customer_id FROM SalesOrders WHERE so_id = %s", (so_res.get_json()["id"],))
        assert so_row["customer_id"] == r2.get_json()["customer_id"]

        # AuditLog entries recorded for customer signup
        aud = query_one("SELECT action, changed_by_username FROM AuditLog WHERE table_name = 'Users' AND record_id = %s", (u1,))
        assert aud is not None and aud["action"] == "INSERT"
    finally:
        _cleanup_customer(u1, e1)
        _cleanup_customer(u2, e2)


def test_customer_role_mismatch_rejected_both_ways(client):
    res = client.post("/api/auth/login", json={"username": "customer", "password": "Customer@123", "role": "manager"})
    assert res.status_code == 403
    assert "not a Manager account" in res.get_json()["error"]
    assert client.get("/api/auth/me").status_code == 401

    res2 = client.post("/api/auth/login", json={"username": "staff", "password": "Staff@123", "role": "customer"})
    assert res2.status_code == 403
    assert "not a Customer account" in res2.get_json()["error"]


def test_customer_order_ignores_client_price_checks_stock_and_staff_confirms(app, client):
    t = _tag()
    uname, email = f"ord_{t}", f"ord_{t}@stockroom.pk"
    try:
        hdr = _csrf(client)
        reg = client.post(
            "/api/auth/register-customer",
            headers=hdr,
            json={"full_name": "Order Tester", "username": uname, "email": email, "password": "Password9"},
        )
        assert reg.status_code == 201
        c_hdr = {"X-CSRF-Token": reg.get_json()["csrf_token"]}

        # Excess stock returns friendly 400
        too_many = client.post("/api/shop/orders", headers=c_hdr, json={"items": [{"product_id": 4, "qty": 50}]})
        assert too_many.status_code == 400
        assert "PVC Pipe" in too_many.get_json()["error"] or "Not enough stock" in too_many.get_json()["error"]

        # Client-sent bogus price is ignored; DB selling_price (45.00) is used
        placed = client.post(
            "/api/shop/orders",
            headers=c_hdr,
            json={"items": [{"product_id": 1, "qty": 2, "price": 0.01, "selling_price": 0.01}]},
        )
        assert placed.status_code == 201, placed.get_json()
        so_id = placed.get_json()["id"]
        assert placed.get_json()["status"] == "Draft"
        assert placed.get_json()["total_amount"] == 90.0

        so_db = query_one("SELECT status, channel, warehouse_id FROM SalesOrders WHERE so_id = %s", (so_id,))
        assert so_db["status"] == "Draft" and so_db["channel"] == "online"
        wh_id = so_db["warehouse_id"]

        before_qty = query_one(
            "SELECT quantity_on_hand FROM Inventory WHERE product_id = 1 AND warehouse_id = %s", (wh_id,)
        )["quantity_on_hand"]

        # Staff confirms the online order -> stock deducted via trigger + AuditLog written
        client.post("/api/auth/logout", headers=c_hdr)
        m_hdr, _ = _login(client, "manager", "Manager@123", "manager")
        conf = client.post(f"/api/orders/sales/{so_id}/confirm", headers=m_hdr)
        assert conf.status_code == 200, conf.get_json()

        after_qty = query_one(
            "SELECT quantity_on_hand FROM Inventory WHERE product_id = 1 AND warehouse_id = %s", (wh_id,)
        )["quantity_on_hand"]
        assert after_qty == before_qty - 2

        # Customer cannot cancel a Confirmed order
        client.post("/api/auth/logout", headers=m_hdr)
        c_hdr, _ = _login(client, uname, "Password9", "customer")
        bad_cancel = client.post(f"/api/shop/orders/{so_id}/cancel", headers=c_hdr)
        assert bad_cancel.status_code == 400

        # Restore stock cleanly by cancelling as manager (triggers SALE_CANCELLED restore)
        client.post("/api/auth/logout", headers=c_hdr)
        m_hdr, _ = _login(client, "manager", "Manager@123", "manager")
        client.post(f"/api/orders/sales/{so_id}/cancel", headers=m_hdr)
    finally:
        _cleanup_customer(uname, email)


def test_customer_a_cannot_read_or_cancel_customer_b_order_and_can_cancel_own_draft(app):
    c_a = app.test_client()
    c_b = app.test_client()
    t1, t2 = _tag(), _tag()
    ua, ea = f"ca_{t1}", f"ca_{t1}@stockroom.pk"
    ub, eb = f"cb_{t2}", f"cb_{t2}@stockroom.pk"
    try:
        ha = _csrf(c_a)
        ra = c_a.post("/api/auth/register-customer", headers=ha, json={"full_name": "Cust A", "username": ua, "email": ea, "password": "Password9"})
        assert ra.status_code == 201
        ha = {"X-CSRF-Token": ra.get_json()["csrf_token"]}

        hb = _csrf(c_b)
        rb = c_b.post("/api/auth/register-customer", headers=hb, json={"full_name": "Cust B", "username": ub, "email": eb, "password": "Password9"})
        assert rb.status_code == 201
        hb = {"X-CSRF-Token": rb.get_json()["csrf_token"]}

        ob = c_b.post("/api/shop/orders", headers=hb, json={"items": [{"product_id": 1, "qty": 1}]})
        assert ob.status_code == 201
        so_b = ob.get_json()["id"]

        # Customer A gets 404 (not 403) reading or cancelling Customer B's order
        assert c_a.get(f"/api/shop/orders/{so_b}").status_code == 404
        assert c_a.post(f"/api/shop/orders/{so_b}/cancel", headers=ha).status_code == 404

        # Customer B cancels own Draft order
        assert c_b.post(f"/api/shop/orders/{so_b}/cancel", headers=hb).status_code == 200
        assert c_b.get(f"/api/shop/orders/{so_b}").get_json()["status"] == "Cancelled"
    finally:
        _cleanup_customer(ua, ea)
        _cleanup_customer(ub, eb)


def test_customer_route_map_403_sweep(app, client):
    """Iterate the Flask url_map and assert EVERY non-/api/shop and non-/api/auth route returns 403 for customer."""
    hdr, _ = _login(client, "customer", "Customer@123", "customer")
    sample_args = {"product_id": 1, "alert_id": 1, "supplier_id": 1, "customer_id": 1, "user_id": 1, "order_id": 1, "kind": "sales", "action": "confirm"}

    checked = 0
    for rule in app.url_map.iter_rules():
        path = rule.rule
        if path in ("/", "/api/health", "/api/setup") or path.startswith("/static/") or path.startswith("/api/auth/") or path.startswith("/api/shop"):
            continue
        url = path
        for arg_name in rule.arguments:
            val = sample_args.get(arg_name, 1)
            url = url.replace(f"<int:{arg_name}>", str(val)).replace(f"<{arg_name}>", str(val))
        for method in rule.methods - {"HEAD", "OPTIONS"}:
            res = client.open(url, method=method, headers=hdr, json={})
            assert res.status_code == 403, f"Expected 403 for customer on {method} {url}, got {res.status_code}: {res.get_json()}"
            checked += 1
    assert checked >= 20


def test_staff_roles_denied_on_shop_endpoints_and_full_role_matrix(app):
    """Verify staff roles get 403 on /api/shop writes & reads, and test the 5-role access matrix."""
    for uname, pw, role in (
        ("admin", "Admin@123", "admin"),
        ("manager", "Manager@123", "manager"),
        ("staff", "Staff@123", "warehouse_staff"),
        ("viewer", "Viewer@123", "viewer"),
    ):
        c = app.test_client()
        hdr, _ = _login(c, uname, pw, role)
        assert c.get("/api/shop/products").status_code == 403
        assert c.post("/api/shop/orders", headers=hdr, json={"items": [{"product_id": 1, "qty": 1}]}).status_code == 403
        assert c.post("/api/shop/orders/1/cancel", headers=hdr).status_code == 403
        assert c.put("/api/shop/profile", headers=hdr, json={"full_name": "X"}).status_code == 403

    # Exact 5-role matrix checks (including viewer having NO write endpoints)
    matrix = {
        "admin": {
            "creds": ("admin", "Admin@123"),
            "allow_get": ["/api/dashboard", "/api/products", "/api/movements", "/api/alerts", "/api/orders/purchase", "/api/orders/sales", "/api/suppliers", "/api/customers", "/api/reports", "/api/users", "/api/audit-log"],
            "deny_get": ["/api/shop/products"],
        },
        "manager": {
            "creds": ("manager", "Manager@123"),
            "allow_get": ["/api/dashboard", "/api/products", "/api/movements", "/api/alerts", "/api/orders/purchase", "/api/orders/sales", "/api/suppliers", "/api/customers", "/api/reports"],
            "deny_get": ["/api/users", "/api/audit-log", "/api/shop/products"],
        },
        "warehouse_staff": {
            "creds": ("staff", "Staff@123"),
            "allow_get": ["/api/dashboard", "/api/products", "/api/movements", "/api/alerts", "/api/orders/sales", "/api/customers"],
            "deny_get": ["/api/orders/purchase", "/api/suppliers", "/api/reports", "/api/users", "/api/audit-log", "/api/shop/products"],
        },
        "viewer": {
            "creds": ("viewer", "Viewer@123"),
            "allow_get": ["/api/dashboard", "/api/products", "/api/movements", "/api/orders/purchase", "/api/orders/sales", "/api/suppliers", "/api/customers", "/api/reports"],
            "deny_get": ["/api/alerts", "/api/users", "/api/audit-log", "/api/shop/products"],
        },
        "customer": {
            "creds": ("customer", "Customer@123"),
            "allow_get": ["/api/shop/products", "/api/shop/categories", "/api/shop/orders", "/api/shop/profile"],
            "deny_get": ["/api/dashboard", "/api/products", "/api/alerts", "/api/orders/sales", "/api/reports", "/api/users", "/api/audit-log"],
        },
    }

    for role, cfg in matrix.items():
        c = app.test_client()
        hdr, _ = _login(c, cfg["creds"][0], cfg["creds"][1], role)
        for p in cfg["allow_get"]:
            assert c.get(p).status_code == 200, (role, p)
        for p in cfg["deny_get"]:
            assert c.get(p).status_code == 403, (role, p)

        if role == "viewer":
            for method, path in (
                ("POST", "/api/products"),
                ("PUT", "/api/products/1"),
                ("POST", "/api/alerts/1/resolve"),
                ("POST", "/api/stock/transfer"),
                ("POST", "/api/stock/adjust"),
                ("POST", "/api/suppliers"),
                ("POST", "/api/customers"),
                ("POST", "/api/orders/purchase"),
                ("POST", "/api/orders/sales"),
                ("POST", "/api/orders/sales/1/confirm"),
                ("POST", "/api/users"),
                ("POST", "/api/shop/orders"),
            ):
                assert c.open(path, method=method, headers=hdr, json={}).status_code == 403, (method, path)


def test_customer_api_responses_never_leak_sensitive_keys(client):
    hdr, login_json = _login(client, "customer", "Customer@123", "customer")
    other_emails = {"salman@stockroom.pk", "ayesha@stockroom.pk", "bilal@stockroom.pk", "sara@stockroom.pk", "procurement@metrobuilders.pk"}

    payloads = [
        login_json,
        client.get("/api/auth/me").get_json(),
        client.get("/api/shop/products").get_json(),
        client.get("/api/shop/categories").get_json(),
        client.get("/api/shop/orders").get_json(),
        client.get("/api/shop/profile").get_json(),
    ]
    orders = payloads[4]
    if orders:
        payloads.append(client.get(f"/api/shop/orders/{orders[0]['id']}").get_json())

    for p in payloads:
        keys, strings = _collect_keys_and_values(p)
        leaked = keys & FORBIDDEN_CUSTOMER_KEYS
        assert not leaked, f"Leaked forbidden keys {leaked} in {p}"
        for oe in other_emails:
            assert all(oe not in s for s in strings), f"Leaked other user email {oe}"


def test_rate_limits_on_customer_register_and_shop_orders(client):
    hdr = _csrf(client)
    for _ in range(5):
        r = client.post("/api/auth/register-customer", headers=hdr, json={})
        assert r.status_code == 400
    assert client.post("/api/auth/register-customer", headers=hdr, json={}).status_code == 429

    c_hdr, _ = _login(client, "customer", "Customer@123", "customer")
    for _ in range(10):
        r = client.post("/api/shop/orders", headers=c_hdr, json={})
        assert r.status_code == 400
    assert client.post("/api/shop/orders", headers=c_hdr, json={}).status_code == 429


def test_concurrent_last_unit_two_threads(app):
    """Two customers place Draft orders for the last remaining unit; two staff threads confirm
    concurrently under a Barrier -> exactly one succeeds, one gets a friendly error, stock == 0."""
    tag = _tag()
    sku = f"LAST-{tag}"
    prod_id = execute(
        "INSERT INTO Products (sku, product_name, category_id, cost_price, selling_price, reorder_level) VALUES (%s, %s, 1, 100.00, 150.00, 5)",
        (sku, f"Last Unit Item {tag}"),
    )
    execute("INSERT INTO Inventory (product_id, warehouse_id, quantity_on_hand) VALUES (%s, 1, 1), (%s, 2, 0), (%s, 3, 0)", (prod_id, prod_id, prod_id))

    so_ids = []
    try:
        # Customer places two Draft orders for qty=1 (last unit)
        cc = app.test_client()
        chdr, _ = _login(cc, "customer", "Customer@123", "customer")
        for _ in range(2):
            r = cc.post("/api/shop/orders", headers=chdr, json={"items": [{"product_id": prod_id, "qty": 1}]})
            assert r.status_code == 201, r.get_json()
            so_ids.append(r.get_json()["id"])

        barrier = threading.Barrier(2)
        results = []
        lock = threading.Lock()

        def confirm_worker(so_id):
            sc = app.test_client()
            shdr, _ = _login(sc, "manager", "Manager@123", "manager")
            barrier.wait(timeout=5)
            res = sc.post(f"/api/orders/sales/{so_id}/confirm", headers=shdr)
            with lock:
                results.append((res.status_code, res.get_json()))

        t1 = threading.Thread(target=confirm_worker, args=(so_ids[0],))
        t2 = threading.Thread(target=confirm_worker, args=(so_ids[1],))
        t1.start()
        t2.start()
        t1.join(timeout=10)
        t2.join(timeout=10)

        codes = sorted(r[0] for r in results)
        assert codes[0] == 200 and codes[1] in (400, 409), results
        qty = query_one("SELECT quantity_on_hand FROM Inventory WHERE product_id = %s AND warehouse_id = 1", (prod_id,))["quantity_on_hand"]
        assert qty == 0
    finally:
        for sid in so_ids:
            admin_execute("DELETE FROM StockMovements WHERE reference_type = 'SalesOrder' AND reference_id = %s", (sid,))
            admin_execute("DELETE FROM SalesOrders WHERE so_id = %s", (sid,))
        admin_execute("DELETE FROM Alerts WHERE product_id = %s", (prod_id,))
        admin_execute("DELETE FROM Inventory WHERE product_id = %s", (prod_id,))
        admin_execute("DELETE FROM Products WHERE product_id = %s", (prod_id,))
        admin_execute("DELETE FROM AuditLog WHERE record_id LIKE %s", (f"{sku}%",))
