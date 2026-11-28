import pytest
from fastapi.testclient import TestClient

from app import auth, main

PW = "correct horse battery"


@pytest.fixture
def secured(api, monkeypatch):
    monkeypatch.setenv("AUTH_ENABLED", "1")
    auth.create_user("ranjith", PW, "Ranjith Kumar G", role="negotiator")
    api.post("/api/auth/login", json={"username": "ranjith", "password": PW})
    return api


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


def test_admin_route_404s_when_auth_is_off(api):
    """AUTH_ENABLED unset: an admin-only route must look like it doesn't exist, not silently allow the
    call through — otherwise an anonymous caller could mint a persistent admin account that survives
    once auth is turned back on."""
    r = api.post("/api/admin/users", json={"username": "sneaky", "password": PW, "role": "admin"})
    assert r.status_code == 404
    assert auth.list_users() == []
