"""Real-MySQL integration tests for role-verified login, self-registration, rate limiting, and admin approval.

Runs directly against the live `stockroom_ims` MySQL database (no mocks).
Every test cleans up only the temporary user rows it creates so existing seeded data stays intact.
"""
import uuid
import pytest

from app import create_app, limiter
from app.config import Config
from app.db import query_one
from tests.db_test_helpers import admin_execute


class LiveTestConfig(Config):
    """Uses the isolated stockroom_ims_test DB, real CSRF validation, and real Flask-Limiter."""
    DB_NAME = "stockroom_ims_test"
    TESTING = False
    CSRF_ENABLED = True
    RATELIMIT_ENABLED = True


def _unique_tag():
    return uuid.uuid4().hex[:8]


def _cleanup_user(username):
    """Remove only temporary test users and their test audit entries (via *_test admin helper)."""
    admin_execute("DELETE FROM AuditLog WHERE table_name = 'Users' AND record_id = %s", (username,))
    admin_execute("DELETE FROM Users WHERE username = %s", (username,))


def _csrf_headers(client):
    res = client.get("/api/auth/csrf")
    assert res.status_code == 200
    token = res.get_json()["csrf_token"]
    return {"X-CSRF-Token": token}, res.get_json()["warehouses"]


@pytest.fixture()
def app():
    application = create_app(LiveTestConfig)
    # Reset limiter storage between tests so rate-limit tests stay deterministic
    limiter.reset()
    return application


@pytest.fixture()
def client(app):
    return app.test_client()


def test_role_mismatch_rejected_and_no_session_created(client):
    # staff is warehouse_staff; picking Manager must fail with 403 and create no session
    res = client.post(
        "/api/auth/login",
        json={"username": "staff", "password": "Staff@123", "role": "manager"},
    )
    assert res.status_code == 403
    assert res.get_json()["error"] == "This account is not a Manager account. Pick your correct role."
    assert client.get("/api/auth/me").status_code == 401


def test_wrong_password_gives_generic_error_without_role_or_status_leak(client):
    res = client.post(
        "/api/auth/login",
        json={"username": "staff", "password": "WrongPassword9", "role": "manager"},
    )
    assert res.status_code == 401
    assert res.get_json()["error"] == "Wrong username or password."


def test_register_cannot_request_admin(client):
    hdr, _ = _csrf_headers(client)
    tag = _unique_tag()
    res = client.post(
        "/api/auth/register",
        headers=hdr,
        json={
            "full_name": "Test Admin Wannabe",
            "username": f"tadm_{tag}",
            "email": f"tadm_{tag}@stockroom.pk",
            "password": "Password123",
            "requested_role": "admin",
        },
    )
    assert res.status_code == 400
    assert "only available for Manager, Warehouse staff, or Viewer" in res.get_json()["error"]


def test_register_pending_login_blocked_then_approve_then_login_works(client):
    tag = _unique_tag()
    uname = f"tstaff_{tag}"
    email = f"tstaff_{tag}@stockroom.pk"
    try:
        hdr, warehouses = _csrf_headers(client)
        assert "Lahore" in warehouses

        # 1. Register creates a pending user
        reg = client.post(
            "/api/auth/register",
            headers=hdr,
            json={
                "full_name": "Tariq Test",
                "username": uname,
                "email": email,
                "password": "Password123",
                "requested_role": "warehouse_staff",
                "warehouse": "Lahore",
            },
        )
        assert reg.status_code == 201
        assert "Request sent" in reg.get_json()["message"]

        row = query_one("SELECT user_id, approval_status, is_active, requested_role FROM Users WHERE username = %s", (uname,))
        assert row is not None
        assert row["approval_status"] == "pending"
        assert row["is_active"] == 0
        assert row["requested_role"] == "warehouse_staff"

        # 2. Pending user cannot log in (even with right password & role)
        pending_login = client.post(
            "/api/auth/login",
            json={"username": uname, "password": "Password123", "role": "warehouse_staff"},
        )
        assert pending_login.status_code == 403
        assert "pending admin approval" in pending_login.get_json()["error"].lower()

        # 3. Non-admin (manager) cannot view pending list or approve
        mgr = client.post("/api/auth/login", json={"username": "manager", "password": "Manager@123", "role": "manager"})
        assert mgr.status_code == 200
        mgr_hdr = {"X-CSRF-Token": mgr.get_json()["csrf_token"]}
        assert client.get("/api/users?status=pending").status_code == 403
        assert client.post(f"/api/users/{row['user_id']}/approve", headers=mgr_hdr, json={"role": "viewer"}).status_code == 403
        client.post("/api/auth/logout", headers=mgr_hdr)

        # 4. Admin lists pending & approves (switching final warehouse to Karachi Main)
        adm = client.post("/api/auth/login", json={"username": "admin", "password": "Admin@123", "role": "admin"})
        assert adm.status_code == 200
        adm_hdr = {"X-CSRF-Token": adm.get_json()["csrf_token"]}

        pend_list = client.get("/api/users?status=pending").get_json()
        assert any(u["username"] == uname for u in pend_list)

        app_res = client.post(
            f"/api/users/{row['user_id']}/approve",
            headers=adm_hdr,
            json={"role": "warehouse_staff", "warehouse": "Karachi Main"},
        )
        assert app_res.status_code == 200
        client.post("/api/auth/logout", headers=adm_hdr)

        # 5. Approved user can now sign in with matching role and receives updated warehouse
        ok_login = client.post(
            "/api/auth/login",
            json={"username": uname, "password": "Password123", "role": "warehouse_staff"},
        )
        assert ok_login.status_code == 200
        assert ok_login.get_json()["warehouse"] == "Karachi Main"
    finally:
        _cleanup_user(uname)


def test_reject_blocks_login_with_reason(client):
    tag = _unique_tag()
    uname = f"trej_{tag}"
    try:
        hdr, _ = _csrf_headers(client)
        reg = client.post(
            "/api/auth/register",
            headers=hdr,
            json={
                "full_name": "Reject Test",
                "username": uname,
                "email": f"{uname}@stockroom.pk",
                "password": "Password123",
                "requested_role": "viewer",
            },
        )
        assert reg.status_code == 201
        row = query_one("SELECT user_id FROM Users WHERE username = %s", (uname,))

        adm = client.post("/api/auth/login", json={"username": "admin", "password": "Admin@123", "role": "admin"})
        adm_hdr = {"X-CSRF-Token": adm.get_json()["csrf_token"]}
        rej = client.post(
            f"/api/users/{row['user_id']}/reject",
            headers=adm_hdr,
            json={"reason": "Not on Karachi staff roster"},
        )
        assert rej.status_code == 200
        client.post("/api/auth/logout", headers=adm_hdr)

        blocked = client.post(
            "/api/auth/login",
            json={"username": uname, "password": "Password123", "role": "viewer"},
        )
        assert blocked.status_code == 403
        assert "rejected" in blocked.get_json()["error"].lower()
        assert "Not on Karachi staff roster" in blocked.get_json()["error"]
    finally:
        _cleanup_user(uname)


def test_register_is_rate_limited(client):
    hdr, _ = _csrf_headers(client)
    # Limiter on /api/auth/register is 5 per minute; send 5 invalid requests + 6th triggers 429
    for _ in range(5):
        r = client.post("/api/auth/register", headers=hdr, json={})
        assert r.status_code == 400
    limited = client.post("/api/auth/register", headers=hdr, json={})
    assert limited.status_code == 429
