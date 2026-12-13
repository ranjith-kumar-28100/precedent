"""GET /api/overview: the Home page summary, computed from the episode log only (no Hindsight, no LLM)."""
import pytest
from fastapi.testclient import TestClient

from app import main


@pytest.fixture
def client(monkeypatch, tmp_path):
    # Same data isolation as conftest's `api` fixture, minus Postgres: auth is off, so no database is touched.
    monkeypatch.setattr(main, "CUSTOM_VENDORS", tmp_path / "custom_vendors.json")
    monkeypatch.setattr(main, "LOGGED_OUTCOMES", tmp_path / "logged_outcomes.json")
    monkeypatch.setattr(main, "HISTORY", main._load("history.json"))
    monkeypatch.setattr(main, "VENDORS", {v["id"]: v for v in main._load("vendors.json")})
    return TestClient(main.app)


def test_overview_shape_and_totals(client):
    r = client.get("/api/overview")
    assert r.status_code == 200
    d = r.json()
    assert set(d) == {"totals", "vendors", "tactics", "grid", "months", "due"}
    t = d["totals"]
    assert t["episodes"] == len(main.HISTORY) > 0
    assert t["wins"] + t["partial"] + t["lost"] == t["episodes"]
    assert t["vendors"] == len(main.VENDORS) == len(d["vendors"])
    assert 0 <= t["win_rate"] <= 1 and 0 <= t["median_discount"] <= t["best_discount"] <= 1
    assert sum(v["episodes"] for v in d["vendors"]) == t["episodes"]
    assert sum(c["tries"] for c in d["grid"]) == t["episodes"]
    assert {c["tactic"] for c in d["grid"]} == set(d["tactics"])
    assert all("hidden" not in v for v in d["vendors"])  # simulator profiles never leak


def test_overview_months_sorted_and_complete(client):
    months = client.get("/api/overview").json()["months"]
    keys = [m["month"] for m in months]
    assert keys == sorted(keys) and len(keys) == len(set(keys))
    assert sum(m["won"] + m["partial"] + m["lost"] for m in months) == len(main.HISTORY)


def test_overview_due_sorted(client):
    due = client.get("/api/overview").json()["due"]
    assert len(due) == len(main.upcoming())
    assert [d["deadline"] for d in due] == sorted(d["deadline"] for d in due)


def test_overview_best_and_avoid_tactic_match_history(client):
    rows = {v["id"]: v for v in client.get("/api/overview").json()["vendors"]}
    for vid, row in rows.items():
        eps = [e for e in main.HISTORY if e["vendor_id"] == vid]
        wins: dict[str, list[float]] = {}
        losses: dict[str, int] = {}
        for e in eps:
            if e["outcome"] == "won":
                wins.setdefault(e["tactic_used"], []).append(e["final_discount"])
            elif e["outcome"] == "lost":
                losses[e["tactic_used"]] = losses.get(e["tactic_used"], 0) + 1
        if wins:
            top = max(len(x) for x in wins.values())
            best_disc = max(max(x) for x in wins.values() if len(x) == top)
            assert len(wins[row["best_tactic"]]) == top
            assert max(wins[row["best_tactic"]]) == best_disc
        else:
            assert row["best_tactic"] is None
        never_won = {t: n for t, n in losses.items() if t not in wins}
        if never_won:
            assert never_won.get(row["avoid_tactic"]) == max(never_won.values())
        else:
            assert row["avoid_tactic"] is None
        assert row["wins"] == sum(len(x) for x in wins.values())
