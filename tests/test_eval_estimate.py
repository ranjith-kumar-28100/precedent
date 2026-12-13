"""Fresh learning-curve runs: the cost estimate shown before anything is spent, and the run guards. Offline."""
from collections import deque

import pytest
from fastapi.testclient import TestClient

from app import agent, llm, main


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "VENDORS", {v["id"]: v for v in main._load("vendors.json")})
    monkeypatch.setattr(main, "CACHE", tmp_path / "eval_cache.json")
    monkeypatch.setattr(agent, "BRIEF_TOKENS", {"memory": deque(maxlen=40), "baseline": deque(maxlen=40)})
    monkeypatch.setattr(llm, "PRICES", {"agent": (0.15, 0.6), "mini": (0.4, 1.6)})
    monkeypatch.delenv("ALLOW_FRESH_EVAL", raising=False)
    return TestClient(main.app)


def test_estimate_counts_and_prices(client):
    d = client.get("/api/eval/estimate?episodes=10&vendors=3").json()
    assert d["enabled"] is False
    assert d["steps"] == 30 and d["briefs"] == 60 and d["retains"] == 30
    assert d["agent"]["basis"] == "typical"
    m, b = main._BRIEF_DEFAULT["memory"], main._BRIEF_DEFAULT["baseline"]
    want = 30 * ((m["prompt"] + b["prompt"]) * 0.15 + (m["completion"] + b["completion"]) * 0.6) / 1e6
    assert d["agent"]["usd"] == pytest.approx(want, abs=1e-3)
    assert d["low_usd"] <= d["total_usd"] <= d["high_usd"]
    assert d["total_usd"] == pytest.approx(d["agent"]["usd"] + d["hindsight"]["usd"], abs=0.01)


def test_estimate_uses_measured_briefs(client):
    agent.BRIEF_TOKENS["memory"].append({"prompt": 10000, "completion": 1000, "calls": 5})
    agent.BRIEF_TOKENS["baseline"].append({"prompt": 2000, "completion": 500, "calls": 2})
    d = client.get("/api/eval/estimate?episodes=2&vendors=1").json()
    assert d["agent"]["basis"] == "measured"
    assert d["agent"]["usd"] == pytest.approx(2 * (12000 * 0.15 + 1500 * 0.6) / 1e6, abs=1e-4)
    assert d["agent_calls"] == 14


def test_fresh_run_refused_when_disabled(client):
    r = client.post("/api/eval/run", json={"fresh": True, "episodes": 2, "vendors": 1})
    assert r.status_code == 403


def test_run_input_limits(client):
    assert client.post("/api/eval/run", json={"fresh": True, "episodes": 0}).status_code == 422
    assert client.post("/api/eval/run", json={"fresh": True, "episodes": 50}).status_code == 422
