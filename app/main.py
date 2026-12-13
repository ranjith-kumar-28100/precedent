import json
import random
import threading
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import agent, auth, chat as chat_mod, config, db, llm, memory, sim, suggestions as sugg


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Belt-and-suspenders: the CLI bootstrap scripts already run migrations, but a deployment that goes
    # straight to uvicorn still gets a working schema. Gated on enabled() so AUTH_ENABLED=0 never touches Postgres.
    if auth.enabled():
        db.run_migrations()
    yield


# Declares the OAuth2 scheme so /docs shows "Authorize"; the guard middleware below does the actual checking.
oauth2 = OAuth2PasswordBearer(tokenUrl="/api/auth/token", auto_error=False)
app = FastAPI(title="Precedent", dependencies=[Depends(oauth2)], lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
PUBLIC_API = {"/api/auth/login", "/api/auth/logout", "/api/auth/me", "/api/auth/token", "/api/auth/refresh"}


@app.middleware("http")
async def guard(request: Request, call_next):
    """With AUTH_ENABLED=1, every /api route except sign-in needs a valid session cookie (or the service token)."""
    request.state.user = None
    request.state.is_service = False
    path = request.url.path
    if auth.enabled() and path.startswith("/api/") and path not in PUBLIC_API:
        authz = request.headers.get("authorization")
        user = auth.user_for(request.cookies.get(auth.COOKIE)) or auth.user_for_jwt(auth.bearer(authz))
        if not user:
            if not auth.service_ok(authz):
                return JSONResponse({"detail": "sign in required"}, status_code=401, headers={"WWW-Authenticate": "Bearer"})
            request.state.is_service = True
        request.state.user = user
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    return resp


class LoginReq(BaseModel):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=200)


@app.post("/api/auth/login")
def auth_login(req: LoginReq, request: Request, response: Response):
    ip = request.client.host if request.client else "?"
    wait = auth.locked_for(req.username, ip)
    if wait:
        raise HTTPException(429, f"Too many failed attempts. Try again in {max(1, wait // 60)} minute(s).")
    got = auth.login(req.username, req.password, ip)
    if not got:
        raise HTTPException(401, "Invalid username or password.")
    token, user = got
    response.set_cookie(auth.COOKIE, token, max_age=int(auth.SESSION_HOURS * 3600), httponly=True, samesite="strict",
                        secure=auth.cookie_secure(), path="/")
    return user


@app.post("/api/auth/token")
def auth_token(request: Request, form: OAuth2PasswordRequestForm = Depends()):
    """OAuth2 password flow for API clients: form fields username + password, returns a bearer JWT."""
    ip = request.client.host if request.client else "?"
    wait = auth.locked_for(form.username, ip)
    if wait:
        raise HTTPException(429, f"Too many failed attempts. Try again in {max(1, wait // 60)} minute(s).")
    got = auth.authenticate(form.username, form.password, ip)
    if not got:
        raise HTTPException(401, "Invalid username or password.", headers={"WWW-Authenticate": "Bearer"})
    token, ttl = auth.issue_jwt(got[1])
    refresh = auth.issue_refresh_token(got[0])
    return {"access_token": token, "refresh_token": refresh, "token_type": "bearer", "expires_in": ttl}


class RefreshReq(BaseModel):
    refresh_token: str = Field(min_length=1)


@app.post("/api/auth/refresh")
def auth_refresh(req: RefreshReq):
    """Rotates a refresh token for a fresh access + refresh token pair; reuse of an already-rotated
    token revokes the whole chain."""
    got = auth.rotate_refresh_token(req.refresh_token)
    if not got:
        raise HTTPException(401, "Invalid or expired refresh token.")
    new_refresh, user = got
    access, ttl = auth.issue_jwt(user)
    return {"access_token": access, "refresh_token": new_refresh, "token_type": "bearer", "expires_in": ttl}


class LogoutReq(BaseModel):
    refresh_token: str | None = None


@app.post("/api/auth/logout")
def auth_logout(request: Request, response: Response, req: LogoutReq | None = None):
    """Ends the browser session and, if a bearer JWT is sent, revokes it. If the client also sends the
    refresh token it was issued, revoke that too, so logging out can't be followed by minting fresh
    access tokens from a refresh token that's still alive."""
    auth.logout(request.cookies.get(auth.COOKIE))
    auth.revoke_jwt(auth.bearer(request.headers.get("authorization")))
    if req and req.refresh_token:
        auth.revoke_refresh_token(req.refresh_token)
    response.delete_cookie(auth.COOKIE, path="/")
    return {"signed_out": True}


@app.get("/api/auth/me")
def auth_me(request: Request):
    if not auth.enabled():
        return {"auth_enabled": False, "user": None}
    user = auth.user_for(request.cookies.get(auth.COOKIE)) or auth.user_for_jwt(auth.bearer(request.headers.get("authorization")))
    if not user:
        raise HTTPException(401, "sign in required", headers={"WWW-Authenticate": "Bearer"})
    return {"auth_enabled": True, "user": user}


def _load(name):
    return json.loads((config.DATA_DIR / name).read_text())


CUSTOM_VENDORS = config.DATA_DIR / "custom_vendors.json"  # vendors added from the UI
LOGGED_OUTCOMES = config.DATA_DIR / "logged_outcomes.json"  # outcomes logged from the UI / Band
SUGGESTIONS_CACHE = config.DATA_DIR / "suggestions_cache.json"  # LLM-written chat suggestions, one call per vendor ever


def _load_list(path, key: str) -> list[dict]:
    try:
        data = json.loads(path.read_text())
        return [x for x in data if isinstance(x, dict) and key in x] if isinstance(data, list) else []
    except (OSError, ValueError):
        return []  # missing or corrupt: start without it


def _load_custom() -> list[dict]:
    return _load_list(CUSTOM_VENDORS, "id")


def _save_list(path, items: list[dict]) -> None:
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(items, indent=2))
    tmp.replace(path)  # atomic: a crash never leaves a half-written file


def _load_vendors() -> dict[str, dict]:
    return {v["id"]: v for v in _load("vendors.json") + _load_custom()}


def _save_custom(vendors: list[dict]) -> None:
    _save_list(CUSTOM_VENDORS, vendors)


VENDORS = _load_vendors()
HISTORY = _load("history.json") + _load_list(LOGGED_OUTCOMES, "vendor_id")  # seeded episodes + ones logged since
UPCOMING = _load("upcoming.json")
JOBS: dict[str, dict] = {}
CACHE = config.DATA_DIR / "eval_cache.json"


def vendor_or_404(vid: str) -> dict:
    if vid not in VENDORS:
        raise HTTPException(404, "unknown vendor")
    return VENDORS[vid]


def public(v: dict) -> dict:  # never leak the hidden simulator profile
    return {k: v[k] for k in ("id", "name", "category", "contact", "list_price_usd_annual")}


@app.get("/api/health")
def health():
    try:
        memory.client().get_version()
        ok = True
    except Exception:
        ok = False
    return {"hindsight": ok, "bank_id": config.BANK_ID, "llm": config.LLM_MODEL, "llm_calls": llm.CALLS["agent"],
            "agent_spend_usd": round(llm.SPEND["usd"], 3), "agent_budget_usd": llm.BUDGET_USD,
            "ledger_counts": memory.ledger_counts(), "bank_stats": memory.bank_stats(config.BANK_ID) if ok else None}


@app.get("/api/vendors")
def vendors():
    n = {}
    for e in HISTORY:
        n[e["vendor_id"]] = n.get(e["vendor_id"], 0) + 1
    return [{**public(v), "episodes": n.get(v["id"], 0)} for v in VENDORS.values()]


class VendorReq(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    category: str = Field(min_length=2, max_length=60)
    contact: str = Field("unknown", max_length=120)
    list_price_usd_annual: int = Field(gt=0, le=1_000_000_000)
    notes: str = Field("", max_length=1000)  # what we already know about the vendor

    @field_validator("name", "category", "contact", "notes", mode="before")
    @classmethod
    def _strip(cls, v):
        return v.strip() if isinstance(v, str) else v


def _next_id() -> str:
    nums = [int(k[1:]) for k in VENDORS if k[:1] == "v" and k[1:].isdigit()]
    return f"v{max(nums, default=0) + 1:02d}"


_ADD_LOCK = threading.Lock()  # concurrent adds must not get the same id


@app.post("/api/vendors")
def add_vendor(req: VendorReq, _role=auth.require_role("negotiator", "admin")):
    with _ADD_LOCK:
        return _add_vendor(req)


def _add_vendor(req: VendorReq) -> dict:
    from datetime import date
    if req.name.lower() in {v["name"].strip().lower() for v in VENDORS.values()}:
        raise HTTPException(409, "vendor already exists")
    vid = _next_id()
    v = {"id": vid, "name": req.name, "category": req.category, "contact": req.contact or "unknown",
         "list_price_usd_annual": req.list_price_usd_annual, "added": date.today().isoformat()}
    memory.ensure_playbook(config.BANK_ID, vid, v["name"])
    try:
        memory.retain_profile(config.BANK_ID, v, req.notes, date.today().isoformat())
    except Exception as e:  # not in memory -> not added, so the UI never shows a vendor Hindsight lacks
        raise HTTPException(502, f"could not save vendor to memory: {type(e).__name__}: {e}")
    VENDORS[vid] = v
    _save_custom([x for x in VENDORS.values() if "hidden" not in x])
    return {**public(v), "episodes": 0}


@app.get("/api/upcoming")
def upcoming():
    """Calendar deals, plus a first deal for every vendor added from the UI (so it has a card on the Brief page)."""
    from datetime import date, timedelta
    have = {u["vendor_id"] for u in UPCOMING}
    extra = [{"vendor_id": v["id"], "objective": f"First negotiation with {v['name']}: open at 18% off list",
              "context": "New vendor: no negotiation history on record yet.",
              "deadline": (date.fromisoformat(v.get("added") or date.today().isoformat()) + timedelta(days=30)).isoformat()}
             for v in VENDORS.values() if "hidden" not in v and v["id"] not in have]
    return UPCOMING + extra


def _tactic_picks(eps: list[dict]) -> tuple[str | None, str | None]:
    """best = most wins (tie: higher best discount among wins); avoid = >=1 loss and 0 wins (most losses first)."""
    by: dict[str, dict] = {}
    for e in eps:
        r = by.setdefault(e["tactic_used"], {"wins": 0, "lost": 0, "best_win": 0.0})
        if e["outcome"] == "won":
            r["wins"] += 1
            r["best_win"] = max(r["best_win"], e["final_discount"])
        elif e["outcome"] == "lost":
            r["lost"] += 1
    won = sorted((t for t, r in by.items() if r["wins"]), key=lambda t: (-by[t]["wins"], -by[t]["best_win"], t))
    bad = sorted((t for t, r in by.items() if r["lost"] and not r["wins"]), key=lambda t: (-by[t]["lost"], t))
    return (won[0] if won else None), (bad[0] if bad else None)


@app.get("/api/overview")
def overview():
    """Everything the Home page needs, computed from the episode log: no Hindsight or LLM calls."""
    from statistics import median
    eps = list(HISTORY)
    count = lambda xs, o: sum(1 for e in xs if e["outcome"] == o)  # noqa: E731
    wins, partial, lost = count(eps, "won"), count(eps, "partial"), count(eps, "lost")
    discounts = [e["final_discount"] for e in eps]
    totals = {"episodes": len(eps), "vendors": len(VENDORS), "wins": wins, "partial": partial, "lost": lost,
              "win_rate": round(wins / len(eps), 4) if eps else 0.0,
              "median_discount": round(median(discounts), 4) if discounts else 0.0,
              "best_discount": max(discounts, default=0.0)}

    vendor_rows = []
    for v in VENDORS.values():
        mine = sorted((e for e in eps if e["vendor_id"] == v["id"]), key=lambda e: e["date"])
        w = count(mine, "won")
        best, avoid = _tactic_picks(mine)
        p = public(v)
        vendor_rows.append({"id": p["id"], "name": p["name"], "category": p["category"], "episodes": len(mine), "wins": w,
                            "win_rate": round(w / len(mine), 4) if mine else 0.0,
                            "best_discount": max((e["final_discount"] for e in mine), default=0.0),
                            "last_date": mine[-1]["date"] if mine else None, "best_tactic": best, "avoid_tactic": avoid,
                            "list_price_usd_annual": p["list_price_usd_annual"]})

    tactics = sorted({e["tactic_used"] for e in eps})
    cells: dict[tuple[str, str], dict] = {}
    for e in eps:
        c = cells.setdefault((e["vendor_id"], e["tactic_used"]),
                             {"vendor_id": e["vendor_id"], "tactic": e["tactic_used"], "tries": 0, "wins": 0, "lost": 0, "best": 0.0})
        c["tries"] += 1
        c["wins"] += e["outcome"] == "won"
        c["lost"] += e["outcome"] == "lost"
        c["best"] = max(c["best"], e["final_discount"])

    by_month: dict[str, list[dict]] = {}
    for e in eps:
        by_month.setdefault(e["date"][:7], []).append(e)
    months = [{"month": m, "won": count(xs, "won"), "partial": count(xs, "partial"), "lost": count(xs, "lost"),
               "avg_discount": round(sum(x["final_discount"] for x in xs) / len(xs), 4)}
              for m, xs in sorted(by_month.items())]

    due = sorted(({"vendor_id": u["vendor_id"], "name": VENDORS[u["vendor_id"]]["name"] if u["vendor_id"] in VENDORS else u["vendor_id"],
                   "objective": u["objective"], "deadline": u["deadline"]} for u in upcoming()),
                 key=lambda d: d["deadline"])
    return {"totals": totals, "vendors": vendor_rows, "tactics": tactics, "grid": list(cells.values()),
            "months": months, "due": due}


class BriefReq(BaseModel):
    vendor_id: str
    objective: str
    context: str = ""
    use_memory: bool = True


@app.post("/api/brief")
def brief(req: BriefReq, _role=auth.require_role("negotiator", "admin")):
    v = vendor_or_404(req.vendor_id)
    try:
        return agent.make_brief(config.BANK_ID, v, req.objective, req.context, req.use_memory)
    except Exception as e:
        raise HTTPException(502, f"brief failed: {type(e).__name__}: {e}")


class OutcomeReq(BaseModel):
    vendor_id: str
    tactic_used: str
    ask_discount: float
    final_discount: float
    outcome: str
    notes: str = ""
    date: str | None = None


@app.post("/api/outcome")
def outcome(req: OutcomeReq, request: Request, _role=auth.require_role("negotiator", "admin")):
    from datetime import date
    v = vendor_or_404(req.vendor_id)
    who = getattr(request.state, "user", None)
    ep = req.model_dump() | {"date": req.date or date.today().isoformat(), "buyer": who["display_name"] if who else "our team"}
    memory.ensure_playbook(config.BANK_ID, v["id"], v["name"])
    memory.retain_episode(config.BANK_ID, ep, v)
    HISTORY.append(ep | {"vendor_id": v["id"]})
    _save_list(LOGGED_OUTCOMES, _load_list(LOGGED_OUTCOMES, "vendor_id") + [ep | {"vendor_id": v["id"]}])
    _forget_suggestions(v["id"])  # new history -> new questions
    return {"retained": True}


class VerifyItem(BaseModel):
    claim: str = Field(min_length=1, max_length=300)
    ask: str = Field("", max_length=300)


class VerifyDraftReq(BaseModel):
    vendor_id: str
    items: list[VerifyItem] = Field(min_length=1, max_length=5)


@app.post("/api/verify/draft")
def verify_draft(req: VerifyDraftReq, _role=auth.require_role("negotiator", "admin")):
    """Draft (never send) a short email asking the vendor's contact to confirm each claim."""
    v = vendor_or_404(req.vendor_id)
    to = v.get("contact") or "unknown"
    asks = "\n".join(f"- {i.ask or i.claim}" for i in req.items)
    prompt = [{"role": "system", "content": "You write short, polite, professional emails for a procurement buyer. "
               "Plain text. First line 'Subject: ...', then a blank line, then the body. No placeholders except "
               "the sign-off name '[Your name]'. Do not invent facts or numbers."},
              {"role": "user", "content": f"Write to {to} at {v['name']}. Ahead of our upcoming negotiation, ask them to "
               f"confirm the following so our records are current:\n{asks}"}]
    try:
        text = (llm.chat_message(prompt, temperature=0.3).get("content") or "").strip()
    except llm.BudgetExceeded:
        raise HTTPException(402, "The AI budget for this session is used up, so we can't draft the email right now. "
                                 "Raise AGENT_BUDGET_USD to continue.")
    except Exception as e:
        raise HTTPException(502, f"draft failed: {type(e).__name__}: {e}")
    subject, _, body = text.partition("\n")
    if not subject.lower().startswith("subject:"):
        subject, body = f"Quick confirmation before our next discussion ({v['name']})", text
    return {"to": to, "subject": subject.split(":", 1)[-1].strip(), "body": body.strip()}


class VerifyConfirmReq(BaseModel):
    vendor_id: str
    claim: str = Field(min_length=1, max_length=300)
    answer: str = Field(min_length=1, max_length=2000)
    source: str = Field("vendor email", max_length=80)
    date: str | None = None


@app.post("/api/verify/confirm")
def verify_confirm(req: VerifyConfirmReq, _role=auth.require_role("negotiator", "admin")):
    """Retain the vendor's answer as a dated, verified memory; the next brief cites it."""
    from datetime import date
    v = vendor_or_404(req.vendor_id)
    day = req.date or date.today().isoformat()
    memory.ensure_playbook(config.BANK_ID, v["id"], v["name"])
    try:
        memory.retain_verified_fact(config.BANK_ID, v, req.claim, req.answer, req.source, day)
    except Exception as e:
        raise HTTPException(502, f"could not save to memory: {type(e).__name__}: {e}")
    return {"retained": True}


@app.get("/api/memory/{vendor_id}")
def memory_view(vendor_id: str):
    vendor_or_404(vendor_id)
    view = memory.vendor_memory_view(config.BANK_ID, vendor_id)
    view["episodes"] = sorted((e for e in HISTORY if e["vendor_id"] == vendor_id), key=lambda e: e["date"])
    return view


class ChatMsg(BaseModel):
    role: str
    content: str


class ChatReq(BaseModel):
    messages: list[ChatMsg]
    vendor_id: str | None = None
    use_memory: bool = True


@app.post("/api/chat")
def chat_endpoint(req: ChatReq, _role=auth.require_role("negotiator", "admin")):
    if not req.messages or req.messages[-1].role != "user":
        raise HTTPException(400, "last message must be from the user")
    try:
        return chat_mod.chat(config.BANK_ID, VENDORS, [m.model_dump() for m in req.messages], req.vendor_id,
                              req.use_memory)
    except llm.BudgetExceeded as e:
        raise HTTPException(402, str(e))
    except Exception as e:
        raise HTTPException(502, f"chat failed: {type(e).__name__}: {e}")


# ---- chat suggestions ------------------------------------------------------------------------
SUGGESTIONS: dict[str, dict] = {}  # vendor_id ("" = all vendors) -> response
_SUGG_LOCK = threading.Lock()  # one LLM call per new vendor, even with concurrent requests


def _load_sugg_file() -> dict:
    try:
        data = json.loads(SUGGESTIONS_CACHE.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_sugg_file(data: dict) -> None:
    tmp = SUGGESTIONS_CACHE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, indent=2))
    tmp.replace(SUGGESTIONS_CACHE)


def _forget_suggestions(vid: str) -> None:
    SUGGESTIONS.pop(vid, None)
    with _SUGG_LOCK:
        data = _load_sugg_file()
        if data.pop(vid, None) is not None:
            _save_sugg_file(data)


def _suggest(v: dict) -> dict:
    vid = v["id"]
    eps = [e for e in HISTORY if e["vendor_id"] == vid]
    if eps:
        objective = next((u["objective"] for u in UPCOMING if u["vendor_id"] == vid), None)
        return {"vendor_id": vid, "questions": sugg.from_history(v, eps, objective), "source": "history"}
    with _SUGG_LOCK:
        if vid in SUGGESTIONS:  # another request generated it while we waited
            return SUGGESTIONS[vid]
        saved = _load_sugg_file().get(vid)
        if isinstance(saved, list) and len(saved) == 4 and all(isinstance(q, str) for q in saved):
            return {"vendor_id": vid, "questions": saved, "source": "llm"}
        try:
            qs = sugg.from_llm(v)
        except Exception:  # budget spent, network, bad output: generic questions, never an error
            return {"vendor_id": vid, "questions": sugg.generic(v), "source": "default"}
        data = _load_sugg_file()
        data[vid] = qs
        _save_sugg_file(data)
        return {"vendor_id": vid, "questions": qs, "source": "llm"}


@app.get("/api/chat/suggestions")
def chat_suggestions(vendor_id: str | None = None):
    """Four suggested questions for the Chat page: cross-vendor, or about one vendor."""
    if not vendor_id:
        return {"vendor_id": None, "questions": sugg.CROSS_VENDOR, "source": "default"}
    v = vendor_or_404(vendor_id)
    if vendor_id not in SUGGESTIONS:
        SUGGESTIONS[vendor_id] = _suggest(v)
    return SUGGESTIONS[vendor_id]


# ---- learning-curve evaluation -------------------------------------------------------------
class EvalReq(BaseModel):
    episodes: int = Field(10, ge=1, le=20)
    vendors: int = Field(3, ge=1, le=12)
    fresh: bool = False  # True only works when ALLOW_FRESH_EVAL=1 (a fresh run costs real money)


# Typical tokens for one brief when none has been measured in this process yet (gpt-4.1-class models, observed
# shape: the memory arm makes ~6 calls with recalled memories in context; the baseline ~3 short calls).
_BRIEF_DEFAULT = {"memory": {"prompt": 22000, "completion": 1300, "calls": 6},
                  "baseline": {"prompt": 4500, "completion": 900, "calls": 3}}
# Hindsight's own model per evaluated memory step: fact extraction + consolidation + playbook refresh after the
# retain, plus at most one reflect inside the brief. Not metered by this app, so it is an estimate only.
_HINDSIGHT_PER_STEP = {"prompt": 17000, "completion": 2500}
_SECONDS = {"memory": 14, "baseline": 5, "retain": 8}


def _sim_vendor_ids(n: int) -> list[str]:
    return [k for k, v in VENDORS.items() if "hidden" in v][:n]


def _avg(arm: str) -> tuple[dict, bool]:
    xs = list(agent.BRIEF_TOKENS[arm])
    if not xs:
        return _BRIEF_DEFAULT[arm], False
    return {k: sum(x[k] for x in xs) / len(xs) for k in ("prompt", "completion", "calls")}, True


def _cache_date() -> str | None:
    """When the published curve was produced (older caches carry no date, so use the file's)."""
    if not CACHE.exists():
        return None
    from datetime import datetime
    return json.loads(CACHE.read_text()).get("finished_at") or datetime.fromtimestamp(CACHE.stat().st_mtime).isoformat(timespec="seconds")


@app.get("/api/eval/estimate")
def eval_estimate(episodes: int = 10, vendors: int = 3):
    """What a fresh learning-curve run would cost, before anything is spent. No LLM or Hindsight calls."""
    episodes, n = max(1, min(20, episodes)), len(_sim_vendor_ids(max(1, min(12, vendors))))
    steps = episodes * n  # each step = one memory brief + one baseline brief (+ one retain on the memory arm)
    mem, mem_measured = _avg("memory")
    base, base_measured = _avg("baseline")
    a_in, a_out = llm.PRICES["agent"]
    m_in, m_out = llm.PRICES["mini"]
    agent_usd = steps * ((mem["prompt"] + base["prompt"]) * a_in + (mem["completion"] + base["completion"]) * a_out) / 1e6
    hs_usd = steps * (_HINDSIGHT_PER_STEP["prompt"] * m_in + _HINDSIGHT_PER_STEP["completion"] * m_out) / 1e6
    total = agent_usd + hs_usd
    left = max(0.0, llm.BUDGET_USD - llm.SPEND["usd"])
    return {
        "enabled": config.env("ALLOW_FRESH_EVAL") == "1",
        "episodes": episodes, "vendors": n, "steps": steps, "briefs": steps * 2,
        "agent_calls": round(steps * (mem["calls"] + base["calls"])), "retains": steps,
        "agent": {"model": config.LLM_MODEL, "usd": round(agent_usd, 4), "price_in": a_in, "price_out": a_out,
                  "tokens_in": round(steps * (mem["prompt"] + base["prompt"])), "tokens_out": round(steps * (mem["completion"] + base["completion"])),
                  "basis": "measured" if mem_measured and base_measured else "typical"},
        "hindsight": {"model": config.env("HINDSIGHT_API_LLM_MODEL", "gpt-4.1-mini"), "usd": round(hs_usd, 4), "price_in": m_in, "price_out": m_out},
        "total_usd": round(total, 2), "low_usd": round(total * 0.6, 2), "high_usd": round(total * 1.8, 2),
        "minutes": round(steps * sum(_SECONDS.values()) / 60),
        "budget_left_usd": round(left, 2), "fits_budget": agent_usd * 1.8 <= left,
        "replaces": _cache_date(),
        # lets the page pick a run back up after navigating away
        "running": next((k for k, j in JOBS.items() if j.get("fresh") and j.get("status") == "running"), None),
    }


def _retry(fn, tries=3):
    for i in range(tries):
        try:
            return fn()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(8 * (i + 1))


def _run_eval(job_id: str, episodes: int, n_vendors: int):
    job = JOBS[job_id]
    try:
        _eval_loop(job, job_id, episodes, n_vendors)
        if job.get("cancel"):
            job["status"] = "cancelled"  # the published curve stays; what finished is kept in eval_partial.json
            return
        job["status"], job["progress"] = "done", 1.0
        from datetime import datetime
        if CACHE.exists():  # keep the previous run: its figures may be quoted in the README and the deck
            CACHE.rename(CACHE.with_name(f"eval_cache.{datetime.now():%Y%m%d-%H%M%S}.json"))
        CACHE.write_text(json.dumps({"episodes": episodes, "vendors": n_vendors, "series": job["series"],
                                     "model": config.LLM_MODEL, "finished_at": datetime.now().isoformat(timespec="seconds")}))
    except Exception as e:  # never leave a job "running" forever
        job["status"], job["error"] = "error", f"{type(e).__name__}: {e}"
    finally:
        job["spend_usd"] = round(llm.SPEND["usd"] - job["spend_start"], 4)


def _eval_loop(job, job_id, episodes, n_vendors):
    bank = f"precedent-eval-{job_id}"
    memory.ensure_bank(bank)
    ids = _sim_vendor_ids(n_vendors)  # simulator vendors only
    rng = random.Random(7)
    series = job["series"]
    total = episodes * len(ids)
    done = 0
    job.update(total=total, done=0)
    for ep_i in range(1, episodes + 1):
        if job.get("cancel"):
            return
        row = {"memory": [], "baseline": []}
        for vid in ids:
            v = VENDORS[vid]
            obj = f"Renew {v['category']} contract at the best price"
            for arm in ("memory", "baseline"):
                b = _retry(lambda: agent.make_brief(bank, v, obj, use_memory=(arm == "memory")))
                top = b["brief"]["tactics"][0]["tactic"]
                ask = max(0.02, min(0.6, b["brief"]["recommended_opening_ask_pct"] / 100))
                r = sim.respond(v["hidden"], top, ask, rng)
                row[arm].append((sim.savings_pct(v["hidden"], r["final_discount"]), r["outcome"] == "won"))
                if arm == "memory":
                    _retry(lambda: memory.ensure_playbook(bank, vid, v["name"]))
                    _retry(lambda: memory.retain_episode(bank, {
                        "date": f"2026-{(ep_i - 1) % 12 + 1:02d}-15", "buyer": "sim buyer", "tactic_used": top,
                        "ask_discount": ask, "final_discount": r["final_discount"], "outcome": r["outcome"],
                        "notes": r["notes"]}, v))
            done += 1
            job["progress"], job["done"] = done / total, done
            job["spend_usd"] = round(llm.SPEND["usd"] - job["spend_start"], 4)
        for arm in row:
            series[arm].append({"episode": ep_i,
                                "savings_pct": round(sum(s for s, _ in row[arm]) / len(row[arm]), 1),
                                "won": sum(w for _, w in row[arm])})
        (config.DATA_DIR / "eval_partial.json").write_text(json.dumps(series))  # checkpoint


@app.post("/api/eval/run")
def eval_run(req: EvalReq, _role=auth.require_role("negotiator", "admin")):
    job_id = uuid.uuid4().hex[:8]
    if req.fresh and config.env("ALLOW_FRESH_EVAL") != "1":
        if not CACHE.exists():
            raise HTTPException(403, "fresh evaluation disabled (set ALLOW_FRESH_EVAL=1 to spend LLM budget)")
        req.fresh = False
    if not req.fresh and CACHE.exists():
        JOBS[job_id] = {"status": "done", "progress": 1.0, "series": json.loads(CACHE.read_text())["series"]}
        return {"job_id": job_id}
    if any(j.get("status") == "running" and j.get("fresh") for j in JOBS.values()):
        raise HTTPException(409, "an evaluation is already running")
    JOBS[job_id] = {"status": "running", "progress": 0.0, "series": {"memory": [], "baseline": []}, "fresh": True,
                    "spend_start": llm.SPEND["usd"], "spend_usd": 0.0, "started_at": time.time(), "done": 0,
                    "total": req.episodes * len(_sim_vendor_ids(req.vendors))}
    threading.Thread(target=_run_eval, args=(job_id, req.episodes, req.vendors), daemon=True).start()
    return {"job_id": job_id}


@app.post("/api/eval/{job_id}/cancel")
def eval_cancel(job_id: str, _role=auth.require_role("negotiator", "admin")):
    """Stops a fresh run after the current step; the published curve is left as it was."""
    if job_id not in JOBS:
        raise HTTPException(404, "unknown job")
    JOBS[job_id]["cancel"] = True
    return {"ok": True}


@app.get("/api/eval/cached")
def eval_cached():
    partial = config.DATA_DIR / "eval_partial.json"
    if CACHE.exists():
        return json.loads(CACHE.read_text()) | {"status": "done"}
    if partial.exists():  # an interrupted run: show what finished
        return {"status": "partial", "series": json.loads(partial.read_text())}
    raise HTTPException(404, "no cached evaluation yet")


@app.get("/api/eval/{job_id}")
def eval_status(job_id: str):
    if job_id not in JOBS:
        raise HTTPException(404, "unknown job")
    j = JOBS[job_id]
    return {k: v for k, v in j.items() if k not in ("spend_start", "cancel")} | {"cancelling": bool(j.get("cancel"))}


@app.get("/api/directives")
def get_directives():
    return memory.directives(config.BANK_ID)


@app.get("/api/ledger")
def ledger(limit: int = 100):
    return {"counts": memory.ledger_counts(), "ops": memory.ledger(limit)}


@app.get("/api/memory/{vendor_id}/playbook/history")
def playbook_history(vendor_id: str):
    vendor_or_404(vendor_id)
    return memory.playbook_history(config.BANK_ID, vendor_id)


class RecallReq(BaseModel):
    query: str
    vendor_id: str | None = None
    as_of: str | None = None
    limit: int = 15


@app.post("/api/memory/recall")
def memory_recall(req: RecallReq):
    if req.vendor_id:
        vendor_or_404(req.vendor_id)
    return memory.explore_recall(config.BANK_ID, req.query, req.vendor_id, req.as_of, req.limit)


class CreateUserReq(BaseModel):
    username: str = Field(min_length=3, max_length=40)
    display_name: str | None = None
    password: str = Field(min_length=10, max_length=200)
    role: str = Field(pattern="^(viewer|negotiator|admin)$")


class UpdateUserReq(BaseModel):
    role: str | None = Field(None, pattern="^(viewer|negotiator|admin)$")
    is_active: bool | None = None


@app.get("/api/admin/users")
def list_users_route(_: None = auth.require_role("admin")):
    return auth.list_users()


@app.post("/api/admin/users")
def create_user_route(req: CreateUserReq, request: Request, _: None = auth.require_role("admin")):
    who = getattr(request.state, "user", None)
    try:
        auth.create_user(req.username, req.password, req.display_name, req.role,
                          created_by=who["id"] if who else None)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"created": True}


@app.patch("/api/admin/users/{user_id}")
def update_user_route(user_id: int, req: UpdateUserReq, request: Request, _: None = auth.require_role("admin")):
    me = request.state.user
    if me and user_id == me["id"] and (req.role not in (None, "admin") or req.is_active is False):
        raise HTTPException(400, "you can't demote or deactivate your own account")
    if auth.user_by_id(user_id) is None:
        raise HTTPException(404, "unknown user")
    auth.update_user(user_id, role=req.role, is_active=req.is_active)
    return {"updated": True}


@app.get("/api/admin/logins")
def recent_logins_route(limit: int = 50, _: None = auth.require_role("admin")):
    return auth.recent_logins(limit)


DIST = config.WEB_DIR / "dist"
if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/legacy")
def legacy():
    return FileResponse(config.WEB_DIR / "index.html")


@app.get("/{path:path}")
def index(path: str = ""):
    """The React build when present (any non-API path falls through to it for client-side routing),
    otherwise the original single-file dashboard."""
    if path.startswith("api/"):
        raise HTTPException(404)
    if (DIST / "index.html").exists():
        f = (DIST / path).resolve()
        inside = f.is_relative_to(DIST.resolve())
        return FileResponse(f if path and inside and f.is_file() else DIST / "index.html")
    return FileResponse(config.WEB_DIR / "index.html")
