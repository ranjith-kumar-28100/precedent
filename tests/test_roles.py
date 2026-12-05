import pytest

from app import auth, main

PW = "correct horse battery"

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
def secured(api, monkeypatch):
    monkeypatch.setenv("AUTH_ENABLED", "1")
    auth.create_user("ranjith", PW, "Ranjith Kumar G")
    return api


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


def test_negotiator_can_use_negotiator_routes(secured, monkeypatch):
    auth.create_user("neg1", PW, role="negotiator")
    secured.post("/api/auth/login", json={"username": "neg1", "password": PW})
    assert secured.get("/api/vendors").status_code == 200
    # representative mutating call, with its real dependencies stubbed exactly as test_auth.py does
    # for test_logged_outcome_records_who_signed_in
    monkeypatch.setattr(main.memory, "retain_episode", lambda *a, **k: None)
    r = secured.post("/api/outcome", json={"vendor_id": "v05", "tactic_used": "multi_year", "ask_discount": 0.15,
                                           "final_discount": 0.13, "outcome": "won", "notes": "signed"})
    assert r.status_code == 200


def test_service_token_reaches_negotiator_routes(secured, monkeypatch):
    monkeypatch.setenv("API_SERVICE_TOKEN", "s3rvice-token-for-band")
    hdr = {"Authorization": "Bearer s3rvice-token-for-band"}
    # representative gated route, stubbed exactly as test_negotiator_can_use_negotiator_routes does
    monkeypatch.setattr(main.memory, "retain_episode", lambda *a, **k: None)
    r = secured.post("/api/outcome", json={"vendor_id": "v05", "tactic_used": "multi_year", "ask_discount": 0.15,
                                           "final_discount": 0.13, "outcome": "won", "notes": "signed"},
                      headers=hdr)
    assert r.status_code == 200
