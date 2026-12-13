"""Real-MySQL tests verifying role_customer least-privilege grants and view-level tenant isolation.

Runs strictly against `stockroom_ims_test` (never touches `stockroom_ims`).
"""
import json
import secrets
import uuid
import mysql.connector
import pytest

from app.config import Config
from tests.db_test_helpers import assert_test_db_name, get_admin_connection


def _connect(user=None, password=None, db="stockroom_ims_test"):
    assert_test_db_name(db)
    return mysql.connector.connect(
        host=Config.DB_HOST,
        port=Config.DB_PORT,
        user=user or Config.DB_USER,
        password=password if password is not None else Config.DB_PASSWORD,
        database=db,
    )


def test_role_customer_mysql_user_least_privilege():
    """Connect as a MySQL user holding ONLY role_customer on stockroom_ims_test and verify
    allowed views/procedures succeed while direct table reads and staff procedures fail with 1142."""
    tag = uuid.uuid4().hex[:8]
    db_user = f"cust_ro_{tag}"
    db_pass = secrets.token_urlsafe(16)
    uname = f"ro_cust_{tag}"
    email = f"ro_{tag}@stockroom.pk"

    admin_conn = get_admin_connection("stockroom_ims_test")
    acur = admin_conn.cursor()
    try:
        acur.execute(f"CREATE USER '{db_user}'@'127.0.0.1' IDENTIFIED BY %s", (db_pass,))
        acur.execute(f"CREATE USER '{db_user}'@'localhost' IDENTIFIED BY %s", (db_pass,))
        acur.execute(f"GRANT 'role_customer' TO '{db_user}'@'127.0.0.1', '{db_user}'@'localhost'")
        acur.execute(f"SET DEFAULT ROLE 'role_customer' TO '{db_user}'@'127.0.0.1', '{db_user}'@'localhost'")
        admin_conn.commit()

        cconn = _connect(user=db_user, password=db_pass, db="stockroom_ims_test")
        ccur = cconn.cursor(dictionary=True)
        try:
            # 1. Allowed SELECTs on customer views
            ccur.execute("SELECT id, sku, name, availability FROM v_shop_catalog LIMIT 3")
            assert len(ccur.fetchall()) > 0

            ccur.execute("SELECT id, no, status FROM v_customer_my_orders")
            assert ccur.fetchall() == []

            # 2. Allowed EXECUTE on the three customer procedures
            out_reg = ccur.callproc(
                "register_customer",
                ("Role Customer", uname, email, "+92-300-0000001", "Karachi", "pbkdf2:sha256:260000:s:h", 0, 0),
            )
            vals = tuple(out_reg.values()) if isinstance(out_reg, dict) else out_reg
            uid, cid = int(vals[6]), int(vals[7])

            ccur.execute("SET @current_user_id = %s, @current_username = %s, @current_customer_id = %s", (uid, uname, cid))
            out_ord = ccur.callproc("place_customer_order", (cid, uid, json.dumps([{"product_id": 1, "qty": 1}]), 0, ""))
            ovals = tuple(out_ord.values()) if isinstance(out_ord, dict) else out_ord
            so_id = int(ovals[3])

            ccur.callproc("cancel_customer_order", (so_id, cid))

            # 3. DENIED direct SELECT on internal tables
            for table in ("Users", "Products", "Inventory", "SalesOrders", "AuditLog"):
                with pytest.raises(mysql.connector.Error) as exc_info:
                    ccur.execute(f"SELECT * FROM {table} LIMIT 1")
                assert exc_info.value.errno == 1142, f"Expected 1142 on {table}, got {exc_info.value}"

            # 4. DENIED EXECUTE on staff stored procedures
            for proc_call in (
                ("create_sales_order", (cid, 1, "[]", uid, 0, "")),
                ("confirm_sales_order", (so_id,)),
                ("transfer_stock", (1, 1, 2, 1, uid)),
                ("adjust_stock", (1, 1, 1, "x", uid)),
            ):
                with pytest.raises(mysql.connector.Error) as exc_info:
                    ccur.callproc(proc_call[0], proc_call[1])
                assert exc_info.value.errno == 1370, f"Expected 1370 on {proc_call[0]}, got {exc_info.value}"
        finally:
            ccur.close()
            cconn.close()
    finally:
        # Clean up test user & test order rows in stockroom_ims_test
        acur.execute(f"DROP USER IF EXISTS '{db_user}'@'127.0.0.1', '{db_user}'@'localhost'")
        acur.execute("DELETE FROM SalesOrders WHERE customer_id IN (SELECT customer_id FROM Customers WHERE email = %s)", (email,))
        acur.execute("DELETE FROM Users WHERE username = %s", (uname,))
        acur.execute("DELETE FROM Customers WHERE email = %s", (email,))
        acur.execute("DELETE FROM AuditLog WHERE changed_by_username = %s OR record_id IN (%s, %s)", (uname, uname, email))
        admin_conn.commit()
        acur.close()
        admin_conn.close()


def test_customer_views_return_zero_when_unset_and_isolate_two_customers():
    """Verify v_customer_my_orders and v_customer_my_order_items return 0 rows when
    @current_customer_id is NULL, and strictly isolate Customer A from Customer B."""
    tag = uuid.uuid4().hex[:8]
    u_a, e_a = f"ca_{tag}", f"ca_{tag}@stockroom.pk"
    u_b, e_b = f"cb_{tag}", f"cb_{tag}@stockroom.pk"

    conn = _connect()
    cur = conn.cursor(dictionary=True)
    try:
        out_a = cur.callproc("register_customer", ("Customer A", u_a, e_a, "", "", "pbkdf2:sha256:260000:s:a", 0, 0))
        va = tuple(out_a.values()) if isinstance(out_a, dict) else out_a
        uid_a, cid_a = int(va[6]), int(va[7])

        out_b = cur.callproc("register_customer", ("Customer B", u_b, e_b, "", "", "pbkdf2:sha256:260000:s:b", 0, 0))
        vb = tuple(out_b.values()) if isinstance(out_b, dict) else out_b
        uid_b, cid_b = int(vb[6]), int(vb[7])

        o_a = cur.callproc("place_customer_order", (cid_a, uid_a, json.dumps([{"product_id": 1, "qty": 1}]), 0, ""))
        so_a = int((tuple(o_a.values()) if isinstance(o_a, dict) else o_a)[3])

        o_b = cur.callproc("place_customer_order", (cid_b, uid_b, json.dumps([{"product_id": 3, "qty": 2}]), 0, ""))
        so_b = int((tuple(o_b.values()) if isinstance(o_b, dict) else o_b)[3])

        # 1. @current_customer_id IS NULL -> ZERO rows
        cur.execute("SET @current_customer_id = NULL")
        cur.execute("SELECT * FROM v_customer_my_orders")
        assert cur.fetchall() == []
        cur.execute("SELECT * FROM v_customer_my_order_items")
        assert cur.fetchall() == []

        # 2. @current_customer_id = Customer A -> only Customer A's order & items
        cur.execute("SET @current_customer_id = %s", (cid_a,))
        cur.execute("SELECT id, customer_id FROM v_customer_my_orders")
        rows_a = cur.fetchall()
        assert [r["id"] for r in rows_a] == [so_a]
        cur.execute("SELECT so_id, product_id FROM v_customer_my_order_items")
        items_a = cur.fetchall()
        assert all(it["so_id"] == so_a for it in items_a) and len(items_a) == 1

        # 3. @current_customer_id = Customer B -> only Customer B's order & items
        cur.execute("SET @current_customer_id = %s", (cid_b,))
        cur.execute("SELECT id, customer_id FROM v_customer_my_orders")
        rows_b = cur.fetchall()
        assert [r["id"] for r in rows_b] == [so_b]
        cur.execute("SELECT so_id, product_id FROM v_customer_my_order_items")
        items_b = cur.fetchall()
        assert all(it["so_id"] == so_b for it in items_b) and len(items_b) == 1
    finally:
        cur.close()
        conn.close()
        adm = get_admin_connection("stockroom_ims_test")
        acur = adm.cursor()
        try:
            acur.execute("DELETE FROM SalesOrders WHERE customer_id IN (SELECT customer_id FROM Customers WHERE email IN (%s, %s))", (e_a, e_b))
            acur.execute("DELETE FROM Users WHERE username IN (%s, %s)", (u_a, u_b))
            acur.execute("DELETE FROM Customers WHERE email IN (%s, %s)", (e_a, e_b))
            acur.execute("DELETE FROM AuditLog WHERE changed_by_username IN (%s, %s) OR record_id IN (%s, %s, %s, %s)", (u_a, u_b, u_a, u_b, e_a, e_b))
            adm.commit()
        finally:
            acur.close()
            adm.close()


def test_admin_test_helper_refuses_non_test_database():
    """Privileged test helpers must strictly refuse any target DB not ending in '_test'."""
    with pytest.raises(RuntimeError, match="_test"):
        get_admin_connection("stockroom_ims")
