![Precedent: Your vendors remember. Now you do too.](docs/brand/banner.png)

# Precedent

A buyer-side procurement-negotiation agent that remembers every vendor interaction in Hindsight and gets measurably better at each vendor over time.

![The same agent on the same Kestrel Alloys renewal. Memory OFF: 50% confidence, no evidence, assumes the Sales Manager decides. Memory ON: 90% confidence, 10 cited memories, leads with the multi-year commit that worked before, and names the Chief Commercial Officer.](assets/brief-memory-off-vs-on.png)

*Same agent, same model (gpt-4o-mini), same prompt, live output. Left: memory OFF, no evidence, the listed contact assumed to decide. Right: memory ON, 10 cited memories and the Chief Commercial Officer named as the real approver. The opening ask stayed at 18%, and the verify check still flags the approver for confirmation because no single memory states it outright.*

## The problem

What a procurement team knows about a vendor lives in people's heads and inboxes: which tactic made the account manager fold, who really approves discounts, that the "48-hour special" is theatre, that the vendor was acquired and the old decision maker is gone. When a buyer changes jobs, that knowledge leaves with them, and the next negotiation starts from the list price again.

Precedent keeps that knowledge in a persistent memory, scoped per vendor. Before a negotiation it produces a brief: a ranked list of tactics, an opening ask, the likely real decision maker and watch-outs, each claim citing the memory it came from. After the negotiation, you log the outcome and the memory updates.

## How Hindsight memory is used

Precedent uses [Hindsight](https://github.com/vectorize-io/hindsight) (open source, from Vectorize) as its only memory store, running as a local server on port 8888. One bank holds everything; vendors are separated by tags, not by separate banks. The wrapper is `app/memory.py`.

| Hindsight feature | Where in the code | What it does for the agent |
|---|---|---|
| Bank missions (`retain_mission`, `observations_mission`, `reflect_mission`) | `memory.ensure_bank`, constants `RETAIN_MISSION`, `OBSERVATIONS_MISSION` | Steers extraction toward negotiation facts: tactic used, ask vs. result, who approved, timing habits, changes over time. Tells consolidation to record changes instead of discarding history. |
| Retain with per-vendor tags | `memory.retain_episode`, `memory.vtag` | Every episode is stored as text with tags `vendor:<id>` and `category:<category>`, the episode date as timestamp, and a stable `document_id` (`ep-<vendor>-<date>-<tactic>`) so re-seeding is idempotent. |
| Recall scoped by tag | `memory.recall_vendor` | `tags=["vendor:<id>"]`, `tags_match="any_strict"`, so a brief about one vendor can never pull another vendor's notes. Searches observations, world facts and experiences together. |
| Observations (consolidation) | `memory.vendor_memory_view`, `OBSERVATIONS_MISSION` | Hindsight consolidates raw facts into durable beliefs about a vendor and updates them as evidence arrives. The dashboard shows each observation with its proof count (number of source facts). |
| Mental model, one playbook per vendor | `memory.ensure_playbook`, `memory.playbook` | A standing summary (`playbook-<vendor_id>`, source query `PLAYBOOK_QUERY`, tagged to the vendor) created with `refresh_after_consolidation: True`, so Hindsight rewrites it after consolidation without Precedent re-asking. The agent reads it with `get_playbook`. |
| Reflect, used sparingly | `memory.reflect_vendor`, tool `reflect_on_vendor` in `app/agent.py` | Cross-memory reasoning at `budget="low"`. The system prompt limits it to one call per brief, only when recall and the playbook leave a gap. |
| Directives (standing rules in the bank) | `memory.DIRECTIVES`, `memory.ensure_directives`, `GET /api/directives` | Four rules stored in Hindsight, not only in our prompt: evidence before advice, respect what backfired, newest evidence wins, never under-ask. Hindsight applies them whenever it reasons (reflect, playbook refreshes). |
| Mental-model history | `memory.playbook_history`, `GET /api/memory/{id}/playbook/history` | Hindsight keeps every earlier version of a playbook and the memories each version was built from. The Vendor memory screen shows the versions and a diff, so you can see a playbook change after new outcomes arrive. |
| Recall trace, entities, time travel | `memory.explore_recall`, `POST /api/memory/recall` | The Memory explorer runs recall with `trace=True` and `include_entities=True` and shows which retrieval channel found each memory (semantic, keyword, graph, temporal), its rerank position, and the people and companies involved. An "as of" date limits results to what had happened by then: TransPacific's approver as of July 2025 was the Commercial Lead, and it is now the CFO. |
| Operation ledger | `memory._Tracked`, `GET /api/ledger` | Every Hindsight call the app makes is timed and recorded (operation, vendor, latency, success or error) and shown on the Memory activity screen. |

**Evolving beliefs.** The seeded history contains deliberate contradictions (see `data/generate.py`). For example, Northwind Cloudworks's discounts were approved by Raj Menon, the Regional Sales Director, through early 2026; a May 2026 episode records that Northwind was acquired by Stratus Group, Raj left, and a new VP Revenue Operations (Alan Pierce) now signs discounts. The observation and playbook for that vendor are meant to reflect the newer fact while keeping the earlier history, which is what `OBSERVATIONS_MISSION` asks for. Whether a given consolidation run phrases this well depends on the Hindsight model; inspect it in the Vendor memory tab.

**Structured metadata.** `memory.retain_episode` also attaches `tactic`, `outcome`, `final_discount`, `ask_discount` and `date` as metadata. Hindsight returns that metadata on every recalled fact, and facts from one episode share a `document_id`, so `memory.tactic_scoreboard` can de-duplicate and count outcomes exactly instead of asking an LLM to count.

**Outcomes feed back.** `POST /api/outcome` calls `memory.retain_episode`; the next brief can recall it, and consolidation then updates the observations and playbook.

**Verify before you trust.** A brief never presents a shaky fact as certain. The agent is told to cite evidence for the decision maker too, and to add a `needs_verification` item whenever a claim has no citation, its newest evidence is older than 90 days, or its cited memories disagree. Each item gives the reason, the date of the newest evidence and the exact question to ask the vendor. After the agent finishes, a deterministic check in code (`agent.verification_net`) adds the decision-maker item if the model left it out. On the Brief screen these items show as a **Needs verification** card. **Draft confirmation to vendor** (`POST /api/verify/draft`) writes a short email to the vendor's contact; it is never sent, only copied. **Save as verified** (`POST /api/verify/confirm`) retains the vendor's reply through `memory.retain_verified_fact`, as a dated memory tagged `category:verified` with a stable `document_id`, so saving it twice doesn't duplicate it. Re-run the brief, and it cites the confirmed fact and the flag clears.

**New vendors start from zero.** "Add vendor" on the Brief screen (`POST /api/vendors`) creates the vendor, sets up its playbook, and calls `memory.retain_profile` to save what the buyer already knows (contact, list price, optional notes) as the vendor's first memory. The profile has no `tactic` metadata, so the scoreboard correctly reports no past negotiations. You can watch learning from a cold start: the first brief says there's no history, you log one outcome, and the next brief cites it. Added vendors are kept in `data/custom_vendors.json` and the learning-curve simulator ignores them, because they have no hidden profile.

## Agent design

`app/agent.py`, function `make_brief`, is a tool-calling loop over an Azure OpenAI chat-completions endpoint (`app/llm.py`, `chat_message`, with retry/backoff on 429/5xx and dropped connections).

- **Tools.** Memory tools: `tactic_scoreboard()` (tries, outcomes and best discount per tactic for this vendor, aggregated from the structured metadata on recalled memories, plus the tactics still untried), `recall_memory(query)`, `get_playbook()`, `reflect_on_vendor(question)`. Base tools: `market_benchmarks()` (real award statistics for the vendor's category) and `submit_brief(...)`, which validates that tactics come from the fixed list of seven (`competing_quote`, `volume_commit`, `multi_year`, `quarter_end_timing`, `bundle`, `escalate_to_exec`, `payment_terms`) and that the ask is numeric.
- **Fair memory ON/OFF comparison.** Memory OFF removes only the four memory tools. Same model, system prompt, loop, step limit (7) and base tools. The user message differs by one sentence ("Memory tools are available." vs. "You have no memory of past dealings.").
- **Citations.** Every recall, playbook or reflect result is registered in a per-run evidence list with ids `m1`, `m2`, ... The model must cite them inside each tactic's `why`. The API returns `citations` (id, text, kind, date) and a `trace` of every tool call (truncated results), shown in the dashboard.
- **Learning policy** (in the `SYSTEM` prompt). Every negotiation is treated as an experiment: a tactic the scoreboard marks PROVEN (it has won) is ranked first; a tactic that was lost or made the vendor harden is not ranked first again; if nothing has proven itself, the agent ranks an untried tactic that fits the vendor and says it is an experiment. **Opening ask:** about 10% above the best discount a proven tactic achieved, otherwise 18% off list, and never lower, because an under-ask makes a good tactic look like it failed. (An earlier version anchored the ask to the best discount seen so far and spiralled down; see the evaluation notes below.) With no evidence the agent must say "unknown" and use low confidence.
- **Failure handling.** Tool errors are returned to the model; on the last step the model is told to submit; if no brief is produced a low-confidence fallback is returned.

## Chat and search

The **Chat** tab (`app/chat.py`, `POST /api/chat`) lets a buyer ask questions across the whole vendor memory in plain language, for example "Which vendors changed owner or contact recently?" or "Which tactic has backfired most often, and with whom?". It is a second tool-calling agent over the same Hindsight bank:

- `search_memory(query, vendor?)` searches every vendor, or one. `search_each_vendor(query)` runs the same search inside each vendor so a "which vendors..." question cannot miss one.
- `cross_vendor_stats()` returns exact win, partial and loss counts per tactic with the vendors involved, computed from the structured metadata. Counting questions use this tool instead of an LLM's estimate.
- `vendor_scoreboard`, `vendor_playbook`, `list_vendors` and `market_benchmarks` cover the rest.
- Answers cite their evidence (`[m3]` chips that open the source memory) and show the tool trace. The assistant is told to say "in the memories I found" unless a sweep covered every vendor, and to say so plainly when memory has nothing. A **Memory ON/OFF toggle** (like the Brief screen) switches the chat agent between all tools and only `list_vendors` and `market_benchmarks`, with the same model, loop and step limit; with memory OFF it still helps (general procurement guidance, the vendor list and market benchmarks) but says plainly that it has no record of past dealings and never invents facts about a vendor, and each answer is badged with the mode it ran in. The conversation is kept client-side and the last 8 messages are sent each turn. A vendor can be pinned as the scope. The same spend guard applies.

**Suggested questions** (`app/suggestions.py`, `GET /api/chat/suggestions?vendor_id=`) follow the scope picker. "All vendors" shows cross-vendor questions. A vendor with negotiation history gets four questions built from that history with no LLM call: its best result, the tactic that backfired (only if a loss is on record), who approves discounts, its upcoming deal, and what has changed since its first negotiation. A vendor with no history yet (added from the UI) gets one short call to the mini model (`LLM_MINI_MODEL`, by default the gpt-4.1-mini deployment Hindsight uses) from its public profile, metered at mini prices under the same budget guard. The result is saved to `data/suggestions_cache.json`, so each new vendor costs at most one call. If the call fails or the budget is spent, generic questions are shown instead (`"source": "default"`). Logging an outcome for a vendor clears its cached questions, so the next set comes from its history.

## Learning-curve evaluation

`POST /api/eval/run` (`app/main.py`, `_eval_loop`) runs a closed-loop simulation using `app/sim.py`.

- **Hidden vendor profiles.** Each of the 12 vendors in `data/vendors.json` carries a `hidden` profile: `floor_discount` (the most they will ever give), the tactic that works, the tactic that backfires, the real decision maker, and a quirk. The simulator reads it; the agent never does, and `GET /api/vendors` strips it (`public()` in `app/main.py`).
- **Cold start.** Each eval job creates a fresh, empty Hindsight bank (`precedent-eval-<job_id>`). The agent knows nothing at episode 1.
- **Two arms per vendor and episode.** The same objective is given to a memory-ON agent and a memory-OFF baseline. Each takes its top-ranked tactic and opening ask, and `sim.respond` returns the discount, outcome and notes. Only the memory arm's result is retained into the bank (with the playbook ensured first), so memory-ON can learn from earlier episodes and the baseline cannot.
- **Metric.** `savings_pct` = achieved discount as a percentage of the vendor's hidden `floor_discount` (capped at 100), averaged across vendors for each episode index. `won` counts episodes where the discount reached at least 85% of the floor. The two series are plotted memory vs. baseline in the Learning curve tab.
- **Parameters.** `episodes` and `vendors` (the first N vendors in `vendors.json`); the request defaults are 10 and 3. Results are checkpointed to `data/eval_partial.json` and the finished run is cached in `data/eval_cache.json`.

### Result (one run, 3 simulated vendors x 10 negotiations, cold start, gpt-4o-mini agent, 5 Dec 2026)

| Negotiation # | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| **Memory ON** (% of vendor's best possible discount) | 44.0 | 86.2 | 90.0 | 93.3 | 87.9 | 89.9 | 90.9 | 91.0 | 92.5 | 89.4 |
| **Memory OFF** | 40.5 | 41.9 | 45.7 | 41.0 | 44.2 | 40.4 | 43.0 | 46.4 | 42.7 | 44.5 |
| Wins, ON / OFF (of 3 vendors) | 0 / 0 | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 | 2 / 0 |

Averaged over the last five negotiations: **90.7% with memory vs 43.4% without** (+47.3 points). A "win" means at least 85% of the
vendor's maximum possible discount. Both agents start equal; the memory agent finds each vendor's working tactic and
stops repeating the one that backfires; it wins two of the three vendors from the second negotiation on. The baseline never wins.
An earlier run with a gpt-4.1 agent (6 Nov 2026) gave 75.6% vs 39.9%.

**How to read this honestly**
- It is a simulator I wrote, with hidden per-vendor profiles. It shows the mechanism works, not real-world savings.
- One run, three vendors, no confidence intervals. The third vendor was never solved in ten negotiations.
- The result depends on three things working together: Hindsight recall with structured metadata (the
  `tactic_scoreboard` tool), a prompt that tells the agent to exploit proven tactics and explore untried ones, and an
  ask rule (open at 18% when nothing is proven, ~10% above the best result when something is). The 18% / +10% numbers
  are my procurement-convention heuristic, not something the agent learns.
- An earlier version of the prompt told the agent to anchor its ask near the best discount seen so far. That caused a
  death spiral (low ask, low result, even lower ask) and memory-ON scored no better than baseline. Fixing it was
  what made the curve climb. The model cost of this evaluation run was about $1.
- The cached run is in `data/eval_cache.json`; the dashboard replays it for free. A fresh run needs `ALLOW_FRESH_EVAL=1`.


The simulator is deterministic given the agent's choices (seeded RNG), but the LLM agent is not, so repeated runs vary.

## Band integration

`band_agents/` runs three deterministic (no LLM) agents on [Band](https://app.band.ai) in one room, all calling the Precedent API:

- **Scout**: `@Scout benchmarks for SaaS licences` returns real public-award statistics from `data/market_benchmarks.json`.
- **Negotiator**: `@Negotiator brief <vendor> [memory off]` calls `POST /api/brief` and posts the brief with its cited memories.
- **Ledger**: `@Ledger log <vendor> tactic=... ask=... got=... outcome=... <notes>` calls `POST /api/outcome`; `@Ledger memory <vendor>` shows the vendor's observations.

Logging an outcome through Ledger and then asking Negotiator for a new brief closes the loop inside the chat room. Setup is in `band_agents/README.md`; parsing and formatting logic is unit-tested offline (`uv run pytest` in `band_agents/`).

## Data: what is real and what is synthetic

**Real.** `data/market_benchmarks.json` is computed by `data/build_benchmarks.py` from the Estonian Public Procurement Register (open data, `datahub.io/nimistu/estonia-public-procurement`, 19,133 awards). For five spend categories, mapped from CPV divisions, it holds award-size quartiles (EUR), average bidder counts, single-bidder share and negotiated-procedure share. The agent's `market_benchmarks` tool and Scout use it.

**Synthetic.** The 12 vendors, their 61 negotiation episodes (`data/history.json`) and 6 upcoming negotiations (`data/upcoming.json`) are fictional, hand-authored in `data/generate.py` and validated by it. The vendor names are invented.

**Why.** No public dataset contains negotiation notes: who said what on a call, which tactic worked. Writing such notes about real firms would be fabrication and could defame them. So the notes are written about fictional vendors, consistent with hidden profiles (they are how the agent can infer behaviour, but never state it outright), with a few deliberate contradictions over time. The benchmarks are the only real-world numbers and are labelled as such.

## Architecture

![Precedent architecture: the buyer uses the React dashboard or Band chat agents; the FastAPI service runs a GPT-4o-mini tool-calling negotiation agent; the agent's memory tools retain, recall and reflect through Hindsight, which extracts facts, recalls across four channels, writes versioned vendor playbooks and applies directives; outcomes flow back into memory in a learning loop.](assets/architecture.png)

**Read it left to right, in four steps.**

1. **Ask.** A buyer opens a deal in the dashboard (or asks the Negotiator in Band) and requests a brief.
2. **Investigate.** The API runs a GPT-4o-mini tool-calling agent. It starts with `tactic_scoreboard` (wins and losses counted in code from structured metadata, so the model can't miscount), then pulls evidence with `recall_memory`, reads the vendor's playbook, and optionally reflects. Market benchmarks give a real price baseline.
3. **Remember.** Every memory call goes to the open-source Hindsight server. It turns raw notes into dated facts and entities, recalls across four channels (semantic, keyword, graph, temporal) with reranking, consolidates facts into observations, keeps a self-written playbook per vendor with its full version history, and applies directives we stored in the bank. Each memory is tagged by vendor, so vendors never mix.
4. **Learn.** The brief comes back with every claim cited, and any stale or uncited claim is flagged under *Needs verification*. After the deal, the buyer logs the outcome, pastes a call transcript, saves a vendor's confirmation, or adds a new vendor. Each one is retained, and Hindsight rewrites that vendor's playbook. The next brief starts from there.

Two models with two jobs: GPT-4o-mini reasons for the agent; GPT-4.1-mini runs Hindsight's background extraction and consolidation (and drafts suggested chat questions for vendors with no history).

**How one brief is built.** With memory OFF, the memory tools are not registered, so only the first and last steps happen.

```mermaid
sequenceDiagram
  autonumber
  participant UI as Dashboard
  participant A as Agent (gpt-4o-mini)
  participant H as Hindsight
  UI->>A: POST /api/brief (vendor, objective)
  A->>H: tactic_scoreboard: recall with metadata
  H-->>A: tries, outcomes, best discount per tactic
  A->>H: recall_memory: tag-scoped to this vendor
  H-->>A: facts and observations, with dates
  A->>H: get_playbook: the vendor's mental model
  H-->>A: Hindsight-written playbook
  A->>UI: submit_brief: ranked tactics, opening ask, approver, citations [m1]…
  Note over A,UI: A check in code flags a decision maker with no citation or evidence older than 90 days.
  Note over UI,H: After the deal, POST /api/outcome retains it, and consolidation refreshes the playbook.
```

More detail, with Mermaid diagrams and sequence flows, is in [docs/architecture.md](docs/architecture.md).

## Quickstart

Requires Python 3.12+ and [uv](https://docs.astral.sh/uv/).

```bash
uv sync
cp .env.example .env        # fill in the Azure OpenAI variables
./run_hindsight.sh          # Hindsight server on :8888 (leave running)
uv run python scripts/seed.py   # creates the bank, one playbook per vendor, retains 61 episodes
./run_api.sh                # API + dashboard on :8000
```

Then open http://localhost:8000. The dashboard is a React app (`frontend/`, React + Vite + TypeScript + Tailwind) whose production build is committed in `web/dist`, so Node is not needed to run it. To change the UI, run `cd frontend && npm install && npm run dev` (port 5173, proxies `/api` to :8000) and `npm run build` to refresh `web/dist`. Add `?mock=1` to the URL to explore every screen on recorded fixtures without calling the LLM. The original single-file dashboard is still served at `/legacy`.

To run the offline tests (no LLM or network calls): `uv run pytest -q`.

Seeding makes one retain call per episode and Hindsight does LLM extraction for each, so it takes a while. `run_api.sh` and `run_hindsight.sh` call binaries in `.venv/bin`, so run `uv sync` first.

## Configuration

Two separate models, both Azure OpenAI deployments (v1 endpoint), set in `.env`:

- `LLM_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`: the agent, **gpt-4o-mini**. It drives the tool loop and writes the brief. It is roughly 13x cheaper per token than gpt-4.1, and in the simulator it learned the vendors as well as gpt-4.1 did (see Result above). Set `AGENT_PRICE_IN_PER_M` / `AGENT_PRICE_OUT_PER_M` to its prices so the spend meter and the fresh-evaluation estimate are right.
- `HINDSIGHT_API_LLM_*`: Hindsight's background work, **gpt-4.1-mini**: fact extraction on retain, observation consolidation, mental-model refresh. It runs on every retained episode and every consolidation, so a cheaper, faster model keeps seeding and the eval affordable. `HINDSIGHT_API_LLM_MAX_CONCURRENT` and `_MAX_RETRIES` help with rate limits.
- `HINDSIGHT_URL`, `HINDSIGHT_BANK_ID`: where the server is and which bank the app uses (default `precedent-procurement`).

`run_hindsight.sh` loads `.env` into the server's environment. Keep `.env` out of version control.

## Sign-in (optional)

Off by default, so local runs and tests need nothing. To require sign-in, for example for a shared demo:

```bash
docker compose up -d                                                    # starts Postgres on localhost:5433
cp .env.example .env    # if you haven't already; uncomment DATABASE_URL
uv run python scripts/create_user.py ranjith --name "Ranjith Kumar G"   # prompts for a password (10+ characters)
echo "AUTH_ENABLED=1" >> .env                                           # then restart ./run_api.sh
```

`create_user.py` creates the Postgres schema itself on first run (so this works against a brand-new
database with no extra migration step), and defaults the very first account it creates to `admin`
(every account after that defaults to `viewer` unless you pass `--role`). If you have an existing
SQLite-based install (`data/precedent.db`), carry its account(s) over first with
`uv run python scripts/migrate_sqlite_to_postgres.py` — they come across as `admin`.

How it's secured (`app/auth.py`):
- **Users, sessions and refresh tokens** live in Postgres (Docker Compose, `docker-compose.yml`, host port **5433**
  to avoid clashing with anything already on 5432). Passwords are hashed with **scrypt** and a random salt per
  user, and compared in constant time. There are no default accounts.
- **Three roles** — `viewer`, `negotiator`, `admin` — gate what a signed-in user can do, enforced on the API
  (`auth.require_role`) and reflected in the UI as disabled, not hidden, controls:
  - `viewer`: everything read-only (vendor list, briefs, memory views, activity ledger, chat suggestions).
  - `negotiator`: everything a `viewer` can, plus every action that spends LLM budget or writes to vendor
    memory (generate/compare a brief, chat, add vendor, log an outcome, verify draft/confirm, run an evaluation).
  - `admin`: everything a `negotiator` can, plus the Users page — create users, change roles,
    deactivate/reactivate accounts, and view recent sign-in attempts. No shell access required day-to-day.
- **Sessions** are random 256-bit tokens in an **HttpOnly, SameSite=Strict** cookie, so page scripts can't read them and other sites can't send them. Only a SHA-256 hash of the token is stored, so a copied database can't be used to sign in. Sessions expire after 8 hours (`SESSION_HOURS`), and **Sign out** deletes them on the server. Set `COOKIE_SECURE=1` when serving over HTTPS.
- **Brute force:** after 5 failed attempts for a username from one IP, that pair is locked out for 15 minutes. An unknown user and a wrong password get the same message and take the same time.
- **Every `/api` route** except sign-in returns 401 without a valid session. The UI goes back to the sign-in page when a session lapses. Responses carry `nosniff`, `DENY` framing and `same-origin` referrer headers.
- **OAuth2 + JWT for API clients** (scripts, Postman, the Swagger "Authorize" button at `/docs`): `POST /api/auth/token` with form fields `username` and `password` returns `{access_token, refresh_token, token_type: "bearer", expires_in}`. Send the access token as `Authorization: Bearer <token>`.
  - The access token is an HS256 JWT signed with `JWT_SECRET` (32+ characters), valid for `JWT_MINUTES` (30 by default).
  - The server pins the algorithm and checks issuer, audience, expiry and not-before, so unsigned or algorithm-swapped tokens are rejected.
  - Each token has a unique `jti`. Signing out with the token revokes it, and deleting a user invalidates their tokens.
  - The `refresh_token` (valid for `REFRESH_TOKEN_DAYS`, 14 by default) is exchanged for a fresh access/refresh pair via `POST /api/auth/refresh`, so a client never has to resend the password every 30 minutes. It rotates on every use; replaying an already-used refresh token revokes the whole chain for that user. Signing out with a `refresh_token` in the request body revokes it too.
  - The token endpoint shares the sign-in lockout.
  - The browser still uses the HttpOnly cookie, because a token held by page scripts is easier to steal.

  ```bash
  TOKEN=$(curl -s -d "username=ranjith&password=..." localhost:8000/api/auth/token | jq -r .access_token)
  curl -H "Authorization: Bearer $TOKEN" localhost:8000/api/vendors
  ```
- **Service access:** the Band agents can send `Authorization: Bearer <API_SERVICE_TOKEN>` (set `PRECEDENT_API_TOKEN` on the Band side). This is unavailable unless the token is set, and it never reaches the admin-only `/api/admin/*` routes — there's no accountable human behind a service token.
- Logged outcomes record who was signed in as the buyer.

## Team

**The R&N Protocal**

| | Role | GitHub |
|---|---|---|
| **Nandhini Selvam** | AI Engineer | [@NandhiniSelvam4](https://github.com/NandhiniSelvam4) |
| **Ranjith Kumar G** | AI Engineer | [@ranjith-kumar-28100](https://github.com/ranjith-kumar-28100) |

## Limitations and roadmap

- The negotiation notes are synthetic, and the simulator is a simple model of vendor behaviour (one tactic works, one backfires, the rest give partial concessions). Learning-curve gains show the memory loop works under that model, not that real vendors behave this way.
- The agent LLM is non-deterministic; single eval runs are noisy.
- Outcomes are entered by hand or via Band; there is no ingestion yet.
- Chat answers depend on what is retained; a search can miss a memory, so non-exhaustive answers are labelled as such. You can add vendors from the UI, but you can't yet remove a vendor or edit memories.
- Sign-in is a simple username and password (Postgres, scrypt-hashed, three roles), off by default. There's no single sign-on yet, CORS is open, and the app is meant for local use. Microsoft Entra ID sign-in and one memory bank per team are on the roadmap.
- Roadmap: ingest real history from email, CRM and contract repositories; ERP and spend-data integrations; one bank per tenant for multi-team use; use Hindsight's memory-defense feature to keep personal data (contact names, emails) out of long-term memory where it is not needed.
