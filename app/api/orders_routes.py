"""Purchase & Sales Orders, Suppliers, and Customers endpoints."""
import json
from flask import jsonify, request

from ..auth import check_staff_warehouse, current_user, role_required
from ..db import call_proc, execute, query_all, query_one
from . import api_bp


@api_bp.get("/parties/<kind>")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def list_parties(kind):
    if kind == "purchase":
        rows = query_all("SELECT supplier_name AS name FROM Suppliers WHERE is_active = 1 ORDER BY supplier_name")
        return jsonify([r["name"] for r in rows])
    if kind == "sales":
        rows = query_all(
            "SELECT customer_id AS id, customer_name AS name, COALESCE(email, '') AS email "
            "FROM Customers WHERE is_active = 1 ORDER BY customer_name, email"
        )
        return jsonify(
            [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "email": r["email"],
                    "label": f"{r['name']} ({r['email']})" if r["email"] else r["name"],
                }
                for r in rows
            ]
        )
    return jsonify(error="Invalid party kind."), 400


@api_bp.get("/suppliers")
@role_required("admin", "manager", "viewer")
def list_suppliers():
    rows = query_all(
        """
        SELECT s.supplier_id AS id, s.supplier_name AS name, s.contact_person, s.email, s.phone,
               s.address, s.is_active + 0 AS active,
               COALESCE(sp.total_orders, 0) AS total_orders,
               COALESCE(CAST(sp.total_spend AS DOUBLE), 0) AS total_spend
        FROM Suppliers s
        LEFT JOIN supplier_performance sp ON sp.supplier_id = s.supplier_id
        ORDER BY s.supplier_name
        """
    )
    return jsonify(rows)


@api_bp.post("/suppliers")
@api_bp.put("/suppliers/<int:supplier_id>")
@role_required("admin", "manager")
def save_supplier(supplier_id=None):
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    if not name:
        return jsonify(error="Supplier name is required."), 400
    fields = (
        name,
        (data.get("contact_person") or "").strip() or None,
        (data.get("email") or "").strip() or None,
        (data.get("phone") or "").strip() or None,
        (data.get("address") or "").strip() or None,
        1 if data.get("active", True) else 0,
    )
    if supplier_id:
        execute(
            """
            UPDATE Suppliers
            SET supplier_name = %s, contact_person = %s, email = %s, phone = %s, address = %s, is_active = %s
            WHERE supplier_id = %s
            """,
            fields + (supplier_id,),
        )
        return jsonify(id=supplier_id, ok=True)
    new_id = execute(
        """
        INSERT INTO Suppliers (supplier_name, contact_person, email, phone, address, is_active)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        fields,
    )
    return jsonify(id=new_id, ok=True), 201


@api_bp.get("/customers")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def list_customers():
    rows = query_all(
        """
        SELECT c.customer_id AS id, c.customer_name AS name, c.contact_person, c.email, c.phone,
               c.address, c.is_active + 0 AS active,
               COUNT(DISTINCT so.so_id) AS total_orders
        FROM Customers c
        LEFT JOIN SalesOrders so ON so.customer_id = c.customer_id
        GROUP BY c.customer_id, c.customer_name, c.contact_person, c.email, c.phone, c.address, c.is_active
        ORDER BY c.customer_name
        """
    )
    return jsonify(rows)


@api_bp.post("/customers")
@api_bp.put("/customers/<int:customer_id>")
@role_required("admin", "manager")
def save_customer(customer_id=None):
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    if not name:
        return jsonify(error="Customer name is required."), 400
    fields = (
        name,
        (data.get("contact_person") or "").strip() or None,
        (data.get("email") or "").strip() or None,
        (data.get("phone") or "").strip() or None,
        (data.get("address") or "").strip() or None,
        1 if data.get("active", True) else 0,
    )
    if customer_id:
        execute(
            """
            UPDATE Customers
            SET customer_name = %s, contact_person = %s, email = %s, phone = %s, address = %s, is_active = %s
            WHERE customer_id = %s
            """,
            fields + (customer_id,),
        )
        return jsonify(id=customer_id, ok=True)
    new_id = execute(
        """
        INSERT INTO Customers (customer_name, contact_person, email, phone, address, is_active)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        fields,
    )
    return jsonify(id=new_id, ok=True), 201


@api_bp.get("/orders/<kind>")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def list_orders(kind):
    user = current_user()
    if kind not in ("purchase", "sales"):
        return jsonify(error="Order kind must be purchase or sales."), 400
    if kind == "purchase" and user["role"] == "warehouse_staff":
        return jsonify(error="Warehouse staff do not have access to purchase orders."), 403

    where_parts = []
    params = []

    if kind == "sales" and user["role"] == "warehouse_staff":
        where_parts.append("o.warehouse_id = %s")
        params.append(user.get("assigned_warehouse_id"))

    status = (request.args.get("status") or "").strip()
    if status:
        where_parts.append("o.status = %s")
        params.append(status)

    if kind == "sales":
        channel = (request.args.get("channel") or "").strip()
        if channel in ("staff", "online"):
            where_parts.append("o.channel = %s")
            params.append(channel)

    date_from = (request.args.get("from") or "").strip()
    if date_from:
        where_parts.append("o.order_date >= %s")
        params.append(date_from)

    date_to = (request.args.get("to") or "").strip()
    if date_to:
        where_parts.append("o.order_date <= %s")
        params.append(date_to)

    where_sql = ("WHERE " + " AND ".join(where_parts)) if where_parts else ""
    page = request.args.get("page", type=int)
    per_page = max(1, min(request.args.get("per_page", default=20, type=int), 100))

    if kind == "purchase":
        base_from = """
            FROM PurchaseOrders o
            JOIN Suppliers party ON party.supplier_id = o.supplier_id
            JOIN Warehouses w ON w.warehouse_id = o.warehouse_id
        """
        select_cols = """
            o.po_id AS id, o.po_number AS no, party.supplier_name AS party,
            w.warehouse_name AS warehouse, CAST(o.order_date AS CHAR(10)) AS date, o.status
        """
        order_by = "ORDER BY o.po_id DESC"
    else:
        base_from = """
            FROM SalesOrders o
            JOIN Customers party ON party.customer_id = o.customer_id
            JOIN Warehouses w ON w.warehouse_id = o.warehouse_id
        """
        select_cols = """
            o.so_id AS id, o.so_number AS no, party.customer_name AS party,
            COALESCE(party.email, '') AS party_email,
            w.warehouse_name AS warehouse, CAST(o.order_date AS CHAR(10)) AS date, o.status, o.channel
        """
        order_by = "ORDER BY o.so_id DESC"

    total = None
    limit_sql = ""
    limit_params = ()
    if page is not None:
        total = int(query_one(f"SELECT COUNT(*) AS cnt {base_from} {where_sql}", tuple(params))["cnt"])
        limit_sql = "LIMIT %s OFFSET %s"
        limit_params = (per_page, max(0, (page - 1) * per_page))

    orders = query_all(
        f"SELECT {select_cols} {base_from} {where_sql} {order_by} {limit_sql}",
        tuple(params) + limit_params,
    )

    if orders:
        ids = [o["id"] for o in orders]
        placeholders = ",".join(["%s"] * len(ids))
        if kind == "purchase":
            items = query_all(
                f"""
                SELECT poi.po_id AS oid, poi.product_id, p.product_name AS name,
                       poi.quantity AS qty, CAST(poi.unit_cost AS DOUBLE) AS price
                FROM PurchaseOrderItems poi
                JOIN Products p ON p.product_id = poi.product_id
                WHERE poi.po_id IN ({placeholders})
                """,
                tuple(ids),
            )
        else:
            items = query_all(
                f"""
                SELECT soi.so_id AS oid, soi.product_id, p.product_name AS name,
                       soi.quantity AS qty, CAST(soi.unit_price AS DOUBLE) AS price
                FROM SalesOrderItems soi
                JOIN Products p ON p.product_id = soi.product_id
                WHERE soi.so_id IN ({placeholders})
                """,
                tuple(ids),
            )
        by_oid = {}
        for it in items:
            oid = it.pop("oid")
            by_oid.setdefault(oid, []).append(it)
        for o in orders:
            o["items"] = by_oid.get(o["id"], [])

    if page is not None:
        return jsonify(items=orders, total=total, page=page, per_page=per_page)
    return jsonify(orders)


@api_bp.post("/orders/<kind>")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def create_order(kind):
    user = current_user()
    if kind == "purchase":
        if user["role"] not in ("admin", "manager"):
            return jsonify(error="Only admins and managers can create purchase orders."), 403
    elif kind == "sales":
        if user["role"] not in ("admin", "manager", "warehouse_staff"):
            return jsonify(error="You do not have permission to create sales orders."), 403
    else:
        return jsonify(error="Order kind must be purchase or sales."), 400

    data = request.get_json(silent=True) or {}
    party_name = (data.get("party") or "").strip()
    customer_id = data.get("customer_id")
    wh_name = (data.get("warehouse") or "").strip()
    items = data.get("items") or []

    if not wh_name or not items:
        return jsonify(error="Warehouse and at least one item are required."), 400

    denied = check_staff_warehouse(requested_warehouse_name=wh_name)
    if denied:
        return denied

    wh = query_one("SELECT warehouse_id FROM Warehouses WHERE warehouse_name = %s AND is_active = 1", (wh_name,))
    if not wh:
        return jsonify(error="Selected warehouse not found."), 400

    clean_items = [{"product_id": int(i["product_id"]), "qty": int(i["qty"])} for i in items]
    items_json = json.dumps(clean_items)

    if kind == "purchase":
        if not party_name:
            return jsonify(error="Supplier is required."), 400
        sup = query_one("SELECT supplier_id FROM Suppliers WHERE supplier_name = %s AND is_active = 1", (party_name,))
        if not sup:
            return jsonify(error="Selected supplier not found."), 400
        out, _ = call_proc(
            "create_purchase_order",
            (sup["supplier_id"], wh["warehouse_id"], items_json, user["user_id"], 0, ""),
        )
        return jsonify(id=out[4], no=out[5], ok=True), 201

    if customer_id is None:
        return jsonify(error="Customer selection (customer_id) is required."), 400
    try:
        cid = int(customer_id)
    except (TypeError, ValueError):
        return jsonify(error="Invalid customer_id."), 400
    cust = query_one("SELECT customer_id FROM Customers WHERE customer_id = %s AND is_active = 1", (cid,))
    if not cust:
        return jsonify(error="Selected customer not found."), 400
    out, _ = call_proc(
        "create_sales_order",
        (cust["customer_id"], wh["warehouse_id"], items_json, user["user_id"], 0, ""),
    )
    return jsonify(id=out[4], no=out[5], ok=True), 201


@api_bp.post("/orders/<kind>/<int:order_id>/<action>")
@role_required("admin", "manager", "warehouse_staff", "viewer")
def order_action(kind, order_id, action):
    user = current_user()
    if kind not in ("purchase", "sales"):
        return jsonify(error="Invalid order kind."), 400

    if kind == "purchase":
        if user["role"] not in ("admin", "manager"):
            return jsonify(error="Only admins and managers can update purchase orders."), 403
        if action == "receive":
            call_proc("receive_purchase_order", (order_id,))
            return jsonify(ok=True)
        if action == "cancel":
            call_proc("cancel_order", ("purchase", order_id))
            return jsonify(ok=True)
        return jsonify(error="Invalid action for purchase order."), 400

    # Sales orders
    if user["role"] not in ("admin", "manager", "warehouse_staff"):
        return jsonify(error="You do not have permission to update sales orders."), 403

    so = query_one("SELECT so_id, warehouse_id FROM SalesOrders WHERE so_id = %s", (order_id,))
    if not so:
        return jsonify(error="Sales order not found."), 404
    denied = check_staff_warehouse(requested_warehouse_id=so["warehouse_id"])
    if denied:
        return denied

    if action == "confirm":
        call_proc("confirm_sales_order", (order_id,))
        return jsonify(ok=True)
    if action == "cancel":
        call_proc("cancel_order", ("sales", order_id))
        return jsonify(ok=True)
    return jsonify(error="Invalid action for sales order."), 400
