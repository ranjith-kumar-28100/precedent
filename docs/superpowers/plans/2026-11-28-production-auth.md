# Production-Grade Auth & Authorization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Precedent's auth store from SQLite to a Dockerized Postgres, add a three-tier role model (`viewer` / `negotiator` / `admin`) enforced on every relevant API route and in the UI, add refresh tokens to the API/JWT path, and give admins a Users page instead of a CLI script.

**Architecture:** A new `app/db.py` owns a lazy `psycopg` connection pool and a tiny file-based migration runner; `app/auth.py` is ported from `sqlite3` to this pool, gains `role`/`is_active`/refresh-token functions, and exposes a `require_role(*roles)` FastAPI dependency. `app/main.py`'s existing `guard()` middleware gains a `request.state.is_service` flag and every mutating/LLM-cost route gets a `require_role` dependency. The frontend mirrors the same three roles: a `role` field on `AuthUser` drives disabled-not-hidden controls and a new admin-only Users page.

**Tech Stack:** FastAPI, `psycopg[binary,pool]` (v3), Postgres 16 via Docker Compose, `testcontainers[postgres]` for tests, React/TypeScript (existing stack, no new frontend libraries).

**Spec:** `docs/superpowers/specs/2026-11-28-production-auth-design.md`

## Global Constraints

- Postgres runs on host port **5433** (container 5432) — port 5432 is already Hindsight's embedded `pg0` on this machine.
- Roles are exactly `viewer`, `negotiator`, `admin` — no others, no per-vendor scoping.
- Existing security parameters are unchanged: scrypt `n=2**14, r=8, p=1`; `MIN_PASSWORD=10`; `MAX_FAILS=5` / `LOCK_SECONDS=900`; `SESSION_HOURS` default 8; `JWT_MINUTES` default 30; JWT secret minimum 32 chars; JWT algorithm pinned to HS256.
- New env vars (added to `.env.example` only, never to the real `.env`): `DATABASE_URL=postgresql://precedent:precedent@localhost:5433/precedent`, `REFRESH_TOKEN_DAYS` (default 14).
- The service token (`API_SERVICE_TOKEN`, used by Band agents) must keep working on every `negotiator`-tier route, and must never reach `/api/admin/*`.
- No ORM — raw SQL via `psycopg`, matching the project's existing no-ORM, hand-written-SQL style in `auth.py`.
- Auth must stay fully off (no DB touched, no behavior change) when `AUTH_ENABLED` is unset/`0`, exactly as today.

## Review Focus

- Deactivating a user must cut off their *already-issued* session cookie and JWT on their very next request, not just block new logins.
- A `viewer` or `negotiator` calling an admin route directly (`curl`, not the UI) must get 403 — the UI hiding a button is not the enforcement.
- The service token must satisfy `require_role("negotiator", "admin")` but must always 403 on `require_role("admin")`-only routes.
- A refresh token that's replayed after it was already rotated (reuse of a dead token) must revoke every refresh token for that user, not just reject the one request.
- An admin must not be able to demote or deactivate the account they're currently signed in as.

---

### Task 1: Postgres foundation — Docker, migrations, pool, and the auth/test port

**Files:**
- Create: `docker-compose.yml`
- Create: `db/migrations/001_init.sql`
- Create: `app/db.py`
- Modify: `app/auth.py` (full rewrite of the storage layer; function behavior preserved except as noted below)
- Modify: `app/main.py:84-93` (`/api/auth/me` response gains `role`; `/api/auth/login` response gains `role`)
- Modify: `tests/conftest.py` (`api` fixture)
- Modify: `tests/test_auth.py`, `tests/test_jwt.py` (port off `sqlite3.connect(auth.db_path())`)
- Modify: `pyproject.toml` (add `psycopg[binary,pool]>=3.2`, dev dep `testcontainers[postgres]>=4.0`)
- Modify: `.env.example` (add `DATABASE_URL`, `REFRESH_TOKEN_DAYS`)

**Interfaces:**
- Produces (used by every later task):
  - `db.pool() -> psycopg_pool.ConnectionPool` — lazy singleton, `autocommit=True`.
  - `db.reset_pool() -> None` — test-only, drops the cached pool.
  - `db.run_migrations() -> None` — applies `db/migrations/*.sql` not yet in `schema_migrations`, in filename order.
  - `auth.create_user(username: str, password: str, display_name: str | None = None, role: str = "viewer", created_by: int | None = None) -> None`
  - `auth.user_count() -> int`
  - `auth.authenticate(username: str, password: str, ip: str) -> tuple[int, dict] | None` — user dict now `{"id", "username", "display_name", "role"}`; inactive users are treated as unknown.
  - `auth.login(username, password, ip) -> tuple[str, dict] | None`
  - `auth.user_for(token: str | None) -> dict | None` / `auth.user_for_jwt(token: str | None) -> dict | None` — both filter `is_active = TRUE` live on every call.
  - `auth.logout(token) -> None`
  - All existing JWT functions (`issue_jwt`, `_claims`, `revoke_jwt`, `bearer`, `jwt_minutes`) unchanged in signature.

**Step 1: Write `docker-compose.yml`**

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: precedent
      POSTGRES_USER: precedent
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-precedent}
    ports: ["5433:5432"]
    volumes: ["precedent_pg_data:/var/lib/postgresql/data"]
volumes:
  precedent_pg_data:
```

- [ ] Done.

**Step 2: Write `db/migrations/001_init.sql`**

```sql
CREATE EXTENSION IF NOT EXISTS citext;
CREATE TYPE user_role AS ENUM ('viewer', 'negotiator', 'admin');

CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  username      CITEXT UNIQUE NOT NULL,
  display_name  TEXT NOT NULL,
  pw_hash       TEXT NOT NULL,
  role          user_role NOT NULL DEFAULT 'viewer',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by    BIGINT REFERENCES users(id)
);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE refresh_tokens (
  token_hash   TEXT PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  replaced_by  TEXT
);

CREATE TABLE revoked_jwts (
  jti         TEXT PRIMARY KEY,
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE login_attempts (
  id        BIGSERIAL PRIMARY KEY,
  username  TEXT NOT NULL,
  ip        TEXT NOT NULL,
  success   BOOLEAN NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Note: `ip` columns are `TEXT`, not `INET` — Starlette's `TestClient` reports the client host as the literal string `"testclient"`, which is not a valid `INET` literal, and nothing in this app does CIDR-style queries that would need the native type.

- [ ] Done.

**Step 3: Write `app/db.py`**

```python
def pool() -> ConnectionPool: ...      # creates ConnectionPool(config.env("DATABASE_URL"), min_size=1, max_size=10, kwargs={"autocommit": True}, open=True) on first call, caches it
def reset_pool() -> None: ...          # closes and clears the cached pool (test-only)
def run_migrations() -> None: ...      # CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
                                        # then for each db/migrations/*.sql not in schema_migrations (sorted by filename):
                                        #   conn.execute(file.read_text()); conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (file.name,))
                                        # (each migration file must be a single execute() call — if psycopg rejects a
                                        # multi-statement file, split conservatively on ";\n"; these migrations never
                                        # embed a semicolon inside a string, so a naive split is safe)
```

- [ ] Done.

**Step 4: Add the `testcontainers`-backed `api` fixture to `tests/conftest.py`**

```python
@pytest.fixture(scope="session")
def postgres_container():
    from testcontainers.postgres import PostgresContainer
    with PostgresContainer("postgres:16-alpine") as pg:
        yield pg

@pytest.fixture
def api(monkeypatch, postgres_container):
    from fastapi.testclient import TestClient
    from app import auth, db, main
    monkeypatch.setenv("DATABASE_URL", postgres_container.get_connection_url(driver=None))
    db.reset_pool()
    db.run_migrations()
    monkeypatch.setattr(auth, "_FAILS", {})
    # ... keep the existing CUSTOM_VENDORS/LOGGED_OUTCOMES/SUGGESTIONS_CACHE/SUGGESTIONS/HISTORY monkeypatches unchanged
    yield TestClient(main.app)
    with db.pool().connection() as conn:
        conn.execute("TRUNCATE users, sessions, refresh_tokens, revoked_jwts, login_attempts RESTART IDENTITY CASCADE")
```

`get_connection_url(driver=None)` returns a plain `postgresql://` URL — pass `driver=None` explicitly since `psycopg` (not SQLAlchemy) needs no driver suffix; adjust to whatever the installed `testcontainers` version's equivalent call is if this exact signature has changed.

- [ ] Done.

**Step 5: Rewrite `app/auth.py`'s storage layer**

Every function keeps its existing name and purpose; replace the `sqlite3`/`closing(_conn())` bodies with `db.pool().connection()` and `%s`-style placeholders. Specific behavior changes:
- `create_user` gains `role: str = "viewer"` and `created_by: int | None = None` parameters; inserts them.
- `authenticate` also inserts a `login_attempts` row (`username`, `ip`, `success`) on every attempt, and its user lookup adds `AND is_active = TRUE` and selects `role` and `id` too.
- `user_for` / `user_for_jwt` add `AND u.is_active = TRUE` to their joins and select `role`.
- Keep `_FAILS`/`locked_for`/`_record_fail`/`_clear_fails` exactly as they are (in-memory, DB-independent).
- Keep `_EPHEMERAL_SECRET`, `_SCRYPT`, `_DUMMY`, `hash_password`, `verify_password`, `issue_jwt`, `_claims`, `revoke_jwt`, `bearer`, `service_ok`, `enabled`, `cookie_secure` unchanged.
- Add `require_role(*roles: str)`:

```python
def require_role(*roles: str):
    """FastAPI dependency: 403s unless the caller's role is in `roles`. A no-op when auth is off. The service
    token satisfies any check that doesn't require "admin" — it has no accountable human identity."""
    def check(request: Request) -> None:
        if not enabled():
            return
        if getattr(request.state, "is_service", False) and "admin" not in roles:
            return
        user = request.state.user
        if not user or user["role"] not in roles:
            raise HTTPException(403, "Your role doesn't allow this.")
    return Depends(check)
```

(Requires `from fastapi import Depends, HTTPException, Request` added to `auth.py`'s imports.)

- [ ] Done.

**Step 6: Update `app/main.py`'s `guard()` and the two `/api/auth/*` responses**

- `guard()` (currently `app/main.py:24-36`): initialize `request.state.is_service = False`; when `auth.user_for(...) or auth.user_for_jwt(...)` returns nothing, check `auth.service_ok(authz)` — on success set `request.state.is_service = True` and continue instead of 401; on failure, 401 as today.
- `/api/auth/login` (`main.py:46`) and `/api/auth/me` (`main.py:84`): both already return the `dict` from `auth.login`/`auth.user_for`/`auth.user_for_jwt`, which now includes `role` — no handler code changes needed, only the dependent tests (next step).

- [ ] Done.

**Step 7: Port `tests/test_auth.py` and `tests/test_jwt.py` off SQLite**

- Replace every `sqlite3.connect(auth.db_path())` with `db.pool().connection()` and `%s` placeholders (e.g. `test_expired_session_is_rejected`, `test_database_never_holds_secrets_in_plain_text`, `test_logout_revokes_the_token`, `test_deleting_a_user_kills_their_tokens`).
- `revoked_tokens` → `revoked_jwts` (table renamed per the schema above).
- `test_login_sets_secure_cookie_and_unlocks_api` and `test_logged_outcome_records_who_signed_in`: update the expected JSON to include `"role": "viewer"` (the `secured` fixture's `auth.create_user(...)` call doesn't pass a role, so it defaults to `viewer`).
- Delete `test_create_user_validation`'s and `test_duplicate_user_rejected`'s dependence on `tmp_path`/SQLite specifics — they call `auth.create_user` directly and need no change beyond using the new `api` fixture.
- Add `test_deactivated_user_loses_access_immediately(secured)`: log in, grab the cookie, `UPDATE users SET is_active = FALSE WHERE username = 'ranjith'` via `db.pool()`, assert the next `GET /api/vendors` with that cookie is 401.
- Add `test_auth_unreachable_fails_closed(secured, monkeypatch)`: `monkeypatch.setattr(db, "pool", lambda: (_ for _ in ()).throw(RuntimeError("db down")))`, log in first, then assert a subsequent `GET /api/vendors` raises/500s rather than succeeding — proves the guard doesn't silently fail open.

- [ ] Write the two new tests above.
- [ ] Run: `uv run pytest tests/test_auth.py tests/test_jwt.py -v`
Expected: all pass (Docker must be running locally for `testcontainers` to start Postgres).

- [ ] **Step 8: Commit**

```bash
git add docker-compose.yml db/migrations/001_init.sql app/db.py app/auth.py app/main.py tests/conftest.py tests/test_auth.py tests/test_jwt.py pyproject.toml .env.example uv.lock
git commit -m "feat(auth): move user/session store from SQLite to Postgres"
```

---

### Task 2: Role enforcement on existing routes

**Files:**
- Modify: `app/main.py` (add `Depends(auth.require_role(...))` to the routes below)
- Test: `tests/test_roles.py` (new)

**Interfaces:**
- Consumes: `auth.require_role(*roles)` from Task 1.
- Produces: nothing new consumed by later tasks (Task 4 adds its own admin routes with the same dependency).

**Step 1: Write the failing tests in `tests/test_roles.py`**

```python
NEGOTIATOR_ROUTES = [
    ("POST", "/api/vendors", {"name": "Test Co", "category": "x", "list_price_usd_annual": 1000}),
    ("POST", "/api/brief", {"vendor_id": "v01", "use_memory": "on"}),
    ("POST", "/api/outcome", {"vendor_id": "v01", "tactic_used": "multi_year", "ask_discount": 0.1,
                              "final_discount": 0.1, "outcome": "won", "notes": "x"}),
    ("POST", "/api/verify/draft", {"vendor_id": "v01", "items": []}),
    ("POST", "/api/verify/confirm", {"vendor_id": "v01", "claim": "x", "answer": "y"}),
    ("POST", "/api/chat", {"message": "hi"}),
    ("POST", "/api/eval/run", {}),
]

@pytest.fixture
def as_viewer(secured):
    auth.create_user("viewer1", PW, role="viewer")
    secured.post("/api/auth/login", json={"username": "viewer1", "password": PW})
    return secured

@pytest.mark.parametrize("method,path,body", NEGOTIATOR_ROUTES)
def test_viewer_is_blocked_from_negotiator_routes(as_viewer, method, path, body):
    assert as_viewer.request(method, path, json=body).status_code == 403

def test_viewer_can_still_read(as_viewer):
    assert as_viewer.get("/api/vendors").status_code == 200

def test_negotiator_can_use_negotiator_routes(secured):
    auth.create_user("neg1", PW, role="negotiator")
    secured.post("/api/auth/login", json={"username": "neg1", "password": PW})
    assert secured.get("/api/vendors").status_code == 200
    # one representative mutating call, with its real dependencies stubbed exactly as test_auth.py does
    ...

def test_service_token_reaches_negotiator_routes(secured, monkeypatch):
    monkeypatch.setenv("API_SERVICE_TOKEN", "s3rvice-token-for-band")
    hdr = {"Authorization": "Bearer s3rvice-token-for-band"}
    assert secured.get("/api/vendors", headers=hdr).status_code == 200
```

(The `test_negotiator_can_use_negotiator_routes` body needs the same memory/LLM stubs `test_auth.py`'s `test_logged_outcome_records_who_signed_in` already uses — reuse that pattern for whichever single route you pick as the representative case; it doesn't need to cover all seven. The service-token-vs-admin-routes case belongs to Task 4, since `/api/admin/*` doesn't exist until then.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run pytest tests/test_roles.py -v`
Expected: FAIL — routes don't 403 yet (viewer can currently do everything).

- [ ] **Step 3: Add `Depends(auth.require_role("negotiator", "admin"))` to each of the seven routes**

`app/main.py` — add the dependency parameter to the handler signatures at (line numbers as of this plan; re-check before editing, Task 1 may have shifted them slightly):
`add_vendor` (`:187`), `brief` (`:229`), `log_outcome` (`:248`), `verify_draft` (`:272`), `verify_confirm` (`:304`), `chat` (`:337`), `eval_run` (`:471`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run pytest tests/test_roles.py tests/test_auth.py tests/test_jwt.py -v`
Expected: PASS (re-running the earlier suites guards against a role check accidentally blocking the existing `secured` fixture's negotiator-equivalent default — note `auth.create_user` in `test_auth.py`'s and `test_jwt.py`'s `secured` fixtures defaults to `role="viewer"`, so update both fixtures' calls to pass `role="negotiator"` so the pre-existing tests for mutating routes still pass).

- [ ] **Step 5: Commit**

```bash
git add app/main.py tests/test_roles.py tests/test_auth.py
git commit -m "feat(auth): enforce negotiator/admin role on mutating and LLM-cost routes"
```

---

### Task 3: Refresh tokens for the API/JWT path

**Files:**
- Modify: `app/auth.py` (new functions)
- Modify: `app/main.py:61-74` (`/api/auth/token`), add `/api/auth/refresh`
- Modify: `tests/test_jwt.py` (new tests)

**Interfaces:**
- Produces:
  - `auth.issue_refresh_token(user_id: int) -> str`
  - `auth.rotate_refresh_token(token: str) -> tuple[str, dict] | None` — returns `(new refresh token, user dict)` or `None`; on reuse of an already-rotated token, revokes every refresh token belonging to that user before returning `None`.
  - `auth.revoke_all_refresh_tokens(user_id: int) -> None`

**Step 1: Write the failing tests**

```python
def test_token_response_includes_a_refresh_token(secured):
    body = _token(secured).json()
    assert "refresh_token" in body and body["refresh_token"]

def test_refresh_rotates_and_issues_a_new_access_token(secured):
    r1 = _token(secured).json()
    r2 = secured.post("/api/auth/refresh", json={"refresh_token": r1["refresh_token"]}).json()
    assert r2["access_token"] != r1["access_token"] and r2["refresh_token"] != r1["refresh_token"]
    assert secured.get("/api/vendors", headers=_hdr(r2["access_token"])).status_code == 200

def test_reusing_a_rotated_refresh_token_revokes_the_whole_chain(secured):
    r1 = _token(secured).json()
    r2 = secured.post("/api/auth/refresh", json={"refresh_token": r1["refresh_token"]}).json()
    # replay the dead r1 refresh token
    assert secured.post("/api/auth/refresh", json={"refresh_token": r1["refresh_token"]}).status_code == 401
    # the chain is now fully revoked, including r2's refresh token
    assert secured.post("/api/auth/refresh", json={"refresh_token": r2["refresh_token"]}).status_code == 401

def test_expired_refresh_token_is_rejected(secured):
    r1 = _token(secured).json()
    with db.pool().connection() as conn:
        conn.execute("UPDATE refresh_tokens SET expires_at = now() - interval '1 day'")
    assert secured.post("/api/auth/refresh", json={"refresh_token": r1["refresh_token"]}).status_code == 401
```

- [ ] **Step 2: Run to verify failure**

Run: `uv run pytest tests/test_jwt.py -v -k refresh`
Expected: FAIL (`/api/auth/refresh` doesn't exist; `refresh_token` not in response)

- [ ] **Step 3: Implement `issue_refresh_token`, `rotate_refresh_token`, `revoke_all_refresh_tokens` in `app/auth.py`**

`issue_refresh_token`: generate `secrets.token_urlsafe(32)`, insert hashed (reuse the existing `_h()` helper) with `expires_at = now() + REFRESH_TOKEN_DAYS days` (read `REFRESH_TOKEN_DAYS` via `config.env("REFRESH_TOKEN_DAYS", "14")`).
`rotate_refresh_token`: look up by hash; if missing → `None`; if `revoked_at` is already set → call `revoke_all_refresh_tokens(user_id)`, return `None`; otherwise set `revoked_at = now()`, `replaced_by = <new hash>` on the old row, insert the new row, return `(new_token, user_dict)` (user dict fetched the same way `user_for` does, filtering `is_active`).

- [ ] **Step 4: Wire `/api/auth/token` and add `/api/auth/refresh` in `app/main.py`**

`auth_token` (`:61`): after `auth.issue_jwt(got[1])`, also call `auth.issue_refresh_token(got[0])` and add `"refresh_token": refresh` to the returned dict.

```python
class RefreshReq(BaseModel):
    refresh_token: str = Field(min_length=1)

@app.post("/api/auth/refresh")
def auth_refresh(req: RefreshReq):
    got = auth.rotate_refresh_token(req.refresh_token)
    if not got:
        raise HTTPException(401, "Invalid or expired refresh token.")
    new_refresh, user = got
    access, ttl = auth.issue_jwt(user)
    return {"access_token": access, "refresh_token": new_refresh, "token_type": "bearer", "expires_in": ttl}
```

Add `"/api/auth/refresh"` to `PUBLIC_API`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `uv run pytest tests/test_jwt.py -v`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add app/auth.py app/main.py tests/test_jwt.py
git commit -m "feat(auth): add refresh tokens with rotation and reuse detection"
```

---

### Task 4: Admin user-management API

**Files:**
- Modify: `app/auth.py` (new functions)
- Modify: `app/main.py` (new routes)
- Test: `tests/test_admin.py` (new)

**Interfaces:**
- Consumes: `auth.require_role` (Task 1).
- Produces:
  - `auth.list_users() -> list[dict]` — each `{"id", "username", "display_name", "role", "is_active", "created_at"}`.
  - `auth.user_by_id(user_id: int) -> dict | None`
  - `auth.update_user(user_id: int, *, role: str | None = None, is_active: bool | None = None) -> None` — when `is_active` is set to `False`, also deletes that user's rows from `sessions` and `refresh_tokens` in the same call.
  - `auth.recent_logins(limit: int = 50) -> list[dict]` — each `{"username", "ip", "success", "at"}`, newest first.

**Step 1: Write the failing tests**

```python
@pytest.fixture
def as_admin(secured):
    return secured  # the `secured` fixture's user is role="negotiator" per Task 2 — create a dedicated admin

@pytest.fixture
def admin_client(api, monkeypatch):
    monkeypatch.setenv("AUTH_ENABLED", "1")
    auth.create_user("boss", PW, role="admin")
    api.post("/api/auth/login", json={"username": "boss", "password": PW})
    return api

def test_non_admin_cannot_list_users(secured):  # secured's user is a negotiator (Task 2)
    assert secured.get("/api/admin/users").status_code == 403

def test_admin_can_create_list_and_update_a_user(admin_client):
    r = admin_client.post("/api/admin/users", json={"username": "newhire", "password": PW, "role": "viewer"})
    assert r.status_code == 200
    users = admin_client.get("/api/admin/users").json()
    assert any(u["username"] == "newhire" and u["role"] == "viewer" for u in users)
    uid = next(u["id"] for u in users if u["username"] == "newhire")
    assert admin_client.patch(f"/api/admin/users/{uid}", json={"role": "negotiator"}).status_code == 200
    assert next(u for u in admin_client.get("/api/admin/users").json() if u["id"] == uid)["role"] == "negotiator"

def test_deactivating_a_user_revokes_their_session(admin_client):
    admin_client.post("/api/admin/users", json={"username": "gone", "password": PW, "role": "viewer"})
    uid = next(u["id"] for u in admin_client.get("/api/admin/users").json() if u["username"] == "gone")
    other = TestClient(main.app)
    other.post("/api/auth/login", json={"username": "gone", "password": PW})
    assert other.get("/api/vendors").status_code == 200
    admin_client.patch(f"/api/admin/users/{uid}", json={"is_active": False})
    assert other.get("/api/vendors").status_code == 401

def test_admin_cannot_demote_or_deactivate_self(admin_client):
    uid = next(u["id"] for u in admin_client.get("/api/admin/users").json() if u["username"] == "boss")
    assert admin_client.patch(f"/api/admin/users/{uid}", json={"role": "viewer"}).status_code == 400
    assert admin_client.patch(f"/api/admin/users/{uid}", json={"is_active": False}).status_code == 400

def test_recent_logins_lists_attempts(admin_client):
    admin_client.post("/api/auth/login", json={"username": "boss", "password": "wrong"})
    logins = admin_client.get("/api/admin/logins").json()
    assert any(l["username"] == "boss" and l["success"] is False for l in logins)

def test_service_token_cannot_reach_admin_routes(secured, monkeypatch):
    monkeypatch.setenv("API_SERVICE_TOKEN", "s3rvice-token-for-band")
    hdr = {"Authorization": "Bearer s3rvice-token-for-band"}
    assert secured.get("/api/admin/users", headers=hdr).status_code == 403
```

- [ ] **Step 2: Run to verify failure**

Run: `uv run pytest tests/test_admin.py -v`
Expected: FAIL (routes don't exist — 404)

- [ ] **Step 3: Implement `list_users`, `user_by_id`, `update_user`, `recent_logins` in `app/auth.py`**

- [ ] **Step 4: Implement the routes in `app/main.py`**

```python
class CreateUserReq(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    display_name: str | None = None
    password: str = Field(min_length=10, max_length=200)
    role: str = Field(pattern="^(viewer|negotiator|admin)$")

class UpdateUserReq(BaseModel):
    role: str | None = Field(None, pattern="^(viewer|negotiator|admin)$")
    is_active: bool | None = None

@app.get("/api/admin/users")
def list_users_route(_: None = Depends(auth.require_role("admin"))): ...

@app.post("/api/admin/users")
def create_user_route(req: CreateUserReq, request: Request, _: None = Depends(auth.require_role("admin"))): ...
    # auth.create_user(...); on ValueError raise HTTPException(400, str(e))

@app.patch("/api/admin/users/{user_id}")
def update_user_route(user_id: int, req: UpdateUserReq, request: Request, _: None = Depends(auth.require_role("admin"))): ...
    # 400 if user_id == request.state.user["id"] and (req.role not in (None, "admin") or req.is_active is False)
    # 404 if auth.user_by_id(user_id) is None

@app.get("/api/admin/logins")
def recent_logins_route(limit: int = 50, _: None = Depends(auth.require_role("admin"))): ...
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `uv run pytest tests/test_admin.py tests/test_roles.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add app/auth.py app/main.py tests/test_admin.py
git commit -m "feat(auth): add admin user-management API"
```

---

### Task 5: CLI bootstrap and the SQLite→Postgres data migration

**Files:**
- Modify: `scripts/create_user.py`
- Create: `scripts/migrate_sqlite_to_postgres.py`

**Interfaces:**
- Consumes: `auth.create_user`, `auth.user_count`, `db.run_migrations`, `db.pool` (Task 1).

**Step 1: Modify `scripts/create_user.py`**

Add `p.add_argument("--role", choices=["viewer", "negotiator", "admin"])`. After parsing, compute `role = a.role or ("admin" if auth.user_count() == 0 else "viewer")` and pass it to `auth.create_user(a.username, pw, a.name, role)`. Update the final `print(...)` to report the role assigned.

- [ ] Done (manual script, no automated test — verify by hand: `uv run python scripts/create_user.py test1` on an empty DB prints "as admin"; a second run with a different username prints "as viewer").

**Step 2: Write `scripts/migrate_sqlite_to_postgres.py`**

```python
"""One-off: copies users from the old data/precedent.db (SQLite) into Postgres, as admins.

    uv run python scripts/migrate_sqlite_to_postgres.py
"""
```

Reads `username, display_name, pw_hash` from the SQLite `users` table (path: `config.DATA_DIR / "precedent.db"`), calls `db.run_migrations()`, then inserts each row directly (bypassing `auth.create_user`, since the password is already hashed) with `role = 'admin'` and `ON CONFLICT (username) DO NOTHING`. Prints how many rows were migrated.

- [ ] Done (manual script; verify by hand against the real `data/precedent.db` once Postgres is running — do not run this against production data without confirming with the user first, since it's a one-way write).

- [ ] **Step 3: Commit**

```bash
git add scripts/create_user.py scripts/migrate_sqlite_to_postgres.py
git commit -m "feat(auth): bootstrap first admin via CLI, add SQLite-to-Postgres migration script"
```

---

### Task 6: Frontend plumbing — role on AuthUser, 403 handling, role badge

**Files:**
- Modify: `frontend/src/lib/types.ts`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/lib/hooks.ts`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/components/Layout.tsx` (`SignedIn`)

**Interfaces:**
- Produces: `AppData.role: AuthUser['role'] | undefined`, `AppData.canAct: boolean`, `AppData.isAdmin: boolean` — consumed by Task 7's button gating and Users page.

**Step 1: `frontend/src/lib/types.ts`**

```ts
export type AuthUser = { id: number; username: string; display_name: string; role: 'viewer' | 'negotiator' | 'admin' }
```

- [ ] Done.

**Step 2: `frontend/src/lib/api.ts`**

In the `!res.ok` branch, alongside the existing 401 handling, add: `if (res.status === 403) dispatchEvent(new CustomEvent('precedent:forbidden', { detail: detail }))`.

- [ ] Done.

**Step 3: `frontend/src/lib/hooks.ts`**

Add to `AppData`: `role?: AuthUser['role']; canAct: boolean; isAdmin: boolean`. Update the default `AppCtx` value with `canAct: true, isAdmin: false` (matches today's "auth off → everything open" behavior).

- [ ] Done.

**Step 4: `frontend/src/App.tsx`**

In `Shell`'s `ctx` useMemo, compute `canAct: !user || user.role !== 'viewer'` and `isAdmin: user?.role === 'admin'`, add both to the returned object. Add a `forbidden` state (`useState<string | null>(null)`) with a `useEffect` listening for `precedent:forbidden` (reading `e.detail` into the state) and clearing it on route change (reuse the existing `useEffect(() => { window.scrollTo(0, 0) }, [route])` pattern — add the clear there too, or a sibling effect). Render `forbidden && <ErrorBanner error={forbidden} onRetry={() => setForbidden(null)} />` just above the routed page inside `<Layout>` (import `ErrorBanner` from `./components/ui`; relabel its "Retry" button via its existing `onRetry` prop, which here just dismisses).

- [ ] Done.

**Step 5: `frontend/src/components/Layout.tsx`**

In `SignedIn`, add a small `Badge` (from `./ui`) next to the display name showing `user.role` (capitalize first letter: `user.role[0].toUpperCase() + user.role.slice(1)`).

- [ ] Done.

**Step 6: Manual verification**

Run the frontend (`npm run dev`) and backend with `AUTH_ENABLED=1` against a seeded Postgres; sign in as a viewer-role user; confirm `/api/auth/me`'s role shows in the sidebar badge, and that triggering a 403 (e.g. hitting a negotiator-only endpoint — covered for real in Task 7) shows the banner and not a sign-out.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/lib/types.ts frontend/src/lib/api.ts frontend/src/lib/hooks.ts frontend/src/App.tsx frontend/src/components/Layout.tsx
git commit -m "feat(auth): surface role on AuthUser, add 403 handling and a role badge"
```

---

### Task 7: Users admin page, nav gating, and disabling actions a viewer can't take

**Files:**
- Create: `frontend/src/pages/Users.tsx`
- Modify: `frontend/src/components/Layout.tsx` (`NAV`, `Route`, `Sidebar`)
- Modify: `frontend/src/App.tsx` (route switch)
- Modify: `frontend/src/pages/Brief.tsx:84-86,145-146,396,415`
- Modify: `frontend/src/pages/Chat.tsx:153`
- Modify: `frontend/src/components/Verify.tsx` (the `makeDraft` and `save` buttons)

**Interfaces:**
- Consumes: `useAppData().isAdmin`, `.canAct` (Task 6).

**Step 1: `frontend/src/components/Layout.tsx` — add the route and nav entry**

`Route` gains `'users'`. `NAV` gains `{ id: 'users', label: 'Users', icon: UserCog, group: 'Admin', hint: 'Accounts and roles' }` (import `UserCog` from `lucide-react`). In `Sidebar`, compute `const { health, isAdmin } = useAppData()` and `const nav = NAV.filter((n) => n.id !== 'users' || isAdmin)`; use `nav` everywhere `NAV` is currently used to build `groups` and the per-group list.

- [ ] Done.

**Step 2: `frontend/src/pages/Users.tsx` — new page**

Uses `useApi<{id:number; username:string; display_name:string; role:string; is_active:boolean; created_at:string}[]>('/admin/users')` for the table, `useAction('/admin/users')` for create, and a small inline `PATCH` call (via `api('/admin/users/' + id, {...})`, method override — check how `api()` currently only supports GET/POST; since `PATCH /api/admin/users/{id}` needs a different HTTP method than `api()`'s hardcoded POST, either (a) extend `api()` with an optional `method` parameter defaulting to `'POST'`, or (b) expose the update as a `POST /api/admin/users/{id}/update` route instead of `PATCH` to avoid touching the shared `api()` helper. **Pick (a)**: add `method: 'GET' | 'POST' | 'PATCH' = 'POST'` as `api()`'s third parameter (default preserves every existing call site), and go back to Task 4 to make the backend route `@app.patch(...)` match (already is).

Render: a table (username, display name, role — a `<select>` calling the patch on change, active/inactive — a toggle `Button` calling the patch), a "Create user" inline form (username, display name, password, role select, submit calling the POST action and then `reload()`-ing the list), and below it a small "Recent sign-ins" list from `useApi('/admin/logins')` (time, username, success/fail `Badge`). If `!useAppData().isAdmin`, render `<Empty title="Admins only" sub="Ask an admin for access." />` instead (defense in depth — the nav already hides this route for non-admins, but a typed `#users` hash shouldn't 500 or show a blank page).

- [ ] Done.

**Step 3: `frontend/src/lib/api.ts` — add the `method` parameter**

```ts
export async function api<T>(path: string, body?: unknown, method?: 'GET' | 'POST' | 'PATCH'): Promise<T> {
```

Use `method ?? (body === undefined ? 'GET' : 'POST')` as the `fetch` method (preserves current behavior for every existing call site, which never passes a third argument).

- [ ] Done.

**Step 4: `frontend/src/App.tsx` — route the new page**

Add `{route === 'users' && <Users />}` alongside the other routed pages in `Shell`.

- [ ] Done.

**Step 5: Gate the negotiator-tier buttons**

- `Brief.tsx:84-86` ("Add vendor"): add `disabled={!canAct}` and `title={!canAct ? "Your role can view this, not run it" : undefined}`.
- `Brief.tsx:145` ("Compare memory ON vs OFF"): change `disabled={busy}` to `disabled={busy || !canAct}`.
- `Brief.tsx:146` ("ON only"): same change.
- `Brief.tsx:415` ("Retain to memory", the outcome-logging submit): change `disabled={!valid || state === 'saving'}` to also include `|| !canAct`.
- `Chat.tsx:153` (send button): change `disabled={!text.trim() || busy}` to also include `|| !canAct`.
- `Verify.tsx` (`makeDraft` button): change `disabled={drafting}` to `disabled={drafting || !canAct}`.
- `Verify.tsx` (`save` button): change `disabled={reply.trim().length < 3 || state === 'saving'}` to also include `|| !canAct`.

Each of `Brief.tsx`, `Chat.tsx`, and `Verify.tsx` needs `const { canAct } = useAppData()` added where not already destructured from that hook.

- [ ] Done.

**Step 6: Manual verification**

With the backend running (`AUTH_ENABLED=1`, Postgres up) and an admin account: sign in as admin, visit `#users`, create a viewer account, sign in as that viewer in a different browser profile, confirm every gated button above is disabled with the tooltip, and that directly POSTing to `/api/brief` as that viewer (e.g. via `curl` with their session cookie) still 403s regardless of the UI.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/pages/Users.tsx frontend/src/components/Layout.tsx frontend/src/App.tsx frontend/src/pages/Brief.tsx frontend/src/pages/Chat.tsx frontend/src/components/Verify.tsx frontend/src/lib/api.ts
git commit -m "feat(auth): add Users admin page and gate negotiator-only actions in the UI"
```
