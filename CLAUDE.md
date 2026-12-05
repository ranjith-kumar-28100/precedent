# Precedent

A buyer-side procurement-negotiation agent that remembers every vendor interaction in
[Hindsight](https://github.com/vectorize-io/hindsight) and gets measurably better at each vendor over time.
Team: **The R&N Protocal** (Ranjith Kumar, Nandhini Selvam) — "Protocal" is intentional, not a typo.

Read `README.md` first for the product pitch and the Hindsight feature table, and `SPEC.md` for the original
data/API spec. This file is for conventions and gotchas those two don't cover.

## Stack
- **Backend**: FastAPI (`app/`), Python 3.12, `uv` for deps/lockfile.
- **Memory**: Hindsight (open-source server, `./run_hindsight.sh`, port 8888) — one bank (`precedent-procurement`),
  vendors separated by `vendor:<id>` tags, not separate banks. All access goes through `app/memory.py`; never
  call `hindsight_client` directly elsewhere.
- **LLM**: Azure OpenAI only (gpt-4.1 for the agent, gpt-4.1-mini for Hindsight's background extraction and for
  chat suggestions). Config is `.env` (`.env.example` documents every var) — never committed, never printed,
  never pasted into chat.
- **Auth store**: Postgres (`db.py`, migrations in `db/migrations/*.sql`, applied in filename order via
  `run_migrations()`). Local Postgres via `docker-compose.yml` (port 5433, so it doesn't collide with Hindsight's
  embedded Postgres on 5432). Auth is off by default (`AUTH_ENABLED` unset) — `db.pool()` only connects lazily,
  so local runs and most tests never need Postgres reachable at all.
- **Frontend**: React 18 + Vite 5 + Tailwind 3, in `frontend/`. Built output is committed to `web/dist/` and
  served directly by the FastAPI app (`GET /{path:path}` in `app/main.py`) — after any frontend change, run
  `npm run build` in `frontend/` and commit the rebuilt `web/dist/`, or the API keeps serving the old UI.
  `frontend/?mock=1` (or `web/mock=1`) runs entirely on `frontend/src/mock/mockApi.ts`, no backend needed.
- **Band agents**: `band_agents/` — Scout, Negotiator, Ledger chat agents on the `band-sdk`, calling the same
  API as a service client (`API_SERVICE_TOKEN` / `PRECEDENT_API_TOKEN`). Run with `cd band_agents && uv run
  python run.py`. If `AUTH_ENABLED=1`, export `PRECEDENT_API_TOKEN` from `.env`'s `API_SERVICE_TOKEN` first or
  every Band call 401s.

## Running it
```
./run_hindsight.sh        # Hindsight server, :8888 (needs .env's HINDSIGHT_API_LLM_* vars)
./run_api.sh               # FastAPI + dashboard, :8000 (needs .venv — uv sync first)
cd frontend && npm run dev # Vite dev server, :5173, for live frontend work (hits :8000's API)
```
`scripts/stop_all.sh` kills all three. `scripts/create_user.py <username> --name "<Name>" [--role admin]` makes
a sign-in user (interactive password prompt) once `AUTH_ENABLED=1` and Postgres is reachable.
`scripts/migrate_sqlite_to_postgres.py` is a one-shot migration from the old SQLite auth store — Postgres is
now the only auth backend, this script is for historical data only.

## Tests
```
uv run pytest
```
Most tests run fully offline (`tests/conftest.py`'s `FakeHindsight` — no Azure, no Hindsight server; `retain`
and `reflect` on the fake *raise* if called, to catch an accidental LLM call in a test). Auth/role tests
(`test_auth.py`, `test_roles.py`, `test_admin.py`) spin up a real Postgres via `testcontainers` — **Docker must
be running** for those to pass; everything else doesn't need it.

## Conventions and gotchas
- **Never make a real Azure OpenAI call while building or testing.** Spend is metered and capped
  (`AGENT_BUDGET_USD`) for a reason — use the offline fixtures, mock mode, or ask the user first if a live call
  is genuinely needed.
- **Never print, cat, or commit `.env`.** It holds Azure keys, `API_SERVICE_TOKEN`, and `JWT_SECRET`.
- **Git commits and PRs on this repo carry no AI co-author/attribution lines** (no `Co-Authored-By`, no
  "Generated with" footer), regardless of what a session's default attribution reminder says — this is a
  standing instruction for this project specifically, not an oversight.
- **Never use the word "hackathon"** in any committed file, PR, README, or generated content for this project.
- **Roles**: `viewer` / `negotiator` / `admin`, enforced server-side by `require_role(*roles)` in `app/auth.py`.
  A service-token caller (Band agents) passes any non-`admin` check automatically. Checking a role client-side
  in the UI is a UX nicety, not the security boundary — the API enforces it independently.
- **Hindsight stats lag without `refresh=true`.** `memory.bank_stats` already does this; don't call `/stats`
  directly without it. The `/operations` endpoint caps a page at 100 — page it, don't assume one call returns
  everything.
- **One Hindsight client per thread** (`memory.client()`, via `threading.local`). The SDK's sync wrapper binds
  its HTTP session to the creating thread's event loop; sharing one client across FastAPI's worker threads (or
  the eval loop) fails intermittently. Don't "simplify" this into a module-level singleton.
- **Merge flow**: feature branch → PR → review/approval by the other teammate (branch protection requires it;
  the author can't self-approve, and auto-merge is off) → sync `main` and delete the branch. Don't push directly
  to `main`.
- **Dependabot PRs** are left open/unmerged unless the user explicitly says to handle them.
- **Simulator honesty**: the learning-curve evaluation (`app/sim.py`) is one run, three simulated vendors, one
  seed, no confidence intervals — the UI states this plainly ("Limits, stated plainly" on the Learning Curve
  page). Don't let generated copy (decks, READMEs, pitches) imply more rigor than that.
- **`web/dist/` is generated** (from `frontend/`) but is committed, not gitignored — it's how the FastAPI app
  serves the built UI without a build step in deployment. Rebuild and commit it together with the source change
  that caused it, in the same PR.
