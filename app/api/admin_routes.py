"""Admin-only endpoints: Audit Log, User Management, and Pending Registration Approvals."""
import json
import re
from flask import jsonify, request

from .. import limiter
from ..auth import current_user, hash_password, role_required, verify_password
from ..db import call_proc, execute, query_all, query_one
from . import api_bp

STAFF_ROLES = ("admin", "manager", "warehouse_staff", "viewer")
ALL_ROLES = ("admin", "manager", "warehouse_staff", "viewer", "customer")


def _is_non_admin_user_action():
    data = request.get_json(silent=True) or {}
    return (data.get("role") or "").strip() != "admin"


def _verify_admin_password_step(data):
    """Verify the acting admin re-entered their own password before granting admin privileges."""
    admin_password = data.get("admin_password") or ""
    if not admin_password:
        return jsonify(error="Enter your current admin password to create or promote an admin."), 403
    me = current_user()
    row = query_one("SELECT password_hash FROM Users WHERE user_id = %s", (me["user_id"],))
    if not row or not verify_password(row["password_hash"], admin_password):
        return jsonify(error="Your admin password is incorrect."), 403
    return None


def _parse_json_col(val):
    if val is None or isinstance(val, (dict, list)):
        return val
    try:
        return json.loads(val)
    except Exception:
        return val


@api_bp.get("/audit-log")
@role_required("admin")
def audit_log():
    where_parts = []
    params = []

    table = (request.args.get("table") or "").strip()
    if table:
        where_parts.append("table_name = %s")
        params.append(table)

    action = (request.args.get("action") or "").strip()
    if action:
        where_parts.append("action = %s")
        params.append(action)

    date_from = (request.args.get("from") or "").strip()
    if date_from:
        where_parts.append("DATE(changed_at) >= %s")
        params.append(date_from)

    date_to = (request.args.get("to") or "").strip()
    if date_to:
        where_parts.append("DATE(changed_at) <= %s")
        params.append(date_to)

    where_sql = ("WHERE " + " AND ".join(where_parts)) if where_parts else ""
    page = request.args.get("page", type=int)
    per_page = max(1, min(request.args.get("per_page", default=25, type=int), 100))

    if page is not None:
        total = int(query_one(f"SELECT COUNT(*) AS cnt FROM AuditLog {where_sql}", tuple(params))["cnt"])
        rows = query_all(
            f"""
            SELECT audit_id AS id, CAST(changed_at AS CHAR(19)) AS `when`,
                   COALESCE(changed_by_username, 'system') AS `user`, action,
                   table_name AS `table`, record_id AS record, old_values AS `before`, new_values AS `after`
            FROM AuditLog
            {where_sql}
            ORDER BY audit_id DESC
            LIMIT %s OFFSET %s
            """,
            tuple(params) + (per_page, max(0, (page - 1) * per_page)),
        )
        for r in rows:
            r["before"] = _parse_json_col(r["before"])
            r["after"] = _parse_json_col(r["after"])
        return jsonify(items=rows, total=total, page=page, per_page=per_page)

    rows = query_all(
        f"""
        SELECT audit_id AS id, CAST(changed_at AS CHAR(19)) AS `when`,
               COALESCE(changed_by_username, 'system') AS `user`, action,
               table_name AS `table`, record_id AS record, old_values AS `before`, new_values AS `after`
        FROM AuditLog
        {where_sql}
        ORDER BY audit_id DESC
        LIMIT 200
        """,
        tuple(params),
    )
    for r in rows:
        r["before"] = _parse_json_col(r["before"])
        r["after"] = _parse_json_col(r["after"])
    return jsonify(rows)


@api_bp.get("/users")
@role_required("admin")
def list_users():
    status = (request.args.get("status") or "").strip().lower()
    if status == "pending":
        rows = query_all(
            """
            SELECT u.user_id AS id, u.full_name, u.username, u.email,
                   COALESCE(u.requested_role, u.role) AS requested_role,
                   u.role, COALESCE(w.warehouse_name, '') AS warehouse,
                   u.approval_status, CAST(u.created_at AS CHAR(19)) AS created_at
            FROM Users u
            LEFT JOIN Warehouses w ON w.warehouse_id = u.assigned_warehouse_id
            WHERE u.approval_status = 'pending'
            ORDER BY u.created_at ASC
            """
        )
        return jsonify(rows)

    if status in ("approved", "rejected"):
        rows = query_all(
            """
            SELECT u.user_id AS id, u.full_name, u.username, u.email, u.role,
                   COALESCE(w.warehouse_name, '') AS warehouse, u.is_active + 0 AS active,
                   u.approval_status, u.rejection_reason
            FROM Users u
            LEFT JOIN Warehouses w ON w.warehouse_id = u.assigned_warehouse_id
            WHERE u.approval_status = %s
            ORDER BY u.full_name
            """,
            (status,),
        )
    else:
        rows = query_all(
            """
            SELECT u.user_id AS id, u.full_name, u.username, u.email, u.role,
                   COALESCE(w.warehouse_name, '') AS warehouse, u.is_active + 0 AS active,
                   u.approval_status
            FROM Users u
            LEFT JOIN Warehouses w ON w.warehouse_id = u.assigned_warehouse_id
            WHERE u.approval_status <> 'pending'
            ORDER BY u.full_name
            """
        )
    for r in rows:
        r["active"] = bool(r["active"])
    return jsonify(rows)


@api_bp.post("/users/<int:user_id>/approve")
@role_required("admin")
@limiter.limit("5 per minute", exempt_when=_is_non_admin_user_action)
def approve_user_endpoint(user_id):
    data = request.get_json(silent=True) or {}
    target = query_one(
        """
        SELECT user_id, COALESCE(requested_role, role) AS default_role, assigned_warehouse_id
        FROM Users WHERE user_id = %s
        """,
        (user_id,),
    )
    if not target:
        return jsonify(error="User request not found."), 404

    final_role = (data.get("role") or target["default_role"] or "").strip()
    if final_role not in STAFF_ROLES:
        return jsonify(error="Invalid role selected."), 400
    if final_role == "admin":
        err = _verify_admin_password_step(data)
        if err:
            return err

    wh_name = data.get("warehouse")
    if wh_name is None:
        wid = target["assigned_warehouse_id"]
    elif str(wh_name).strip() == "":
        wid = None
    else:
        wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (str(wh_name).strip(),))
        if not wh:
            return jsonify(error="Selected warehouse does not exist."), 400
        wid = wh["warehouse_id"]

    if final_role == "warehouse_staff" and not wid:
        return jsonify(error="Warehouse staff must be assigned to a warehouse."), 400

    call_proc("approve_user", (user_id, final_role, wid, current_user()["user_id"]))
    return jsonify(ok=True)


@api_bp.post("/users/<int:user_id>/reject")
@role_required("admin")
def reject_user_endpoint(user_id):
    data = request.get_json(silent=True) or {}
    reason = (data.get("reason") or "").strip()
    call_proc("reject_user", (user_id, reason, current_user()["user_id"]))
    return jsonify(ok=True)


@api_bp.post("/users")
@api_bp.put("/users/<int:user_id>")
@role_required("admin")
@limiter.limit("5 per minute", exempt_when=_is_non_admin_user_action)
def save_user(user_id=None):
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    username = (data.get("username") or "").strip()
    email = (data.get("email") or "").strip().lower()
    role = (data.get("role") or "").strip()
    wh_name = (data.get("warehouse") or "").strip()
    active = 1 if data.get("active", True) else 0
    password = data.get("password") or ""

    if not full_name or not email or role not in ALL_ROLES:
        return jsonify(error="Full name, valid email, and valid role are required."), 400

    if user_id:
        existing = query_one(
            "SELECT user_id, role, customer_id, approval_status, is_active FROM Users WHERE user_id = %s",
            (user_id,),
        )
        if not existing:
            return jsonify(error="User not found."), 404
        # Customers keep their customer_id link and cannot be turned into staff without an explicit migration
        if existing["role"] == "customer":
            if role != "customer":
                return jsonify(error="Customer accounts cannot be converted to staff roles here."), 400
            execute(
                "UPDATE Users SET full_name = %s, email = %s, is_active = %s WHERE user_id = %s",
                (full_name, email, active, user_id),
            )
            if existing.get("customer_id"):
                execute(
                    "UPDATE Customers SET customer_name = %s, email = %s, is_active = %s WHERE customer_id = %s",
                    (full_name, email, active, existing["customer_id"]),
                )
            if password:
                if len(password) < 8:
                    return jsonify(error="Password must be at least 8 characters."), 400
                execute("UPDATE Users SET password_hash = %s WHERE user_id = %s", (hash_password(password), user_id))
            return jsonify(id=user_id, ok=True)

        if role not in STAFF_ROLES:
            return jsonify(error="Staff accounts cannot be changed to customer here."), 400

        # Protect the last active approved admin from deactivation or demotion
        if (
            existing["role"] == "admin"
            and existing.get("approval_status") == "approved"
            and existing.get("is_active") == 1
            and (role != "admin" or active == 0)
        ):
            other_admins = query_one(
                """
                SELECT COUNT(*) AS cnt FROM Users
                WHERE role = 'admin' AND approval_status = 'approved' AND is_active = 1 AND user_id <> %s
                """,
                (user_id,),
            )
            if not other_admins or int(other_admins["cnt"]) == 0:
                return jsonify(error="Cannot deactivate or demote the last active admin."), 409

        # Promoting an existing non-admin to admin requires re-entering acting admin's password
        if existing["role"] != "admin" and role == "admin":
            err = _verify_admin_password_step(data)
            if err:
                return err

        wid = None
        if wh_name:
            wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s", (wh_name,))
            if not wh:
                return jsonify(error="Selected warehouse does not exist."), 400
            wid = wh["warehouse_id"]
        if role == "warehouse_staff" and not wid:
            return jsonify(error="Warehouse staff must be assigned to a warehouse."), 400

        execute(
            """
            UPDATE Users
            SET full_name = %s, email = %s, role = %s, assigned_warehouse_id = %s, is_active = %s
            WHERE user_id = %s
            """,
            (full_name, email, role, wid, active, user_id),
        )
        if password:
            if len(password) < 6:
                return jsonify(error="Password must be at least 6 characters."), 400
            execute(
                "UPDATE Users SET password_hash = %s WHERE user_id = %s",
                (hash_password(password), user_id),
            )
        return jsonify(id=user_id, ok=True)

    if role not in STAFF_ROLES:
        return jsonify(error="Customers must sign up via /register."), 400

    # Creating a new admin requires acting admin password re-entry & strong password
    if role == "admin":
        err = _verify_admin_password_step(data)
        if err:
            return err
        if len(password) < 8 or not re.search(r"[A-Za-z]", password) or not re.search(r"[0-9]", password):
            return jsonify(error="Admin password must be at least 8 characters and include a letter and a number."), 400

    wid = None
    if wh_name:
        wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s", (wh_name,))
        if not wh:
            return jsonify(error="Selected warehouse does not exist."), 400
        wid = wh["warehouse_id"]
    if role == "warehouse_staff" and not wid:
        return jsonify(error="Warehouse staff must be assigned to a warehouse."), 400

    if not username or len(password) < 6:
        return jsonify(error="Username and a password of at least 6 characters are required."), 400

    new_id = execute(
        """
        INSERT INTO Users (username, email, password_hash, full_name, role, assigned_warehouse_id, is_active, approval_status)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'approved')
        """,
        (username, email, hash_password(password), full_name, role, wid, active),
    )
    return jsonify(id=new_id, ok=True), 201
