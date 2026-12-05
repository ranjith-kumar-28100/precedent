# Production-grade auth & authorization for Precedent

Status: proposed, awaiting approval
Branch: `feat/production-auth`

## Intent

Precedent's current sign-in (`app/auth.py`) is authentication-only: once
signed in, every user can do everything, including actions that spend
real LLM money (brief generation, memory ON/OFF comparison, chat,
evaluations) and actions that mutate shared vendor memory (add vendor,
log outcome, verify). Accounts are created by a CLI script
(`scripts/create_user.py`) that only someone with shell access can run.

This change adds **authorization** (roles that gate what a signed-in
user can do), moves the user/session store off SQLite onto a **Dockerized
Postgres**, and gives admins a way to manage users from the UI instead of
the CLI. Both the API and the frontend enforce the same rules.

## Goals

- Three roles — `admin`, `negotiator`, `viewer` — enforced on every
  relevant API route and reflected in the UI (hidden/disabled controls,
  not just a hidden nav item).
- User accounts, sessions, and refresh tokens live in Postgres, run via
  Docker, with versioned SQL migrations.
- Admins can create users, change roles, and deactivate/reactivate
  accounts from a page in the app — no shell access required.
- The existing authentication mechanics that already work well (scrypt
  hashing, HttpOnly/SameSite=Strict cookies, pinned-algorithm JWTs with
  revocation, per-username+IP throttling) are preserved, not rebuilt.
- The one real weak spot in the current JWT path — API/service clients
  must resend the raw password every 30 minutes to get a new access
  token — is fixed with a refresh token.
- The existing single test account in `data/precedent.db` is carried
  over, not discarded.

## Non-goals

- Self-service signup, email verification, or a password-reset-by-email
  flow. This is an internal tool; accounts are admin-provisioned, same
  as today, just from a page instead of a terminal.
- Multi-tenancy / per-vendor or per-team data scoping. All three roles
  see the same vendor set; they differ only in which actions they can
  trigger.
- Multi-factor auth, SSO/OIDC. Can follow later; nothing in this design
  blocks it.
- Changing how Band agents authenticate (static `API_SERVICE_TOKEN`
  bearer). They're a service client, not a user, and have no role.

## Anti-goals

- A migration that loses the existing account or silently drops anyone
  currently able to sign in.
- A role model so granular it needs a permissions matrix UI to
  understand. Three roles, each justified by a real line in the app
  (money spent, data mutated, users managed) is the ceiling here.
- Breaking the Band agents' service-token path or the OAuth2
  password-grant flow API clients already use.

## Constraints found while reading the code

- **Port collision**: Hindsight already runs its own embedded Postgres
  on `127.0.0.1:5432` (confirmed in the running server's log:
  `PostgreSQL started: postgresql://hindsight:hindsight@127.0.0.1:5432/hindsight`).
  It's a separate, unrelated database (Hindsight's memory store), but
  the new Dockerized Postgres for auth must bind a **different host
  port** (5433) to avoid clashing with it on this machine.
- `app/main.py`'s `guard` middleware currently does a boolean
  authenticated/not check for every `/api/*` route except
  `PUBLIC_API = {login, logout, me, token}`. Role checks slot into the
  same place rather than needing a new mechanism.
- The frontend already has one error-handling convention worth reusing:
  `ApiError` with `.status`, and a `precedent:signed-out` event that
  `api.ts` dispatches on 401 so `App.tsx` can bounce to the login
  screen. A 403 needs different handling (show "you don't have
  permission", don't sign the user out) — currently nothing listens for
  403 specifically.

## Approaches considered

**Role storage & check mechanism:**
1. **Chosen** — add a `role` column on `users`, enforce with a small
   `require_role(*roles)` FastAPI dependency per route, mirrored by a
   `role` field on `AuthUser` in the frontend that gates buttons/pages.
   Simple, matches the existing one-table-per-concern style in
   `auth.py`, no new library.
2. Full policy engine (e.g. Oso, Casbin) mapping resources × actions ×
   roles in a rules file. Rejected: three roles and a dozen routes don't
   need a policy DSL; it would be the heaviest thing in the codebase for
   the smallest problem.

**API/service token lifecycle:**
1. Keep the 30-minute JWT with no refresh, require re-sending the
   password every time it expires. Rejected: that's the one piece of
   the current design that doesn't hold up to "production-grade" —
   it trains clients to cache a password instead of a token.
2. **Chosen** — add a refresh token (opaque, hashed in DB like the
   session token, rotated on use, reuse triggers revocation of the
   whole chain) alongside the existing access JWT. `POST /api/auth/token`
   returns both; `POST /api/auth/refresh` exchanges a valid refresh
   token for a new pair. The browser cookie-session path is untouched —
   it doesn't need this, since the opaque session token already lives
   server-side for its full 8-hour life.

**Postgres driver/migration approach:**
1. An ORM (SQLAlchemy) with Alembic migrations. Rejected: the project
   has zero ORM today (raw `sqlite3` + hand-written SQL in `auth.py`);
   introducing one just for this module would be the odd one out.
2. **Chosen** — `psycopg` (v3) with a connection pool, hand-written SQL,
   and a tiny migration runner (`db/migrations/NNN_*.sql` files applied
   in order, tracked in a `schema_migrations` table) — same shape as
   the existing module, same dependency weight class as `pyjwt`
   already in `pyproject.toml`.

## Decided

### Roles

| Role | Can do |
|---|---|
| `viewer` | Everything read-only: vendor list, briefs already generated, vendor memory/playbook/history, memory explorer (recall), activity ledger, cached learning-curve results, chat suggestions. |
| `negotiator` | Everything `viewer` can, plus every action that spends LLM budget or writes to vendor memory: generate/compare a brief, chat, add vendor, log an outcome, verify draft/confirm, run a fresh evaluation. |
| `admin` | Everything `negotiator` can, plus user management: create user, change a user's role, deactivate/reactivate, view recent sign-ins. |

Route-level mapping (by current route table in `app/main.py`):
- Any authenticated role: all existing `GET` routes, plus `POST
  /api/memory/recall` (a read-only query, no agent LLM call).
- `negotiator` + `admin`: `POST /api/vendors`, `/api/brief`,
  `/api/outcome`, `/api/verify/draft`, `/api/verify/confirm`,
  `/api/chat`, `/api/eval/run`.
- `admin` only: the new `/api/admin/*` routes below.

New admin routes:
- `GET /api/admin/users` — list users (id, username, display name,
  role, active, created_at, last_login_at).
- `POST /api/admin/users` — create user (username, display name, role,
  initial password — admin sets and communicates it out of band, same
  trust model as today's CLI script).
- `PATCH /api/admin/users/{id}` — change role and/or `is_active`.
  Deactivating a user also deletes their sessions and refresh tokens
  immediately.
- `GET /api/admin/logins?limit=50` — recent sign-in attempts (success
  and failure, username, IP, timestamp) for the "recent sign-ins" panel.

An admin cannot demote or deactivate the account they're currently
signed in as (prevents locking out the only admin by accident).

### Data model (Postgres)

```sql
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

CREATE TABLE sessions (                 -- browser cookie sessions, unchanged behavior
  token_hash  TEXT PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  user_agent  TEXT,
  ip          INET
);

CREATE TABLE refresh_tokens (            -- new: API/service client token refresh
  token_hash   TEXT PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  replaced_by  TEXT                      -- token_hash of the token that rotated this one out
);

CREATE TABLE revoked_jwts (
  jti         TEXT PRIMARY KEY,
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE login_attempts (             -- audit trail; the in-memory lockout logic is unchanged
  id        BIGSERIAL PRIMARY KEY,
  username  TEXT NOT NULL,
  ip        INET NOT NULL,
  success   BOOLEAN NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Docker / local infra

New `docker-compose.yml` at the repo root:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: precedent
      POSTGRES_USER: precedent
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-precedent}
    ports: ["5433:5432"]       # 5433 on the host — 5432 is Hindsight's embedded pg0
    volumes: ["precedent_pg_data:/var/lib/postgresql/data"]
volumes:
  precedent_pg_data:
```

New env var in `.env.example`: `DATABASE_URL=postgresql://precedent:precedent@localhost:5433/precedent`,
plus `REFRESH_TOKEN_DAYS` (default 14). Existing auth env vars
(`AUTH_ENABLED`, `JWT_SECRET`, `SESSION_HOURS`, `JWT_MINUTES`,
`API_SERVICE_TOKEN`) are unchanged.

### Migration of existing data

A one-off `scripts/migrate_sqlite_to_postgres.py`: reads
`data/precedent.db`'s `users` table, writes each row into Postgres with
`role = 'admin'` (the only account that exists today is the operator's
own). Run once, by hand, documented in the script's docstring — not
wired into app startup.

### Frontend

- `AuthUser` gains `role: 'viewer' | 'negotiator' | 'admin'`.
- `AppCtx` gains `role` plus two derived booleans, `canAct` (negotiator
  or admin) and `isAdmin`, computed once from `user.role`.
- Every button/control that maps to a `negotiator`+ route (Compare
  memory ON vs OFF, ON only, Add vendor, Log outcome / Open form, Run
  fresh evaluation, chat send, Verify draft/confirm) is disabled with a
  tooltip ("Your role can view this, not run it") when `!canAct`,
  rather than hidden — a viewer should see what exists, not wonder why
  a feature disappeared.
- New nav item "Users" (icon, group "Admin"), visible only to `isAdmin`,
  rendering a table (username, display name, role selector, active
  toggle, created date) plus a "Create user" form and a small "recent
  sign-ins" list.
- `api.ts`: on a `403`, dispatch a distinct event
  (`precedent:forbidden`) instead of treating it like a 401; surfaced as
  an inline `ErrorBanner` ("Your role doesn't allow this") rather than a
  sign-out redirect.
- `SignedIn` (in `Layout.tsx`) gains a small role badge next to the
  display name.

## Resolved during builder-check

A fresh reviewer (no conversation context, doc + code only) flagged four
gaps. None were actually open to interpretation — each has an answer
forced by this doc's own anti-goals or by matching the existing code's
documented behavior — so they're settled here rather than kicked back
upstream.

**1. How do tests get a Postgres instance?**
`tests/conftest.py` today gives each test a fresh SQLite file with no
external process and no Docker — the only safety net this repo has (no
CI config exists). Decided: use `testcontainers`'s `PostgresContainer`,
session-scoped, so `pytest` still just runs — Docker is already a hard
requirement for this feature, so this adds no new setup step beyond
what the feature itself requires. Each test gets the migrations applied
to a throwaway schema, matching today's per-test isolation. New dev
dependency: `testcontainers`.

**2. Does the app need Postgres reachable when `AUTH_ENABLED=0`?**
No. `auth.py`'s own docstring already promises "local runs and tests
are unchanged" when auth is off, and `main.py`'s `guard()` only calls
into `auth.*` at all when `auth.enabled()` is true. The Postgres pool is
created lazily, on first use inside the same per-call pattern
`_conn()` already uses today (it opens a connection per call, never at
import time) — so this falls out of matching the existing shape, not a
new mechanism.

**3. Does the service token bypass `require_role`?**
It must, or Band agents 403 on every negotiator-tier route on day one —
directly contradicting this doc's own anti-goal. Decided:
`guard()` sets `request.state.is_service = True` (instead of a user)
when `service_ok()` passes. `require_role(*roles)` allows the request
through when `request.state.is_service` is true, **unless** `"admin"`
is in the required roles — a service token can do everything a
negotiator can, but never reaches `/api/admin/*`, since there's no
accountable human behind it for user management.

**4. How does a fresh environment get its first admin?**
`scripts/create_user.py` stays as the sanctioned bootstrap path (same
role it plays today) and is extended to write to Postgres and accept
`--role {viewer,negotiator,admin}`, defaulting to `admin` when the
`users` table is empty and `viewer` otherwise — so running it with no
flags on a brand-new database does the right thing, and an operator
adding a second account doesn't accidentally hand out admin by default.

## What's left to the builder

- Exact wording of the disabled-control tooltips and the Users page's
  empty/error states — keep them in the app's existing voice (plain,
  specific, no apology — see `frontend-design` conventions already
  applied elsewhere in this app).
- Whether `created_by`/`last_login_at` are surfaced in the Users table
  now or left for later — nice-to-have, not load-bearing.
- Order of implementation (suggest: migrations + Postgres auth module
  first with existing tests adapted, then route guards, then the
  frontend).
