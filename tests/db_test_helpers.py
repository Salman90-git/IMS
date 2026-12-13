"""Privileged test database helpers guarded strictly to *_test databases.

Never uses the runtime Flask DB_USER/DB_PASSWORD (`stockroom_app`). Always reads
TEST_ADMIN_USER / TEST_ADMIN_PASSWORD and refuses to run against any database
whose name does not end with `_test`.
"""
import mysql.connector

from app.config import Config


def assert_test_db_name(db_name: str) -> str:
    """Refuse admin operations unless the target schema name explicitly ends with '_test'."""
    if not db_name or not str(db_name).endswith("_test"):
        raise RuntimeError(
            f"Refusing to run admin test helper against non-test database {db_name!r}. "
            "Target database name must end with '_test'."
        )
    return db_name


def get_admin_connection(db_name: str = "stockroom_ims_test", autocommit: bool = False):
    """Connect as TEST_ADMIN_USER/TEST_ADMIN_PASSWORD, strictly restricted to *_test databases."""
    assert_test_db_name(db_name)
    admin_user = Config.TEST_ADMIN_USER
    admin_password = Config.TEST_ADMIN_PASSWORD
    if not admin_user or not admin_password:
        raise RuntimeError(
            "TEST_ADMIN_USER and TEST_ADMIN_PASSWORD must be configured in .env for admin-privilege DB tests."
        )
    return mysql.connector.connect(
        host=Config.DB_HOST,
        port=Config.DB_PORT,
        user=admin_user,
        password=admin_password,
        database=db_name,
        charset="utf8mb4",
        autocommit=autocommit,
    )


def admin_execute(sql: str, params=None, db_name: str = "stockroom_ims_test"):
    """Run an admin cleanup/setup statement (e.g., DELETE test rows, DDL) against a *_test database."""
    conn = get_admin_connection(db_name=db_name, autocommit=False)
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
        conn.close()
