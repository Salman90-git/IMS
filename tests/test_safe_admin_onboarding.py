"""Real-MySQL integration tests for Safe Admin Onboarding against `stockroom_ims_test`.

Covers:
1. First-run /api/setup works once then returns 404 (with AuditLog creation).
2. Concurrent POST /api/setup requests create only one admin (one 201, one 404).
3. Non-admin roles cannot create or promote an admin (403).
4. Admin creating/promoting an admin requires re-entering own password (wrong password -> 403, rate limited -> 429)
   and writes AuditLog with the acting admin's username.
5. Last active approved admin cannot be deactivated, demoted, or deleted via Flask OR direct SQL triggers.
"""
from contextlib import contextmanager
from pathlib import Path
import threading
import uuid
import mysql.connector
import pytest

from app import create_app, limiter
from app.config import Config
from app.db import query_one
from tests.db_test_helpers import admin_execute, get_admin_connection


class SetupLiveConfig(Config):
    DB_NAME = "stockroom_ims_test"
    TESTING = False
    CSRF_ENABLED = True
    RATELIMIT_ENABLED = True


def _tag():
    return uuid.uuid4().hex[:8]


def _raw_conn():
    return get_admin_connection("stockroom_ims_test", autocommit=False)


def _restore_user_triggers(cur):
    sql = Path("database/migrations/005_safe_admin_onboarding.sql").read_text(encoding="utf-8")
    # Extract trigger bodies from migration 005 (after DELIMITER $$) cleanly
    after_delim = sql.split("DELIMITER $$", 1)[1].split("DELIMITER ;", 1)[0]
    blocks = [b.strip() for b in after_delim.split("$$") if b.strip()]
    cur.execute("DROP TRIGGER IF EXISTS trg_users_before_update")
    cur.execute("DROP TRIGGER IF EXISTS trg_users_before_delete")
    for block in blocks:
        if block.upper().startswith("CREATE TRIGGER"):
            cur.execute(block)


@contextmanager
def _zero_admins_temporarily():
    """Temporarily demote existing admins in stockroom_ims_test so /api/setup sees zero admins,
    while keeping triggers active during the test and restoring the seeded admin cleanly afterward."""
    conn = _raw_conn()
    cur = conn.cursor(dictionary=True)
    created_usernames = []
    cur.execute("SELECT user_id, username, role, is_active, approval_status FROM Users WHERE role = 'admin'")
    orig_admins = cur.fetchall()
    try:
        cur.execute("DROP TRIGGER IF EXISTS trg_users_before_update")
        cur.execute("UPDATE Users SET role = 'viewer', is_active = 0 WHERE role = 'admin'")
        _restore_user_triggers(cur)
        conn.commit()
        yield created_usernames
    finally:
        cur.execute("DROP TRIGGER IF EXISTS trg_users_before_update")
        cur.execute("DROP TRIGGER IF EXISTS trg_users_before_delete")
        for row in orig_admins:
            cur.execute(
                "UPDATE Users SET role = %s, is_active = %s, approval_status = %s WHERE user_id = %s",
                (row["role"], row["is_active"], row["approval_status"], row["user_id"]),
            )
            cur.execute("DELETE FROM AuditLog WHERE table_name = 'Users' AND record_id = %s AND audit_id > 0 ORDER BY audit_id DESC LIMIT 2", (row["username"],))
        for uname in created_usernames:
            cur.execute("DELETE FROM AuditLog WHERE table_name = 'Users' AND record_id = %s", (uname,))
            cur.execute("DELETE FROM Users WHERE username = %s", (uname,))
        _restore_user_triggers(cur)
        conn.commit()
        cur.close()
        conn.close()


def _cleanup_user(username):
    admin_execute("DELETE FROM AuditLog WHERE table_name = 'Users' AND record_id = %s", (username,))
    admin_execute("DELETE FROM Users WHERE username = %s", (username,))


def _login(client, username, password, role):
    res = client.post("/api/auth/login", json={"username": username, "password": password, "role": role})
    assert res.status_code == 200, res.get_json()
    return {"X-CSRF-Token": res.get_json()["csrf_token"]}, res.get_json()


@pytest.fixture()
def app():
    application = create_app(SetupLiveConfig)
    limiter.reset()
    return application


@pytest.fixture()
def client(app):
    return app.test_client()


def test_running_app_uses_limited_stockroom_app_user(app):
    """Prove via SELECT CURRENT_USER() inside the running app pool that Flask runs as stockroom_app, not root."""
    assert app.config["CURRENT_DB_USER"].startswith("stockroom_app@")
    with app.app_context():
        row = query_one("SELECT CURRENT_USER() AS db_user")
    assert row["db_user"].startswith("stockroom_app@")


def test_setup_returns_404_when_admin_already_exists(client):
    assert client.get("/api/setup").status_code == 404
    csrf = client.get("/api/auth/csrf").get_json()["csrf_token"]
    post_res = client.post(
        "/api/setup",
        headers={"X-CSRF-Token": csrf},
        json={
            "full_name": "Late Admin",
            "username": f"late_{_tag()}",
            "email": f"late_{_tag()}@stockroom.pk",
            "password": "Password9",
        },
    )
    assert post_res.status_code == 404


def test_setup_works_once_then_returns_404(client):
    tag = _tag()
    uname = f"firstadm_{tag}"
    with _zero_admins_temporarily() as created:
        created.append(uname)
        status_res = client.get("/api/setup")
        assert status_res.status_code == 200
        assert status_res.get_json()["setup_needed"] is True
        hdr = {"X-CSRF-Token": status_res.get_json()["csrf_token"]}

        create_res = client.post(
            "/api/setup",
            headers=hdr,
            json={
                "full_name": "First Admin",
                "username": uname,
                "email": f"{uname}@stockroom.pk",
                "password": "FirstAdmin9",
            },
        )
        assert create_res.status_code == 201
        assert create_res.get_json()["role"] == "admin"

        # Immediately locked afterward (GET and POST return 404)
        assert client.get("/api/setup").status_code == 404
        again = client.post(
            "/api/setup",
            headers={"X-CSRF-Token": create_res.get_json()["csrf_token"]},
            json={
                "full_name": "Second Wannabe",
                "username": f"second_{tag}",
                "email": f"second_{tag}@stockroom.pk",
                "password": "Password9",
            },
        )
        assert again.status_code == 404

        audit = query_one(
            "SELECT action, changed_by_username, new_values FROM AuditLog WHERE table_name = 'Users' AND record_id = %s ORDER BY audit_id DESC LIMIT 1",
            (uname,),
        )
        assert audit is not None
        assert audit["action"] == "INSERT"
        assert audit["changed_by_username"] == uname
        assert "password_hash" not in str(audit["new_values"])


def test_concurrent_setup_creates_only_one_admin(app):
    tag = _tag()
    u1, u2 = f"conc_a_{tag}", f"conc_b_{tag}"
    with _zero_admins_temporarily() as created:
        created.extend([u1, u2])
        c1, c2 = app.test_client(), app.test_client()
        h1 = {"X-CSRF-Token": c1.get("/api/setup").get_json()["csrf_token"]}
        h2 = {"X-CSRF-Token": c2.get("/api/setup").get_json()["csrf_token"]}

        barrier = threading.Barrier(2)
        results = []

        def worker(cli, hdr, uname):
            barrier.wait(timeout=5)
            r = cli.post(
                "/api/setup",
                headers=hdr,
                json={
                    "full_name": f"Concurrent {uname}",
                    "username": uname,
                    "email": f"{uname}@stockroom.pk",
                    "password": "Password9",
                },
            )
            results.append((uname, r.status_code, r.get_json()))

        t1 = threading.Thread(target=worker, args=(c1, h1, u1))
        t2 = threading.Thread(target=worker, args=(c2, h2, u2))
        t1.start()
        t2.start()
        t1.join(timeout=15)
        t2.join(timeout=15)

        statuses = sorted(r[1] for r in results)
        assert statuses == [201, 404], f"Unexpected concurrent statuses: {results}"
        cnt = query_one(
            "SELECT COUNT(*) AS cnt FROM Users WHERE role = 'admin' AND approval_status = 'approved' AND is_active = 1"
        )
        assert int(cnt["cnt"]) == 1


def test_non_admin_cannot_create_or_promote_admin(app):
    for uname, pw, role in (
        ("manager", "Manager@123", "manager"),
        ("staff", "Staff@123", "warehouse_staff"),
        ("viewer", "Viewer@123", "viewer"),
        ("customer", "Customer@123", "customer"),
    ):
        c = app.test_client()
        hdr, _ = _login(c, uname, pw, role)
        r_create = c.post(
            "/api/users",
            headers=hdr,
            json={
                "full_name": "Rogue",
                "username": f"rogue_{_tag()}",
                "email": f"rogue_{_tag()}@stockroom.pk",
                "role": "admin",
                "password": "Password9",
                "admin_password": pw,
            },
        )
        assert r_create.status_code == 403
        r_prom = c.put(
            "/api/users/2",
            headers=hdr,
            json={"full_name": "Ayesha Khan", "email": "manager@stockroom.pk", "role": "admin", "admin_password": pw},
        )
        assert r_prom.status_code == 403


def test_admin_create_and_promote_requires_password_rate_limit_and_audit(client):
    tag = _tag()
    new_adm = f"adm2_{tag}"
    prom_user = f"prom_{tag}"
    try:
        hdr, _ = _login(client, "admin", "Admin@123", "admin")

        # Missing or wrong re-entered admin password -> 403
        missing = client.post(
            "/api/users",
            headers=hdr,
            json={
                "full_name": "Second Admin",
                "username": new_adm,
                "email": f"{new_adm}@stockroom.pk",
                "role": "admin",
                "password": "Password9",
            },
        )
        assert missing.status_code == 403

        wrong = client.post(
            "/api/users",
            headers=hdr,
            json={
                "full_name": "Second Admin",
                "username": new_adm,
                "email": f"{new_adm}@stockroom.pk",
                "role": "admin",
                "password": "Password9",
                "admin_password": "WrongPassword",
            },
        )
        assert wrong.status_code == 403
        assert query_one("SELECT user_id FROM Users WHERE username = %s", (new_adm,)) is None

        # Valid admin creation succeeds and logs AuditLog
        ok_add = client.post(
            "/api/users",
            headers=hdr,
            json={
                "full_name": "Second Admin",
                "username": new_adm,
                "email": f"{new_adm}@stockroom.pk",
                "role": "admin",
                "password": "Password9",
                "admin_password": "Admin@123",
            },
        )
        assert ok_add.status_code == 201
        add_audit = query_one(
            "SELECT action, changed_by_username FROM AuditLog WHERE table_name = 'Users' AND record_id = %s ORDER BY audit_id DESC LIMIT 1",
            (new_adm,),
        )
        assert add_audit["action"] == "INSERT"
        assert add_audit["changed_by_username"] == "admin"

        # Create normal viewer then promote -> wrong pw fails, right pw succeeds & writes AuditLog
        v_res = client.post(
            "/api/users",
            headers=hdr,
            json={
                "full_name": "Promotee",
                "username": prom_user,
                "email": f"{prom_user}@stockroom.pk",
                "role": "viewer",
                "password": "Password9",
            },
        )
        assert v_res.status_code == 201
        prom_id = v_res.get_json()["id"]

        bad_prom = client.put(
            f"/api/users/{prom_id}",
            headers=hdr,
            json={
                "full_name": "Promotee",
                "email": f"{prom_user}@stockroom.pk",
                "role": "admin",
                "admin_password": "Nope",
            },
        )
        assert bad_prom.status_code == 403

        ok_prom = client.put(
            f"/api/users/{prom_id}",
            headers=hdr,
            json={
                "full_name": "Promotee",
                "email": f"{prom_user}@stockroom.pk",
                "role": "admin",
                "admin_password": "Admin@123",
            },
        )
        assert ok_prom.status_code == 200
        prom_audit = query_one(
            "SELECT action, changed_by_username, new_values FROM AuditLog WHERE table_name = 'Users' AND record_id = %s AND action = 'UPDATE' ORDER BY audit_id DESC LIMIT 1",
            (prom_user,),
        )
        assert prom_audit is not None
        assert prom_audit["changed_by_username"] == "admin"
        assert '"admin"' in str(prom_audit["new_values"])
    finally:
        _cleanup_user(new_adm)
        _cleanup_user(prom_user)


def test_admin_elevation_password_check_is_rate_limited(client):
    hdr, _ = _login(client, "admin", "Admin@123", "admin")
    payload = {
        "full_name": "Rate Test",
        "username": f"rate_{_tag()}",
        "email": f"rate_{_tag()}@stockroom.pk",
        "role": "admin",
        "password": "Password9",
        "admin_password": "WrongPassword",
    }
    for _ in range(5):
        r = client.post("/api/users", headers=hdr, json=payload)
        assert r.status_code == 403
    limited = client.post("/api/users", headers=hdr, json=payload)
    assert limited.status_code == 429


def test_last_admin_cannot_be_deactivated_demoted_or_deleted(client):
    hdr, me = _login(client, "admin", "Admin@123", "admin")
    admin_id = me["user_id"]

    # Flask server checks block demoting or deactivating the last active admin
    demote = client.put(
        f"/api/users/{admin_id}",
        headers=hdr,
        json={"full_name": "Salman Hassan", "email": "admin@stockroom.pk", "role": "manager", "active": True},
    )
    assert demote.status_code == 409
    assert "last active admin" in demote.get_json()["error"].lower()

    deact = client.put(
        f"/api/users/{admin_id}",
        headers=hdr,
        json={"full_name": "Salman Hassan", "email": "admin@stockroom.pk", "role": "admin", "active": False},
    )
    assert deact.status_code == 409
    assert "last active admin" in deact.get_json()["error"].lower()

    # MySQL DB triggers also block direct SQL demotion, deactivation, and deletion
    conn = _raw_conn()
    cur = conn.cursor()
    try:
        for sql_stmt in (
            f"UPDATE Users SET is_active = 0 WHERE user_id = {admin_id}",
            f"UPDATE Users SET role = 'viewer' WHERE user_id = {admin_id}",
            f"DELETE FROM Users WHERE user_id = {admin_id}",
        ):
            with pytest.raises(mysql.connector.Error) as exc_info:
                cur.execute(sql_stmt)
            assert exc_info.value.errno == 1644
            assert "last active admin" in exc_info.value.msg.lower()
            conn.rollback()
    finally:
        cur.close()
        conn.close()
