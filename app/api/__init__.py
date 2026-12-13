"""JSON API blueprint (/api) for the StockRoom React frontend."""
from flask import Blueprint, jsonify
from mysql.connector import Error as MySQLError

from ..auth import validate_csrf
from ..db import friendly_db_error

api_bp = Blueprint("api", __name__, url_prefix="/api")


@api_bp.before_request
def csrf_protect():
    return validate_csrf()


@api_bp.errorhandler(MySQLError)
def handle_mysql_error(err):
    msg, status = friendly_db_error(err)
    return jsonify(error=msg), status


@api_bp.get("/health")
def health():
    return jsonify(ok=True)


# Import route modules so decorators register on api_bp
from . import auth_routes, inventory_routes, orders_routes, admin_routes, reports_routes, shop_routes  # noqa: E402, F401
