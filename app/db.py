"""Postgres connection pool and migration runner for the auth/session store.

Lazy: nothing here touches the network at import time. `pool()` opens the connection pool on first use
only, so the app starts and local runs/tests with AUTH_ENABLED unset never need Postgres reachable.
"""
from pathlib import Path

from psycopg_pool import ConnectionPool

from . import config

MIGRATIONS_DIR = config.ROOT / "db" / "migrations"

_pool: ConnectionPool | None = None


def pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        url = config.env("DATABASE_URL")
        if not url:
            # An empty conninfo string makes libpq fall back to its own defaults (host port 5432), which on
            # this machine is Hindsight's embedded Postgres, not this app's — and the failure that follows is a
            # confusing ~30s hang rather than an error. Fail fast and say what's wrong instead.
            raise RuntimeError("DATABASE_URL is not set — see .env.example")
        _pool = ConnectionPool(url, min_size=1, max_size=10, kwargs={"autocommit": True}, open=True)
    return _pool


def reset_pool() -> None:
    """Test-only: drops the cached pool so the next call to pool() reconnects (e.g. to a fresh container)."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def run_migrations() -> None:
    """Applies db/migrations/*.sql not yet recorded in schema_migrations, in filename order."""
    with pool().connection() as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())""")
        applied = {row[0] for row in conn.execute("SELECT version FROM schema_migrations").fetchall()}
        for file in sorted(Path(MIGRATIONS_DIR).glob("*.sql")):
            if file.name in applied:
                continue
            try:
                conn.execute(file.read_text())
            except Exception:
                # Some migrations may not be valid as a single multi-statement execute() call on the
                # installed psycopg version; these files never embed a semicolon inside a string, so a
                # naive split on statement boundaries is safe.
                for stmt in file.read_text().split(";\n"):
                    stmt = stmt.strip()
                    if stmt:
                        conn.execute(stmt)
            conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (file.name,))
