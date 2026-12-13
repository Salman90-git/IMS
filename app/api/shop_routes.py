"""Customer Lite storefront API (/api/shop/*).

Every route requires role='customer' and binds queries to the session's
customer_id (via @current_customer_id / fn_current_customer_id), never trusting
IDs or prices from the client.
"""
import json
from flask import jsonify, request, session

from .. import limiter
from ..auth import current_user, role_required
from ..db import call_proc, execute, query_all, query_one
from . import api_bp


def _shop_order_detail(order_id, customer_id):
    order = query_one(
        """
        SELECT id, no, order_date, status, total_amount, total_units, confirmed_at, created_at
        FROM v_customer_my_orders
        WHERE id = %s
        """,
        (order_id,),
    )
    if not order:
        return None
    items = query_all(
        """
        SELECT product_id, sku, name, qty, CAST(price AS DOUBLE) AS price,
               CAST(line_total AS DOUBLE) AS line_total
        FROM v_customer_my_order_items
        WHERE so_id = %s
        ORDER BY product_id
        """,
        (order_id,),
    )
    cust = query_one(
        "SELECT customer_name AS full_name, email, phone, address FROM Customers WHERE customer_id = %s",
        (customer_id,),
    )
    order["total_amount"] = float(order["total_amount"] or 0)
    order["total_units"] = int(order["total_units"] or 0)
    order["items"] = items
    order["customer"] = cust or {}
    return order


@api_bp.get("/shop/products")
@role_required("customer")
def shop_products():
    q = (request.args.get("q") or "").strip()
    cat = (request.args.get("category") or "").strip()
    page = max(1, request.args.get("page", default=1, type=int))
    per_page = max(1, min(request.args.get("per_page", default=12, type=int), 48))

    where_parts = []
    params = []
    if cat:
        where_parts.append("category = %s")
        params.append(cat)
    if q:
        where_parts.append("(name LIKE %s OR sku LIKE %s)")
        like = f"%{q}%"
        params.extend([like, like])

    where_sql = ("WHERE " + " AND ".join(where_parts)) if where_parts else ""
    total = int(query_one(f"SELECT COUNT(*) AS cnt FROM v_shop_catalog {where_sql}", tuple(params))["cnt"])
    rows = query_all(
        f"""
        SELECT id, sku, name, category, CAST(selling_price AS DOUBLE) AS selling_price,
               availability, stock_display, in_stock
        FROM v_shop_catalog
        {where_sql}
        ORDER BY in_stock DESC, name ASC
        LIMIT %s OFFSET %s
        """,
        tuple(params) + (per_page, (page - 1) * per_page),
    )
    for r in rows:
        r["in_stock"] = bool(r["in_stock"])
    return jsonify(items=rows, total=total, page=page, per_page=per_page)


@api_bp.get("/shop/categories")
@role_required("customer")
def shop_categories():
    rows = query_all("SELECT DISTINCT category FROM v_shop_catalog ORDER BY category")
    return jsonify([r["category"] for r in rows])


@api_bp.post("/shop/orders")
@role_required("customer")
@limiter.limit("10 per minute")
def shop_place_order():
    user = current_user()
    customer_id = user.get("customer_id")
    if not customer_id:
        return jsonify(error="Customer profile missing."), 403

    data = request.get_json(silent=True) or {}
    raw_items = data.get("items")
    if not isinstance(raw_items, list) or not raw_items:
        return jsonify(error="Your cart is empty. Add at least one item."), 400

    try:
        clean_items = [{"product_id": int(i["product_id"]), "qty": int(i["qty"])} for i in raw_items]
    except (KeyError, TypeError, ValueError):
        return jsonify(error="Each cart item needs a valid product and quantity."), 400

    out, _ = call_proc(
        "place_customer_order",
        (customer_id, user["user_id"], json.dumps(clean_items), 0, ""),
    )
    so_id = int(out[3])
    detail = _shop_order_detail(so_id, customer_id)
    return jsonify(detail or {"id": so_id, "no": out[4], "ok": True}), 201


@api_bp.get("/shop/orders")
@role_required("customer")
def shop_list_orders():
    orders = query_all(
        """
        SELECT id, no, order_date, status, CAST(total_amount AS DOUBLE) AS total_amount,
               CAST(total_units AS SIGNED) AS total_units, confirmed_at, created_at
        FROM v_customer_my_orders
        ORDER BY id DESC
        """
    )
    if orders:
        ids = [o["id"] for o in orders]
        placeholders = ",".join(["%s"] * len(ids))
        items = query_all(
            f"""
            SELECT so_id, product_id, sku, name, qty, CAST(price AS DOUBLE) AS price,
                   CAST(line_total AS DOUBLE) AS line_total
            FROM v_customer_my_order_items
            WHERE so_id IN ({placeholders})
            """,
            tuple(ids),
        )
        by_oid = {}
        for it in items:
            oid = it.pop("so_id")
            by_oid.setdefault(oid, []).append(it)
        for o in orders:
            o["items"] = by_oid.get(o["id"], [])
    return jsonify(orders)


@api_bp.get("/shop/orders/<int:order_id>")
@role_required("customer")
def shop_get_order(order_id):
    user = current_user()
    detail = _shop_order_detail(order_id, user.get("customer_id"))
    if not detail:
        # Return 404 (not 403) when order doesn't exist or belongs to another customer
        return jsonify(error="Order not found."), 404
    return jsonify(detail)


@api_bp.post("/shop/orders/<int:order_id>/cancel")
@role_required("customer")
def shop_cancel_order(order_id):
    user = current_user()
    call_proc("cancel_customer_order", (order_id, user.get("customer_id")))
    return jsonify(ok=True)


@api_bp.get("/shop/profile")
@role_required("customer")
def shop_get_profile():
    user = current_user()
    row = query_one(
        """
        SELECT c.customer_name AS full_name, u.username, c.email,
               COALESCE(c.phone, '') AS phone, COALESCE(c.address, '') AS address
        FROM Customers c
        JOIN Users u ON u.customer_id = c.customer_id
        WHERE c.customer_id = %s AND u.user_id = %s
        """,
        (user["customer_id"], user["user_id"]),
    )
    if not row:
        return jsonify(error="Profile not found."), 404
    return jsonify(row)


@api_bp.put("/shop/profile")
@role_required("customer")
def shop_update_profile():
    user = current_user()
    data = request.get_json(silent=True) or {}
    full_name = (data.get("full_name") or "").strip()
    phone = (data.get("phone") or "").strip() or None
    address = (data.get("address") or "").strip() or None
    if not full_name:
        return jsonify(error="Full name is required."), 400

    execute(
        """
        UPDATE Customers
        SET customer_name = %s, contact_person = %s, phone = %s, address = %s
        WHERE customer_id = %s
        """,
        (full_name, full_name, phone, address, user["customer_id"]),
    )
    execute(
        "UPDATE Users SET full_name = %s WHERE user_id = %s",
        (full_name, user["user_id"]),
    )
    session["user"] = {**user, "full_name": full_name}
    return jsonify(ok=True, full_name=full_name, phone=phone or "", address=address or "")
