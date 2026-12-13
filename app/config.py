"""Application configuration loaded from environment variables (.env)."""
import os
from datetime import timedelta
from dotenv import load_dotenv

load_dotenv()


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-insecure-secret-change-in-prod")
    # Limited application database credentials (always used by the running Flask app)
    DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
    DB_PORT = int(os.getenv("DB_PORT", "3306"))
    DB_USER = os.getenv("DB_USER", "stockroom_app")
    DB_PASSWORD = os.getenv("DB_PASSWORD", "")
    DB_NAME = os.getenv("DB_NAME", "stockroom_ims")
    DB_POOL_SIZE = int(os.getenv("DB_POOL_SIZE", "8"))

    # Privileged credentials used ONLY by *_test setup/teardown helpers and rebuild_db.ps1
    TEST_ADMIN_USER = os.getenv("TEST_ADMIN_USER", "")
    TEST_ADMIN_PASSWORD = os.getenv("TEST_ADMIN_PASSWORD", "")

    # Cookie & session timeout hardening
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true"
    PERMANENT_SESSION_LIFETIME = timedelta(
        minutes=int(os.getenv("SESSION_TIMEOUT_MINUTES", "60"))
    )

    # CSRF & Brute-force protection
    CSRF_ENABLED = os.getenv("CSRF_ENABLED", "true").lower() == "true"
    RATELIMIT_STORAGE_URI = os.getenv("RATELIMIT_STORAGE_URI", "memory://")
    MAX_LOGIN_ATTEMPTS = int(os.getenv("MAX_LOGIN_ATTEMPTS", "5"))
    LOCKOUT_MINUTES = int(os.getenv("LOCKOUT_MINUTES", "15"))

    TESTING = False


class TestingConfig(Config):
    TESTING = True
    CSRF_ENABLED = False
    RATELIMIT_ENABLED = False
