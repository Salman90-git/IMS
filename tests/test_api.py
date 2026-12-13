"""Pytest suite for the StockRoom Flask API (auth, RBAC, warehouse scoping, orders, stock ops, CSRF)."""
import pytest
from mysql.connector import Error as MySQLError

from app import create_app
from app.auth import hash_password
from app.config import TestingConfig


class CSRFTestingConfig(TestingConfig):
    CSRF_ENABLED = True


USERS = {
    "admin": {
        "user_id": 1,
        "username": "admin",
        "full_name": "Salman Hassan",
        "role": "admin",
        "password_hash": hash_password("Admin@123"),
        "assigned_warehouse_id": None,
        "warehouse_name": None,
        "is_active": 1,
        "approval_status": "approved",
        "rejection_reason": None,
    },
    "manager": {
        "user_id": 2,
        "username": "manager",
        "full_name": "Ayesha Khan",
        "role": "manager",
        "password_hash": hash_password("Manager@123"),
        "assigned_warehouse_id": 1,
        "warehouse_name": "Karachi Main",
        "is_active": 1,
        "approval_status": "approved",
        "rejection_reason": None,
    },
    "staff": {
        "user_id": 3,
        "username": "staff",
        "full_name": "Bilal Ahmed",
        "role": "warehouse_staff",
        "password_hash": hash_password("Staff@123"),
        "assigned_warehouse_id": 2,
        "warehouse_name": "Lahore",
        "is_active": 1,
        "approval_status": "approved",
        "rejection_reason": None,
    },
    "viewer": {
        "user_id": 4,
        "username": "viewer",
        "full_name": "Sara Malik",
        "role": "viewer",
        "password_hash": hash_password("Viewer@123"),
        "assigned_warehouse_id": None,
        "warehouse_name": None,
        "is_active": 1,
        "approval_status": "approved",
        "rejection_reason": None,
    },
    "inactive": {
        "user_id": 5,
        "username": "inactive",
        "full_name": "Old User",
        "role": "viewer",
        "password_hash": hash_password("Pass@123"),
        "assigned_warehouse_id": None,
        "warehouse_name": None,
        "is_active": 0,
        "approval_status": "approved",
        "rejection_reason": None,
    },
}


@pytest.fixture()
def app():
    return create_app(TestingConfig)


@pytest.fixture()
def client(app):
    return app.test_client()


def login_as(client, monkeypatch, username, password):
    from app.api import auth_routes

    auth_routes._failed_attempts.clear()
    monkeypatch.setattr(auth_routes, "query_one", lambda sql, params=(): USERS.get(params[0]))
    role = USERS[username]["role"]
    return client.post("/api/auth/login", json={"username": username, "password": password, "role": role})


def test_me_requires_auth(client):
    res = client.get("/api/auth/me")
    assert res.status_code == 401
    assert "error" in res.get_json()


def test_login_and_lockout(client, monkeypatch):
    from app.api import auth_routes

    auth_routes._failed_attempts.clear()
    monkeypatch.setattr(auth_routes, "query_one", lambda sql, params=(): USERS.get(params[0]))

    ok = client.post("/api/auth/login", json={"username": "admin", "password": "Admin@123", "role": "admin"})
    assert ok.status_code == 200
    body = ok.get_json()
    assert body["role"] == "admin"
    assert "csrf_token" in body

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.get_json()["username"] == "admin"

    # Inactive user rejected
    inact = client.post("/api/auth/login", json={"username": "inactive", "password": "Pass@123", "role": "viewer"})
    assert inact.status_code == 403

    # 5 bad attempts trigger lockout (423)
    for _ in range(4):
        bad = client.post("/api/auth/login", json={"username": "manager", "password": "wrong", "role": "manager"})
        assert bad.status_code == 401
    locked = client.post("/api/auth/login", json={"username": "manager", "password": "wrong", "role": "manager"})
    assert locked.status_code == 423


def test_role_permissions_matrix(client, monkeypatch):
    from app.api import admin_routes, inventory_routes, orders_routes, reports_routes

    # Mock minimal read queries
    monkeypatch.setattr(admin_routes, "query_all", lambda sql, params=(): [])
    monkeypatch.setattr(inventory_routes, "query_all", lambda sql, params=(): [])
    monkeypatch.setattr(inventory_routes, "query_one", lambda sql, params=(): {"cnt": 0, "val": 0})
    monkeypatch.setattr(orders_routes, "query_all", lambda sql, params=(): [])
    monkeypatch.setattr(reports_routes, "query_all", lambda sql, params=(): [])

    # Viewer: allowed on reports/products/orders read, denied on mutations & admin
    login_as(client, monkeypatch, "viewer", "Viewer@123")
    assert client.get("/api/reports").status_code == 200
    assert client.get("/api/orders/purchase").status_code == 200
    assert client.get("/api/users").status_code == 403
    assert client.get("/api/audit-log").status_code == 403
    assert client.get("/api/alerts").status_code == 403
    assert client.post("/api/products", json={"sku": "X", "name": "N", "category": "C", "cost": 10, "price": 20, "reorder": 5}).status_code == 403
    assert client.post("/api/orders/sales", json={"party": "P", "warehouse": "Lahore", "items": [{"product_id": 1, "qty": 1}]}).status_code == 403

    # Warehouse staff: denied on POs, reports, products write, users, audit-log
    login_as(client, monkeypatch, "staff", "Staff@123")
    assert client.get("/api/orders/purchase").status_code == 403
    assert client.get("/api/reports").status_code == 403
    assert client.get("/api/users").status_code == 403
    assert client.get("/api/audit-log").status_code == 403
    assert client.get("/api/alerts").status_code == 200
    assert client.get("/api/orders/sales").status_code == 200

    # Manager: allowed on POs, products, reports; denied on admin routes
    login_as(client, monkeypatch, "manager", "Manager@123")
    assert client.get("/api/orders/purchase").status_code == 200
    assert client.get("/api/reports").status_code == 200
    assert client.get("/api/users").status_code == 403
    assert client.get("/api/audit-log").status_code == 403

    # Admin: allowed on users & audit log
    login_as(client, monkeypatch, "admin", "Admin@123")
    assert client.get("/api/users").status_code == 200
    assert client.get("/api/audit-log").status_code == 200


def test_warehouse_staff_scoping(client, monkeypatch):
    from app.api import inventory_routes, orders_routes

    login_as(client, monkeypatch, "staff", "Staff@123")  # assigned warehouse = Lahore (id 2)

    # Cannot transfer OUT of Karachi Main (only Lahore)
    res = client.post("/api/stock/transfer", json={"product_id": 1, "from": "Karachi Main", "to": "Lahore", "qty": 2})
    assert res.status_code == 403
    assert "Lahore" in res.get_json()["error"]

    # Cannot adjust stock at Islamabad
    res2 = client.post("/api/stock/adjust", json={"product_id": 1, "warehouse": "Islamabad", "change": -1, "reason": "Damaged"})
    assert res2.status_code == 403

    # Cannot resolve alert belonging to warehouse_id=1
    monkeypatch.setattr(inventory_routes, "query_one", lambda sql, params=(): {"alert_id": 9, "warehouse_id": 1})
    res3 = client.post("/api/alerts/9/resolve")
    assert res3.status_code == 403

    # Cannot create sales order for Karachi Main
    res4 = client.post("/api/orders/sales", json={"party": "Metro Builders", "warehouse": "Karachi Main", "items": [{"product_id": 1, "qty": 1}]})
    assert res4.status_code == 403

    # Cannot confirm sales order belonging to warehouse_id=1
    monkeypatch.setattr(orders_routes, "query_one", lambda sql, params=(): {"so_id": 5, "warehouse_id": 1})
    res5 = client.post("/api/orders/sales/5/confirm")
    assert res5.status_code == 403


def test_create_and_receive_purchase_order(client, monkeypatch):
    from app.api import orders_routes

    login_as(client, monkeypatch, "manager", "Manager@123")
    calls = []

    def fake_q1(sql, params=()):
        if "FROM Warehouses" in sql:
            return {"warehouse_id": 1}
        if "FROM Suppliers" in sql:
            return {"supplier_id": 1}
        return None

    def fake_proc(name, args):
        calls.append((name, args))
        if name == "create_purchase_order":
            return (args[0], args[1], args[2], args[3], 42, "PO-2026-0042"), []
        return args, []

    monkeypatch.setattr(orders_routes, "query_one", fake_q1)
    monkeypatch.setattr(orders_routes, "call_proc", fake_proc)

    create_res = client.post(
        "/api/orders/purchase",
        json={"party": "Al-Noor Traders", "warehouse": "Karachi Main", "items": [{"product_id": 1, "qty": 25}]},
    )
    assert create_res.status_code == 201
    assert create_res.get_json()["no"] == "PO-2026-0042"
    assert calls[0][0] == "create_purchase_order"

    recv_res = client.post("/api/orders/purchase/42/receive")
    assert recv_res.status_code == 200
    assert calls[1] == ("receive_purchase_order", (42,))


def test_confirm_sales_order_insufficient_stock_friendly_error(client, monkeypatch):
    from app.api import orders_routes

    login_as(client, monkeypatch, "manager", "Manager@123")
    monkeypatch.setattr(orders_routes, "query_one", lambda sql, params=(): {"so_id": 8, "warehouse_id": 3})

    def raise_signal(name, args):
        raise MySQLError(
            msg="Insufficient stock for Steel Bolt M8 at Islamabad: 20 available, 500 requested.",
            errno=1644,
        )

    monkeypatch.setattr(orders_routes, "call_proc", raise_signal)

    res = client.post("/api/orders/sales/8/confirm")
    assert res.status_code == 400
    assert "Insufficient stock for Steel Bolt M8" in res.get_json()["error"]


def test_transfer_and_adjust_procedures(client, monkeypatch):
    from app.api import inventory_routes

    login_as(client, monkeypatch, "staff", "Staff@123")  # Lahore (id 2)
    calls = []

    def fake_q1(sql, params=()):
        if params == ("Lahore",):
            return {"warehouse_id": 2}
        if params == ("Islamabad",):
            return {"warehouse_id": 3}
        return None

    monkeypatch.setattr(inventory_routes, "query_one", fake_q1)
    monkeypatch.setattr(inventory_routes, "call_proc", lambda name, args: (calls.append((name, args)) or (args, [])))

    tr = client.post("/api/stock/transfer", json={"product_id": 1, "from": "Lahore", "to": "Islamabad", "qty": 5})
    assert tr.status_code == 200
    assert calls[0] == ("transfer_stock", (1, 2, 3, 5, 3))

    adj = client.post("/api/stock/adjust", json={"product_id": 1, "warehouse": "Lahore", "change": -2, "reason": "Damaged"})
    assert adj.status_code == 200
    assert calls[1] == ("adjust_stock", (1, 2, -2, "Damaged", 3))


def test_csrf_enforced_when_enabled(monkeypatch):
    app = create_app(CSRFTestingConfig)
    client = app.test_client()
    login_res = login_as(client, monkeypatch, "admin", "Admin@123")
    csrf = login_res.get_json()["csrf_token"]

    # Missing header -> 403
    no_hdr = client.post("/api/auth/logout")
    assert no_hdr.status_code == 403

    # Valid header -> 200
    ok_hdr = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert ok_hdr.status_code == 200
