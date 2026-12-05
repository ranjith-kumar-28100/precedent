"""Create a dashboard user (stored in data/precedent.db with a scrypt hash). The password is prompted, never echoed.

    uv run python scripts/create_user.py ranjith --name "Ranjith Kumar G"
"""
import argparse
import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import auth, db  # noqa: E402

p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
p.add_argument("username")
p.add_argument("--name", help="display name shown in the app")
p.add_argument("--role", choices=["viewer", "negotiator", "admin"])
a = p.parse_args()
db.run_migrations()  # creates the schema on a brand-new Postgres; a no-op once it already exists
pw = getpass.getpass(f"Password for {a.username} (min {auth.MIN_PASSWORD} chars): ")
if pw != getpass.getpass("Repeat password: "):
    sys.exit("Passwords don't match.")
role = a.role or ("admin" if auth.user_count() == 0 else "viewer")
try:
    auth.create_user(a.username, pw, a.name, role)
except ValueError as e:
    sys.exit(f"Not created: {e}")
print(f"Created {a.username} as {role}. Users: {auth.user_count()}. "
      f"Set AUTH_ENABLED=1 in .env and restart the API to require sign-in.")
