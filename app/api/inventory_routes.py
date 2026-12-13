"""Dashboard, Products, Alerts, Stock Movements, Warehouses, Transfers, and Adjustments."""
from flask import jsonify, request

from ..auth import check_staff_warehouse, current_user, role_required
from ..db import call_proc, execute, query_all, query_one
from . import api_bp

MOVEMENT_LABELS = {
    "PO_RECEIPT": "PO receipt",
    "SALE": "Sale",
    "SALE_CANCELLED": "Sale cancelled",
    "TRANSFER_OUT": "Transfer out",
    "TRANSFER_IN": "Transfer in",
    "ADJUSTMENT": "Adjustment",
}
LABEL_TO_MOVEMENT = {v: k for k, v in MOVEMENT_LABELS.items()}


def _staff_wh_id():
    user = current_user()
    if user and user.get("role") == "warehouse_staff":
        return user.get("assigned_warehouse_id")
    return None


@api_bp.get("/dashboard")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def dashboard():
    wh_id = _staff_wh_id()

    if wh_id:
        prod_row = query_one("SELECT COUNT(*) AS cnt FROM Products WHERE is_active = 1")
        val_row = query_one(
            """
            SELECT COALESCE(SUM(i.quantity_on_hand * p.cost_price), 0) AS val
            FROM Inventory i
            JOIN Products p ON p.product_id = i.product_id
            WHERE p.is_active = 1 AND i.warehouse_id = %s
            """,
            (wh_id,),
        )
        low_row = query_one(
            "SELECT COUNT(*) AS cnt FROM Alerts WHERE alert_status = 'OPEN' AND warehouse_id = %s",
            (wh_id,),
        )
        pending_row = query_one(
            "SELECT COUNT(*) AS cnt FROM SalesOrders WHERE status = 'Draft' AND warehouse_id = %s",
            (wh_id,),
        )
        wh_rows = query_all(
            """
            SELECT w.warehouse_name AS name, COALESCE(SUM(i.quantity_on_hand), 0) AS units
            FROM Warehouses w
            LEFT JOIN Inventory i ON i.warehouse_id = w.warehouse_id
            WHERE w.warehouse_id = %s AND w.is_active = 1
            GROUP BY w.warehouse_id, w.warehouse_name
            """,
            (wh_id,),
        )
        reorder_rows = query_all(
            """
            SELECT a.alert_id AS id, p.product_name AS product, w.warehouse_name AS warehouse,
                   a.current_quantity AS qty, a.reorder_level AS reorder, a.alert_status AS status
            FROM Alerts a
            JOIN Products p ON p.product_id = a.product_id
            JOIN Warehouses w ON w.warehouse_id = a.warehouse_id
            WHERE a.alert_status = 'OPEN' AND a.warehouse_id = %s
            ORDER BY (a.reorder_level - a.current_quantity) DESC
            LIMIT 8
            """,
            (wh_id,),
        )
        move_rows = query_all(
            """
            SELECT id, product, movement_type, qty, warehouse_name AS `where`,
                   LEFT(CAST(created_at AS CHAR(19)), 16) AS `when`, actor AS `by`
            FROM stock_movement_history
            WHERE warehouse_id = %s
            LIMIT 5
            """,
            (wh_id,),
        )
    else:
        prod_row = query_one("SELECT COUNT(*) AS cnt FROM Products WHERE is_active = 1")
        val_row = query_one("SELECT COALESCE(SUM(cost_value), 0) AS val FROM stock_valuation")
        low_row = query_one("SELECT COUNT(*) AS cnt FROM Alerts WHERE alert_status = 'OPEN'")
        pending_row = query_one(
            """
            SELECT
              (SELECT COUNT(*) FROM PurchaseOrders WHERE status = 'Pending')
              + (SELECT COUNT(*) FROM SalesOrders WHERE status = 'Draft') AS cnt
            """
        )
        wh_rows = query_all(
            """
            SELECT w.warehouse_name AS name, COALESCE(SUM(i.quantity_on_hand), 0) AS units
            FROM Warehouses w
            LEFT JOIN Inventory i ON i.warehouse_id = w.warehouse_id
            WHERE w.is_active = 1
            GROUP BY w.warehouse_id, w.warehouse_name
            ORDER BY w.warehouse_id
            """
        )
        reorder_rows = query_all(
            """
            SELECT a.alert_id AS id, p.product_name AS product, w.warehouse_name AS warehouse,
                   a.current_quantity AS qty, a.reorder_level AS reorder, a.alert_status AS status
            FROM Alerts a
            JOIN Products p ON p.product_id = a.product_id
            JOIN Warehouses w ON w.warehouse_id = a.warehouse_id
            WHERE a.alert_status = 'OPEN'
            ORDER BY (a.reorder_level - a.current_quantity) DESC
            LIMIT 8
            """
        )
        move_rows = query_all(
            """
            SELECT id, product, movement_type, qty, warehouse_name AS `where`,
                   LEFT(CAST(created_at AS CHAR(19)), 16) AS `when`, actor AS `by`
            FROM stock_movement_history
            LIMIT 5
            """
        )

    sales_rows = query_all(
        "SELECT month_label AS month, CAST(total_revenue AS DOUBLE) AS total FROM monthly_sales_report"
    )

    for m in move_rows:
        m["type"] = MOVEMENT_LABELS.get(m.pop("movement_type"), "Other")

    for w in wh_rows:
        w["units"] = int(w["units"] or 0)

    return jsonify(
        summary={
            "products": int(prod_row["cnt"] or 0),
            "stock_value": float(val_row["val"] or 0),
            "low_stock": int(low_row["cnt"] or 0),
            "pending_orders": int(pending_row["cnt"] or 0),
        },
        sales=sales_rows[-6:],
        warehouses=wh_rows,
        reorder=reorder_rows,
        movements=move_rows,
    )


@api_bp.get("/products")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def list_products():
    wh_id = _staff_wh_id()
    wh_filter = "AND w.warehouse_id = %s" if wh_id else ""
    wh_params = (wh_id,) if wh_id else ()

    warehouses = query_all(
        f"SELECT warehouse_id, warehouse_name FROM Warehouses w WHERE w.is_active = 1 {wh_filter} ORDER BY w.warehouse_id",
        wh_params,
    )
    rows = query_all(
        """
        SELECT p.product_id AS id, p.sku, p.product_name AS name, c.category_name AS category,
               p.reorder_level AS reorder, CAST(p.selling_price AS DOUBLE) AS price,
               CAST(p.cost_price AS DOUBLE) AS cost, COALESCE(s.supplier_name, '') AS supplier,
               p.supplier_id
        FROM Products p
        JOIN Categories c ON c.category_id = p.category_id
        LEFT JOIN Suppliers s ON s.supplier_id = p.supplier_id
        WHERE p.is_active = 1
        ORDER BY p.product_id
        """
    )
    inv_rows = query_all(
        f"""
        SELECT i.product_id, w.warehouse_name, i.quantity_on_hand
        FROM Inventory i
        JOIN Warehouses w ON w.warehouse_id = i.warehouse_id
        WHERE w.is_active = 1 {wh_filter}
        """,
        wh_params,
    )

    stock_map = {}
    for ir in inv_rows:
        stock_map.setdefault(ir["product_id"], {})[ir["warehouse_name"]] = int(ir["quantity_on_hand"])

    wh_names = [w["warehouse_name"] for w in warehouses]
    for r in rows:
        per_wh = {wn: stock_map.get(r["id"], {}).get(wn, 0) for wn in wh_names}
        r["stock"] = per_wh
        r["qty"] = sum(per_wh.values())

    return jsonify(rows)


@api_bp.get("/products/<int:product_id>")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def product_detail(product_id):
    wh_id = _staff_wh_id()
    p = query_one(
        """
        SELECT p.product_id AS id, p.sku, p.product_name AS name, c.category_name AS category,
               p.reorder_level AS reorder, CAST(p.selling_price AS DOUBLE) AS price,
               CAST(p.cost_price AS DOUBLE) AS cost, COALESCE(s.supplier_name, '') AS supplier
        FROM Products p
        JOIN Categories c ON c.category_id = p.category_id
        LEFT JOIN Suppliers s ON s.supplier_id = p.supplier_id
        WHERE p.product_id = %s AND p.is_active = 1
        """,
        (product_id,),
    )
    if not p:
        return jsonify(error="Product not found."), 404

    wh_filter = "AND w.warehouse_id = %s" if wh_id else ""
    wh_params = (product_id, wh_id) if wh_id else (product_id,)
    breakdown = query_all(
        f"""
        SELECT w.warehouse_name AS warehouse, COALESCE(i.quantity_on_hand, 0) AS qty
        FROM Warehouses w
        LEFT JOIN Inventory i ON i.warehouse_id = w.warehouse_id AND i.product_id = %s
        WHERE w.is_active = 1 {wh_filter}
        ORDER BY w.warehouse_id
        """,
        wh_params,
    )
    move_filter = "AND warehouse_id = %s" if wh_id else ""
    move_params = (product_id, wh_id) if wh_id else (product_id,)
    movements = query_all(
        f"""
        SELECT id, movement_type, qty, warehouse_name AS `where`,
               LEFT(CAST(created_at AS CHAR(19)), 16) AS `when`, actor AS `by`, reason
        FROM stock_movement_history
        WHERE product_id = %s {move_filter}
        LIMIT 15
        """,
        move_params,
    )
    for m in movements:
        m["type"] = MOVEMENT_LABELS.get(m.pop("movement_type"), "Other")

    p["stock"] = {b["warehouse"]: int(b["qty"]) for b in breakdown}
    p["qty"] = sum(p["stock"].values())
    p["movements"] = movements
    return jsonify(p)


def _resolve_category_id(category_name):
    name = (category_name or "").strip()
    if not name:
        raise ValueError("Category is required.")
    row = query_one("SELECT category_id FROM Categories WHERE category_name = %s", (name,))
    if row:
        return row["category_id"]
    return execute("INSERT INTO Categories (category_name) VALUES (%s)", (name,))


@api_bp.post("/products")
@api_bp.put("/products/<int:product_id>")
@role_required("admin", "manager")
def save_product(product_id=None):
    data = request.get_json(silent=True) or {}
    sku = (data.get("sku") or "").strip()
    name = (data.get("name") or "").strip()
    cat_name = (data.get("category") or "").strip()
    if not sku or not name or not cat_name:
        return jsonify(error="SKU, product name, and category are required."), 400

    try:
        cost = float(data.get("cost"))
        price = float(data.get("price"))
        reorder = int(data.get("reorder"))
    except (TypeError, ValueError):
        return jsonify(error="Cost, price, and reorder level must be valid numbers."), 400

    category_id = _resolve_category_id(cat_name)
    supplier_id = data.get("supplier_id") or None

    if product_id:
        existing = query_one("SELECT product_id FROM Products WHERE product_id = %s", (product_id,))
        if not existing:
            return jsonify(error="Product not found."), 404
        execute(
            """
            UPDATE Products
            SET sku = %s, product_name = %s, category_id = %s, supplier_id = %s,
                cost_price = %s, selling_price = %s, reorder_level = %s
            WHERE product_id = %s
            """,
            (sku, name, category_id, supplier_id, cost, price, reorder, product_id),
        )
        return jsonify(id=product_id, ok=True)

    new_id = execute(
        """
        INSERT INTO Products (sku, product_name, category_id, supplier_id, cost_price, selling_price, reorder_level)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (sku, name, category_id, supplier_id, cost, price, reorder),
    )
    return jsonify(id=new_id, ok=True), 201


@api_bp.get("/alerts")
@role_required("admin", "manager", "warehouse_staff")
def list_alerts():
    wh_id = _staff_wh_id()
    wh_clause = "AND a.warehouse_id = %s" if wh_id else ""
    params = (wh_id,) if wh_id else ()
    rows = query_all(
        f"""
        SELECT a.alert_id AS id, p.product_name AS product, w.warehouse_name AS warehouse,
               a.current_quantity AS qty, a.reorder_level AS reorder, a.alert_status AS status
        FROM Alerts a
        JOIN Products p ON p.product_id = a.product_id
        JOIN Warehouses w ON w.warehouse_id = a.warehouse_id
        WHERE a.alert_status = 'OPEN' {wh_clause}
        ORDER BY (a.reorder_level - a.current_quantity) DESC, a.created_at DESC
        """,
        params,
    )
    return jsonify(rows)


@api_bp.post("/alerts/<int:alert_id>/resolve")
@role_required("admin", "manager", "warehouse_staff")
def resolve_alert(alert_id):
    alert = query_one("SELECT alert_id, warehouse_id FROM Alerts WHERE alert_id = %s", (alert_id,))
    if not alert:
        return jsonify(error="Alert not found."), 404
    denied = check_staff_warehouse(requested_warehouse_id=alert["warehouse_id"])
    if denied:
        return denied
    execute(
        "UPDATE Alerts SET alert_status = 'RESOLVED', resolved_at = NOW() WHERE alert_id = %s",
        (alert_id,),
    )
    return jsonify(ok=True)


@api_bp.get("/movements")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def list_movements():
    wh_id = _staff_wh_id()
    where_parts = []
    params = []

    if wh_id:
        where_parts.append("warehouse_id = %s")
        params.append(wh_id)

    mtype = (request.args.get("type") or "").strip()
    if mtype:
        db_type = LABEL_TO_MOVEMENT.get(mtype, mtype)
        where_parts.append("movement_type = %s")
        params.append(db_type)

    q = (request.args.get("q") or "").strip()
    if q:
        where_parts.append("(product LIKE %s OR warehouse_name LIKE %s OR sku LIKE %s)")
        like = f"%{q}%"
        params.extend([like, like, like])

    date_from = (request.args.get("from") or "").strip()
    if date_from:
        where_parts.append("DATE(created_at) >= %s")
        params.append(date_from)

    date_to = (request.args.get("to") or "").strip()
    if date_to:
        where_parts.append("DATE(created_at) <= %s")
        params.append(date_to)

    where_sql = ("WHERE " + " AND ".join(where_parts)) if where_parts else ""

    page = request.args.get("page", type=int)
    per_page = request.args.get("per_page", default=20, type=int)
    per_page = max(1, min(per_page, 100))

    if page is not None:
        total_row = query_one(f"SELECT COUNT(*) AS cnt FROM stock_movement_history {where_sql}", tuple(params))
        offset = max(0, (page - 1) * per_page)
        rows = query_all(
            f"""
            SELECT id, product, movement_type, qty, warehouse_name AS `where`,
                   LEFT(CAST(created_at AS CHAR(19)), 16) AS `when`, actor AS `by`, reason
            FROM stock_movement_history
            {where_sql}
            LIMIT %s OFFSET %s
            """,
            tuple(params) + (per_page, offset),
        )
        for r in rows:
            r["type"] = MOVEMENT_LABELS.get(r.pop("movement_type"), "Other")
        return jsonify(items=rows, total=int(total_row["cnt"]), page=page, per_page=per_page)

    rows = query_all(
        f"""
        SELECT id, product, movement_type, qty, warehouse_name AS `where`,
               LEFT(CAST(created_at AS CHAR(19)), 16) AS `when`, actor AS `by`, reason
        FROM stock_movement_history
        {where_sql}
        LIMIT 200
        """,
        tuple(params),
    )
    for r in rows:
        r["type"] = MOVEMENT_LABELS.get(r.pop("movement_type"), "Other")
    return jsonify(rows)


@api_bp.get("/warehouses")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def list_warehouses():
    rows = query_all("SELECT warehouse_name FROM Warehouses WHERE is_active = 1 ORDER BY warehouse_id")
    return jsonify([r["warehouse_name"] for r in rows])


@api_bp.post("/stock/transfer")
@role_required("admin", "manager", "warehouse_staff")
def stock_transfer():
    data = request.get_json(silent=True) or {}
    from_name = (data.get("from") or "").strip()
    to_name = (data.get("to") or "").strip()
    denied = check_staff_warehouse(requested_warehouse_name=from_name)
    if denied:
        return denied

    try:
        product_id = int(data.get("product_id"))
        qty = int(data.get("qty"))
    except (TypeError, ValueError):
        return jsonify(error="Product and quantity must be valid integers."), 400

    from_wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (from_name,))
    to_wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (to_name,))
    if not from_wh or not to_wh:
        return jsonify(error="Invalid source or destination warehouse."), 400

    call_proc("transfer_stock", (product_id, from_wh["warehouse_id"], to_wh["warehouse_id"], qty, current_user()["user_id"]))
    return jsonify(ok=True)


@api_bp.post("/stock/adjust")
@role_required("admin", "manager", "warehouse_staff")
def stock_adjust():
    data = request.get_json(silent=True) or {}
    wh_name = (data.get("warehouse") or "").strip()
    denied = check_staff_warehouse(requested_warehouse_name=wh_name)
    if denied:
        return denied

    try:
        product_id = int(data.get("product_id"))
        change = int(data.get("change"))
    except (TypeError, ValueError):
        return jsonify(error="Product and adjustment change must be valid integers."), 400

    wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (wh_name,))
    if not wh:
        return jsonify(error="Invalid warehouse."), 400

    reason = (data.get("reason") or "Manual adjustment").strip()
    call_proc("adjust_stock", (product_id, wh["warehouse_id"], change, reason, current_user()["user_id"]))
    return jsonify(ok=True)
