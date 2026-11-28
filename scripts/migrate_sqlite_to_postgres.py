"""One-off: copies users from the old data/precedent.db (SQLite) into Postgres, as admins.

    uv run python scripts/migrate_sqlite_to_postgres.py
"""
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import config, db  # noqa: E402

db.run_migrations()  # schema must exist regardless of whether there's old SQLite data to migrate

sqlite_path = config.DATA_DIR / "precedent.db"
if not sqlite_path.exists():
    sys.exit(f"No SQLite database at {sqlite_path}; nothing to migrate.")

with closing(sqlite3.connect(sqlite_path)) as c:
    rows = c.execute("SELECT username, display_name, pw_hash FROM users").fetchall()

migrated = 0
with db.pool().connection() as conn:
    for username, display_name, pw_hash in rows:
        cur = conn.execute("""INSERT INTO users (username, display_name, pw_hash, role)
                               VALUES (%s, %s, %s, 'admin') ON CONFLICT (username) DO NOTHING""",
                            (username, display_name, pw_hash))
        migrated += cur.rowcount

print(f"Migrated {migrated} of {len(rows)} user(s) from {sqlite_path} into Postgres.")
