"""Authentication, role-verified login, staff & customer self-registration, rate limiting, lockout, and CSRF."""
from datetime import datetime, timedelta, timezone
import re
from flask import current_app, jsonify, make_response, request, session

from .. import limiter
from ..auth import current_user, ensure_csrf_token, hash_password, login_required, verify_password
from ..db import call_proc, execute, get_connection, query_all, query_one
from . import api_bp

# In-memory lockout tracker keyed by lowercase username/email identifier
_failed_attempts = {}

VALID_ROLES = ("admin", "manager", "warehouse_staff", "viewer", "customer")
REGISTER_ROLES = ("manager", "warehouse_staff", "viewer")
ROLE_LABELS = {
    "admin": "Admin",
    "manager": "Manager",
    "warehouse_staff": "Warehouse staff",
    "viewer": "Viewer",
    "customer": "Customer",
}
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,40}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _user_payload(row):
    base = {
        "user_id": row["user_id"],
        "username": row["username"],
        "full_name": row["full_name"],
        "role": row["role"],
    }
    if row["role"] == "customer":
        base["customer_id"] = row.get("customer_id")
    else:
        base["assigned_warehouse_id"] = row.get("assigned_warehouse_id")
        base["warehouse"] = row.get("warehouse_name") or ""
    return base


def _with_csrf_cookie(payload, status=200):
    token = ensure_csrf_token()
    resp = make_response(jsonify({**payload, "csrf_token": token}), status)
    resp.set_cookie(
        "XSRF-TOKEN",
        token,
        httponly=False,
        samesite="Lax",
        secure=current_app.config.get("SESSION_COOKIE_SECURE", False),
    )
    return resp


def _valid_password(pw):
    return len(pw) >= 8 and bool(re.search(r"[A-Za-z]", pw)) and bool(re.search(r"[0-9]", pw))


def _has_active_admin_locked():
    """Check inside a transaction with row lock whether any approved active admin exists."""
    with get_connection() as conn:
        cur = conn.cursor(dictionary=True)
        try:
            cur.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM Users
                WHERE role = 'admin'
                  AND approval_status = 'approved'
                  AND is_active = 1
                FOR UPDATE
                """
            )
            row = cur.fetchone()
            conn.commit()
            return bool(row and int(row["cnt"]) > 0)
        except Exception:
            conn.rollback()
            raise
        finally:
            cur.close()


@api_bp.get("/setup")
def setup_status():
    """First-run check: returns 200 + CSRF token only while zero approved active admins exist; 404 afterward."""
    if _has_active_admin_locked():
        return jsonify(error="Initial admin setup is already complete."), 404
    return _with_csrf_cookie({"setup_needed": True}, 200)


@api_bp.post("/setup")
@limiter.limit("5 per minute")
def setup_first_admin():
    """Create the initial approved active admin when zero exist (enforced under MySQL lock)."""
    if _has_active_admin_locked():
        return jsonify(error="Initial admin setup is already complete."), 404

    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    username = (data.get("username") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not full_name:
        return jsonify(error="Full name is required."), 400
    if not USERNAME_RE.match(username):
        return jsonify(error="Username must be 3-40 characters (letters, numbers, ., _, -)."), 400
    if not EMAIL_RE.match(email):
        return jsonify(error="Please enter a valid email address."), 400
    if not _valid_password(password):
        return jsonify(error="Password must be at least 8 characters and include a letter and a number."), 400

    out, _ = call_proc(
        "setup_first_admin",
        (full_name, username, email, hash_password(password), 0),
    )
    user_id = int(out[4])

    session.clear()
    session.permanent = True
    user = {
        "user_id": user_id,
        "username": username,
        "full_name": full_name,
        "role": "admin",
        "assigned_warehouse_id": None,
        "warehouse": "",
    }
    session["user"] = user
    return _with_csrf_cookie(user, 201)


@api_bp.get("/auth/csrf")
def auth_csrf():
    """Issue a CSRF token & public warehouse list so /register can submit CSRF-protected requests."""
    rows = query_all("SELECT warehouse_name FROM Warehouses WHERE is_active = 1 ORDER BY warehouse_id")
    setup_needed = not _has_active_admin_locked()
    return _with_csrf_cookie(
        {"ok": True, "warehouses": [r["warehouse_name"] for r in rows], "setup_needed": setup_needed},
        200,
    )


@api_bp.post("/auth/login")
@limiter.limit("10 per minute")
def login():
    data = request.get_json(silent=True) or {}
    identifier = (data.get("username") or "").strip()
    identifier_lower = identifier.lower()
    password = data.get("password") or ""
    chosen_role = (data.get("role") or "").strip()

    if not identifier or not password:
        return jsonify(error="Username/email and password are required."), 400
    if chosen_role not in VALID_ROLES:
        return jsonify(error="Please choose a valid role card before signing in."), 400

    key = identifier_lower
    now = datetime.now(timezone.utc)
    lock_info = _failed_attempts.get(key)
    if lock_info and lock_info.get("locked_until") and lock_info["locked_until"] > now:
        mins = max(1, int((lock_info["locked_until"] - now).total_seconds() // 60) + 1)
        return jsonify(error=f"Account temporarily locked after repeated failures. Try again in {mins} min."), 423

    row = query_one(
        """
        SELECT u.user_id, u.username, u.full_name, u.role, u.password_hash,
               u.assigned_warehouse_id, w.warehouse_name, u.customer_id, u.is_active,
               u.approval_status, u.rejection_reason
        FROM Users u
        LEFT JOIN Warehouses w ON w.warehouse_id = u.assigned_warehouse_id
        WHERE u.username = %s OR LOWER(u.email) = %s
        """,
        (identifier, identifier_lower),
    )

    # Verify credentials BEFORE inspecting approval_status, is_active, or role
    # so attackers cannot enumerate pending/rejected/role status without the password.
    if not row or not verify_password(row["password_hash"], password):
        max_tries = current_app.config.get("MAX_LOGIN_ATTEMPTS", 5)
        lock_mins = current_app.config.get("LOCKOUT_MINUTES", 15)
        entry = _failed_attempts.setdefault(key, {"count": 0, "locked_until": None})
        entry["count"] += 1
        if entry["count"] >= max_tries:
            entry["locked_until"] = now + timedelta(minutes=lock_mins)
            entry["count"] = 0
            return jsonify(error=f"Too many failed attempts. Account locked for {lock_mins} minutes."), 423
        return jsonify(error="Wrong username or password."), 401

    _failed_attempts.pop(key, None)

    approval = row.get("approval_status", "approved")
    if approval == "pending":
        return jsonify(error="Your account is pending admin approval. You can sign in once an admin approves it."), 403
    if approval == "rejected":
        reason = (row.get("rejection_reason") or "").strip()
        msg = "Your account request was rejected." + (f" Reason: {reason}" if reason else "")
        return jsonify(error=msg), 403
    if not row["is_active"]:
        return jsonify(error="This account is deactivated. Contact an administrator."), 403

    # Server never trusts the UI role card: enforce exact match against DB role
    if row["role"] != chosen_role:
        return jsonify(
            error=f"This account is not a {ROLE_LABELS[chosen_role]} account. Pick your correct role."
        ), 403

    session.clear()
    session.permanent = True
    user = _user_payload(row)
    session["user"] = user
    return _with_csrf_cookie(user, 200)


@api_bp.post("/auth/register")
@limiter.limit("5 per minute")
def register():
    """Public staff access request: creates an inactive 'pending' account for admin approval."""
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    username = (data.get("username") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    requested_role = (data.get("requested_role") or "").strip()
    wh_name = (data.get("warehouse") or "").strip()

    if not full_name:
        return jsonify(error="Full name is required."), 400
    if not USERNAME_RE.match(username):
        return jsonify(error="Username must be 3-40 characters (letters, numbers, ., _, -)."), 400
    if not EMAIL_RE.match(email):
        return jsonify(error="Please enter a valid email address."), 400
    if not _valid_password(password):
        return jsonify(error="Password must be at least 8 characters and include a letter and a number."), 400
    if requested_role not in REGISTER_ROLES:
        return jsonify(error="Self-registration is only available for Manager, Warehouse staff, or Viewer roles."), 400

    wid = None
    if requested_role == "warehouse_staff":
        if not wh_name:
            return jsonify(error="Please select a warehouse for Warehouse staff."), 400
        wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (wh_name,))
        if not wh:
            return jsonify(error="Selected warehouse does not exist."), 400
        wid = wh["warehouse_id"]
    elif wh_name:
        wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (wh_name,))
        if not wh:
            return jsonify(error="Selected warehouse does not exist."), 400
        wid = wh["warehouse_id"]

    # Insert as inactive & pending so registration never grants immediate access.
    execute(
        """
        INSERT INTO Users
          (username, email, password_hash, full_name, role, requested_role, assigned_warehouse_id, is_active, approval_status)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 0, 'pending')
        """,
        (username, email, hash_password(password), full_name, requested_role, requested_role, wid),
    )
    return jsonify(ok=True, message="Request sent. An admin will review it before you can sign in."), 201


@api_bp.post("/auth/register-customer")
@limiter.limit("5 per minute")
def register_customer():
    """Instant customer self sign-up: calls register_customer() procedure and starts a customer session."""
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    username = (data.get("username") or "").strip()
    email = (data.get("email") or "").strip().lower()
    phone = (data.get("phone") or "").strip()
    address = (data.get("address") or "").strip()
    password = data.get("password") or ""

    if not full_name:
        return jsonify(error="Full name is required."), 400
    if not USERNAME_RE.match(username):
        return jsonify(error="Username must be 3-40 characters (letters, numbers, ., _, -)."), 400
    if not EMAIL_RE.match(email):
        return jsonify(error="Please enter a valid email address."), 400
    if not _valid_password(password):
        return jsonify(error="Password must be at least 8 characters and include a letter and a number."), 400

    out, _ = call_proc(
        "register_customer",
        (full_name, username, email, phone, address, hash_password(password), 0, 0),
    )
    user_id, customer_id = int(out[6]), int(out[7])

    session.clear()
    session.permanent = True
    user = {
        "user_id": user_id,
        "username": username,
        "full_name": full_name,
        "role": "customer",
        "customer_id": customer_id,
    }
    session["user"] = user
    return _with_csrf_cookie(user, 201)


@api_bp.post("/auth/logout")
def logout():
    session.clear()
    resp = make_response(jsonify(ok=True), 200)
    resp.delete_cookie("XSRF-TOKEN")
    return resp


@api_bp.get("/auth/me")
def me():
    user = current_user()
    if not user:
        return jsonify(error="Not signed in."), 401
    return _with_csrf_cookie(user, 200)


@api_bp.post("/auth/change-password")
@login_required
def change_password():
    data = request.get_json(silent=True) or {}
    current_pw = data.get("current_password") or ""
    new_pw = data.get("new_password") or ""
    if not _valid_password(new_pw):
        return jsonify(error="New password must be at least 8 characters with a letter and a number."), 400

    user = current_user()
    row = query_one("SELECT password_hash FROM Users WHERE user_id = %s", (user["user_id"],))
    if not row or not verify_password(row["password_hash"], current_pw):
        return jsonify(error="Current password is incorrect."), 400

    execute(
        "UPDATE Users SET password_hash = %s WHERE user_id = %s",
        (hash_password(new_pw), user["user_id"]),
    )
    return jsonify(ok=True)
