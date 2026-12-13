"""Flask application factory for StockRoom IMS."""
from datetime import timedelta
from flask import Flask, jsonify
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

from .config import Config
from .db import init_pool

limiter = Limiter(key_func=get_remote_address, default_limits=[])


def create_app(config_class=Config):
    import logging

    app = Flask(__name__)
    app.config.from_object(config_class)
    if app.logger.level == logging.NOTSET or app.logger.level > logging.INFO:
        app.logger.setLevel(logging.INFO)

    # Initialize MySQL connection pool unless running with a mocked DB in unit tests
    if not app.config.get("TESTING"):
        init_pool(app)

    limiter.storage_uri = app.config.get("RATELIMIT_STORAGE_URI", "memory://")
    limiter.enabled = app.config.get("RATELIMIT_ENABLED", True)
    limiter.init_app(app)

    from .api import api_bp
    app.register_blueprint(api_bp)

    @app.get("/")
    def index():
        """Legacy Jinja templates were retired in favor of the React SPA + JSON API."""
        return jsonify(
            service="StockRoom Inventory Management API",
            status="running",
            api_prefix="/api",
            frontend_dev="http://localhost:5173",
        )

    @app.errorhandler(429)
    def rate_limit_handler(err):
        return jsonify(error="Too many requests. Please wait a moment and try again."), 429

    @app.errorhandler(404)
    def not_found_handler(err):
        return jsonify(error="Endpoint not found."), 404

    @app.errorhandler(405)
    def method_not_allowed_handler(err):
        return jsonify(error="Method not allowed."), 405

    return app
