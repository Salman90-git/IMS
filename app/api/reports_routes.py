"""Reports endpoints backed by MySQL views and ADBMS analytical views."""
from flask import jsonify
from mysql.connector import Error as MySQLError

from ..auth import role_required
from ..db import query_all
from . import api_bp


@api_bp.get("/reports")
@role_required("admin", "manager", "viewer")
def reports():
    sales = query_all(
        "SELECT month_label AS month, CAST(total_revenue AS DOUBLE) AS total, order_count, units_sold FROM monthly_sales_report"
    )
    valuation = query_all(
        """
        SELECT category, CAST(cost_value AS DOUBLE) AS value,
               CAST(retail_value AS DOUBLE) AS retail_value, total_units
        FROM stock_valuation
        ORDER BY cost_value DESC
        """
    )
    top = query_all(
        """
        SELECT name, CAST(units AS SIGNED) AS units, CAST(revenue AS DOUBLE) AS revenue
        FROM top_selling_products
        LIMIT 10
        """
    )
    suppliers = query_all(
        """
        SELECT supplier_name AS name, total_orders, received_orders, pending_orders,
               CAST(total_spend AS DOUBLE) AS total_spend
        FROM supplier_performance
        ORDER BY total_spend DESC
        """
    )

    # Optional Phase 3 analytical views (graceful fallback if migration 001 not yet run)
    analytics = {}
    try:
        analytics["warehouse_ranks"] = query_all(
            """
            SELECT warehouse_name, product_name, quantity_on_hand,
                   CAST(stock_value AS DOUBLE) AS stock_value, value_rank
            FROM v_warehouse_product_rank
            WHERE value_rank <= 5
            ORDER BY warehouse_name, value_rank
            """
        )
        analytics["sales_rollup"] = query_all(
            """
            SELECT COALESCE(sales_year, 'ALL YEARS') AS sales_year,
                   COALESCE(sales_month, 'SUBTOTAL') AS sales_month,
                   order_count, CAST(total_revenue AS DOUBLE) AS total_revenue
            FROM v_monthly_sales_rollup
            """
        )
    except MySQLError:
        analytics = {"warehouse_ranks": [], "sales_rollup": []}

    return jsonify(
        sales=sales,
        valuation=valuation,
        top=top,
        suppliers=suppliers,
        analytics=analytics,
    )
