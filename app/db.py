"""MySQL connection pool, session audit variables, stored-procedure runner, and error mapper."""
from contextlib import contextmanager
import mysql.connector
from mysql.connector import Error as MySQLError, pooling
from flask import current_app, has_request_context, session

_pool = None


def init_pool(app):
    """Initialize (or reset) the global MySQL connection pool from Flask config and verify CURRENT_USER()."""
    global _pool
    _pool = pooling.MySQLConnectionPool(
        pool_name="stockroom_pool",
        pool_size=app.config["DB_POOL_SIZE"],
        pool_reset_session=True,
        host=app.config["DB_HOST"],
        port=app.config["DB_PORT"],
        user=app.config["DB_USER"],
        password=app.config["DB_PASSWORD"],
        database=app.config["DB_NAME"],
        charset="utf8mb4",
        autocommit=False,
    )
    conn = _pool.get_connection()
    cur = conn.cursor()
    try:
        cur.execute("SELECT CURRENT_USER()")
        current_db_user = cur.fetchone()[0]
        app.config["CURRENT_DB_USER"] = current_db_user
        app.logger.info(
            "MySQL pool initialized for database '%s' as SELECT CURRENT_USER() = %s",
            app.config["DB_NAME"],
            current_db_user,
        )
    finally:
        cur.close()
        conn.close()


def get_pool():
    global _pool
    if _pool is None:
        init_pool(current_app)
    return _pool


def _apply_session_context(cursor):
    """Set MySQL user-defined session variables so triggers log the real Flask user into AuditLog
    and scoped views filter by the user's assigned warehouse or customer_id."""
    user = session.get("user") if has_request_context() else None
    if user:
        cursor.execute(
            "SET @current_user_id = %s, @current_username = %s, @current_warehouse_id = %s, @current_customer_id = %s",
            (
                user.get("user_id"),
                user.get("username"),
                user.get("assigned_warehouse_id"),
                user.get("customer_id"),
            ),
        )
    else:
        cursor.execute(
            "SET @current_user_id = NULL, @current_username = NULL, @current_warehouse_id = NULL, @current_customer_id = NULL"
        )


@contextmanager
def get_connection():
    """Checkout a pooled connection, bind audit session vars, and safely close on exit."""
    conn = get_pool().get_connection()
    try:
        cur = conn.cursor()
        try:
            _apply_session_context(cur)
        finally:
            cur.close()
        yield conn
    finally:
        conn.close()


def query_all(sql, params=None):
    """Run a parameterized SELECT returning a list of dicts."""
    with get_connection() as conn:
        cur = conn.cursor(dictionary=True)
        try:
            cur.execute(sql, params or ())
            return cur.fetchall()
        finally:
            cur.close()


def query_one(sql, params=None):
    """Run a parameterized SELECT returning a single dict or None."""
    with get_connection() as conn:
        cur = conn.cursor(dictionary=True)
        try:
            cur.execute(sql, params or ())
            return cur.fetchone()
        finally:
            cur.close()


def execute(sql, params=None):
    """Run a parameterized INSERT/UPDATE/DELETE inside a transaction and return lastrowid."""
    with get_connection() as conn:
        cur = conn.cursor()
        try:
            cur.execute(sql, params or ())
            conn.commit()
            return cur.lastrowid
        except Exception:
            conn.rollback()
            raise
        finally:
            cur.close()


def call_proc(proc_name, args=()):
    """Execute a MySQL stored procedure, returning (out_args_tuple, result_sets).
    Note: mysql-connector-python returns a dict for out_args when dictionary=True,
    so we normalize out_args to a tuple to keep positional unpacking reliable."""
    with get_connection() as conn:
        cur = conn.cursor(dictionary=True)
        try:
            out_args = cur.callproc(proc_name, list(args))
            if isinstance(out_args, dict):
                out_args = tuple(out_args.values())
            result_sets = []
            for res in cur.stored_results():
                result_sets.append(res.fetchall())
            conn.commit()
            return out_args, result_sets
        except Exception:
            conn.rollback()
            raise
        finally:
            cur.close()


def friendly_db_error(err):
    """Map MySQL error codes (SIGNAL 45000, constraints, locks) to (message, http_status)."""
    errno = getattr(err, "errno", None)
    msg = getattr(err, "msg", None) or str(err)

    # 1644 = SIGNAL SQLSTATE '45000' custom business rule message from triggers/procedures
    if errno == 1644:
        if msg == "Order not found." or msg == "Initial admin setup is already complete.":
            return msg, 404
        if "last active admin" in msg.lower():
            return msg, 409
        return msg, 400
    # 1142 / 1370 = MySQL table/routine privilege denied
    if errno in (1142, 1370):
        return "Database permission denied for this operation.", 403
    # 1062 = Duplicate entry for UNIQUE key
    if errno == 1062:
        low = msg.lower()
        if "sku" in low:
            return "That SKU already exists.", 409
        if "username" in low:
            return "That username is already taken.", 409
        if "email" in low:
            return "That email address is already registered.", 409
        if "category" in low:
            return "That category already exists.", 409
        if "supplier" in low:
            return "That supplier name already exists.", 409
        if "customer" in low:
            return "That customer name already exists.", 409
        return "A record with that unique value already exists.", 409
    # 1451 = Cannot delete/update parent row (FK restrict)
    if errno == 1451:
        return "This record is referenced by existing orders or movements and cannot be removed.", 409
    # 1452 = Cannot add/update child row (invalid FK)
    if errno == 1452:
        return "Referenced category, warehouse, supplier, customer, or product does not exist.", 400
    # 3819 = CHECK constraint violated
    if errno == 3819:
        low = msg.lower()
        if "selling_price" in low or "chk_products_price" in low:
            return "Selling price cannot be below cost price.", 400
        if "quantity" in low or "chk_inventory_qty" in low:
            return "Quantity violates stock constraints (cannot be negative).", 400
        return "Input violates a database validation check.", 400
    # 1213 = Deadlock found, 1205 = Lock wait timeout exceeded
    if errno in (1213, 1205):
        return "The database was busy with a concurrent update. Please retry.", 409

    if isinstance(err, MySQLError):
        return "A database error occurred while processing your request.", 500
    return str(err), 400
