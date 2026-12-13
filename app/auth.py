"""PBKDF2 password hashing, RBAC decorators, warehouse scoping, and CSRF protection."""
from functools import wraps
import hashlib
import hmac
import secrets
from flask import current_app, jsonify, request, session


PBKDF2_ITERATIONS = 260_000


def hash_password(password: str) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256 with a random 16-char hex salt."""
    salt = secrets.token_hex(8)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS).hex()
    return f"pbkdf2:sha256:{PBKDF2_ITERATIONS}${salt}${dk}"


def verify_password(stored_hash: str, password: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash in constant time."""
    if not stored_hash or not password:
        return False
    try:
        scheme, salt, expected = stored_hash.split("$", 2)
        parts = scheme.split(":")
        iterations = int(parts[2]) if len(parts) >= 3 else PBKDF2_ITERATIONS
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations
        ).hex()
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def ensure_csrf_token() -> str:
    """Return the current session CSRF token, creating one if absent."""
    token = session.get("csrf_token")
    if not token:
        token = secrets.token_urlsafe(32)
        session["csrf_token"] = token
    return token


def validate_csrf():
    """Verify X-CSRF-Token header matches session csrf_token on state-changing requests."""
    if not current_app.config.get("CSRF_ENABLED", True):
        return None
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    # Login establishes the session & issues the CSRF token
    if request.path in ("/api/auth/login", "/api/health"):
        return None
    sent = request.headers.get("X-CSRF-Token") or request.headers.get("X-XSRF-Token")
    expected = session.get("csrf_token")
    if not expected or not sent or not hmac.compare_digest(sent, expected):
        return jsonify(error="Invalid or missing CSRF token. Refresh and try again."), 403
    return None


def current_user():
    return session.get("user")


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_user():
            return jsonify(error="Authentication required."), 401
        return fn(*args, **kwargs)
    return wrapper


def role_required(*allowed_roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = current_user()
            if not user:
                return jsonify(error="Authentication required."), 401
            if user.get("role") not in allowed_roles:
                return jsonify(error="You do not have permission to perform this action."), 403
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def check_staff_warehouse(requested_warehouse_name=None, requested_warehouse_id=None):
    """For warehouse_staff, verify any requested warehouse matches their assigned warehouse.
    Returns an error JSON response tuple (response, 403) if violated, otherwise None."""
    user = current_user()
    if not user or user.get("role") != "warehouse_staff":
        return None
    assigned_id = user.get("assigned_warehouse_id")
    assigned_name = user.get("warehouse")
    if not assigned_id:
        return jsonify(error="Your staff account has no assigned warehouse. Contact an admin."), 403
    if requested_warehouse_id is not None and int(requested_warehouse_id) != int(assigned_id):
        return jsonify(error=f"Access restricted to your assigned warehouse ({assigned_name})."), 403
    if requested_warehouse_name is not None and requested_warehouse_name != assigned_name:
        return jsonify(error=f"Access restricted to your assigned warehouse ({assigned_name})."), 403
    return None
