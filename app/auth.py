"""Sign-in for the dashboard: users, sessions, and refresh tokens in Postgres.

- Passwords are hashed with scrypt (stdlib), a per-user random salt, compared in constant time.
- Sessions are random 256-bit tokens in an HttpOnly, SameSite=Strict cookie; only a SHA-256 of the token is stored,
  so a copied database can't be used to log in. Sessions expire (SESSION_HOURS) and sign-out deletes them.
- Failed sign-ins are throttled per username and client IP; unknown users and wrong passwords get the same answer
  and take the same time. Every attempt (success or failure) is also recorded in `login_attempts` for audit.
- API clients use the OAuth2 password flow instead: POST /api/auth/token returns a short-lived JWT (HS256, signed
  with JWT_SECRET, pinned algorithm, issuer/audience/expiry checked, unique jti so it can be revoked).
- Off unless AUTH_ENABLED=1, so local runs and tests are unchanged, and the Postgres pool is never touched when
  auth is off.
- Users carry a `role` (viewer/negotiator/admin); `require_role(*roles)` is the FastAPI dependency route handlers
  use to enforce it. Service clients (the Band agents) authenticate with `Authorization: Bearer <API_SERVICE_TOKEN>`
  instead of a role — they satisfy any check that doesn't require "admin".
"""
import hashlib
import hmac
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

import jwt
import psycopg
from fastapi import Depends, HTTPException, Request

from . import config, db

COOKIE = "precedent_session"
SESSION_HOURS = float(config.env("SESSION_HOURS", "8"))
REFRESH_TOKEN_DAYS = float(config.env("REFRESH_TOKEN_DAYS", "14"))
MAX_FAILS, LOCK_SECONDS = 5, 15 * 60
MIN_PASSWORD = 10
JWT_ALG, JWT_ISS, JWT_AUD = "HS256", "precedent", "precedent-api"
_EPHEMERAL_SECRET = secrets.token_urlsafe(48)  # used only if JWT_SECRET is unset: tokens then die with the process
_SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1, "dklen": 32}
_LOCK = threading.Lock()
_FAILS: dict[tuple[str, str], list[float]] = {}  # (username, ip) -> failure timestamps


def enabled() -> bool:
    return config.env("AUTH_ENABLED", "0").lower() in ("1", "true", "yes")


def cookie_secure() -> bool:
    return config.env("COOKIE_SECURE", "0").lower() in ("1", "true", "yes")  # set to 1 behind HTTPS


# ---- passwords ---------------------------------------------------------------------------------
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return f"scrypt${_SCRYPT['n']}${_SCRYPT['r']}${_SCRYPT['p']}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, dk = stored.split("$")
        got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), dklen=len(dk) // 2)
        return hmac.compare_digest(got.hex(), dk)
    except (ValueError, TypeError):
        return False


_DUMMY = hash_password(secrets.token_hex(16))  # verified against for unknown users, so timing doesn't reveal them


# ---- users -------------------------------------------------------------------------------------
def create_user(username: str, password: str, display_name: str | None = None, role: str = "viewer",
                 created_by: int | None = None) -> None:
    username = username.strip()
    if not (3 <= len(username) <= 40) or not username.replace(".", "").replace("_", "").replace("-", "").isalnum():
        raise ValueError("username must be 3-40 letters, digits, '.', '_' or '-'")
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"password must be at least {MIN_PASSWORD} characters")
    with db.pool().connection() as conn:
        try:
            conn.execute("""INSERT INTO users (username, display_name, pw_hash, role, created_by)
                             VALUES (%s, %s, %s, %s, %s)""",
                         (username, (display_name or username).strip()[:60], hash_password(password), role, created_by))
        except psycopg.errors.UniqueViolation:
            raise ValueError("user already exists") from None


def user_count() -> int:
    with db.pool().connection() as conn:
        return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def _user_row(row) -> dict:
    return {"id": row[0], "username": row[1], "display_name": row[2], "role": row[3],
            "is_active": row[4], "created_at": row[5]}


def list_users() -> list[dict]:
    with db.pool().connection() as conn:
        rows = conn.execute("""SELECT id, username, display_name, role, is_active, created_at
                                FROM users ORDER BY id""").fetchall()
    return [_user_row(r) for r in rows]


def user_by_id(user_id: int) -> dict | None:
    with db.pool().connection() as conn:
        row = conn.execute("""SELECT id, username, display_name, role, is_active, created_at
                               FROM users WHERE id = %s""", (user_id,)).fetchone()
    return _user_row(row) if row else None


def update_user(user_id: int, *, role: str | None = None, is_active: bool | None = None) -> None:
    """Admin edit of another user's role and/or active flag. Deactivating also kills their sessions
    and refresh tokens, so the change takes effect immediately rather than at next expiry."""
    with db.pool().connection() as conn:
        if role is not None:
            conn.execute("UPDATE users SET role = %s WHERE id = %s", (role, user_id))
        if is_active is not None:
            conn.execute("UPDATE users SET is_active = %s WHERE id = %s", (is_active, user_id))
            if is_active is False:
                conn.execute("DELETE FROM sessions WHERE user_id = %s", (user_id,))
                conn.execute("DELETE FROM refresh_tokens WHERE user_id = %s", (user_id,))


def recent_logins(limit: int = 50) -> list[dict]:
    with db.pool().connection() as conn:
        rows = conn.execute("""SELECT username, ip, success, at FROM login_attempts
                                ORDER BY at DESC LIMIT %s""", (limit,)).fetchall()
    return [{"username": r[0], "ip": r[1], "success": r[2], "at": r[3]} for r in rows]


# ---- throttling --------------------------------------------------------------------------------
def _key(username: str, ip: str) -> tuple[str, str]:
    return username.strip().lower(), ip or "?"


def locked_for(username: str, ip: str) -> int:
    """Seconds until this username+IP may try again (0 if not locked)."""
    now = time.time()
    with _LOCK:
        fails = [t for t in _FAILS.get(_key(username, ip), []) if now - t < LOCK_SECONDS]
        _FAILS[_key(username, ip)] = fails
        return int(LOCK_SECONDS - (now - fails[0])) + 1 if len(fails) >= MAX_FAILS else 0


def _record_fail(username: str, ip: str) -> None:
    with _LOCK:
        _FAILS.setdefault(_key(username, ip), []).append(time.time())


def _clear_fails(username: str, ip: str) -> None:
    with _LOCK:
        _FAILS.pop(_key(username, ip), None)


# ---- sessions ----------------------------------------------------------------------------------
def _h(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def authenticate(username: str, password: str, ip: str) -> tuple[int, dict] | None:
    """Checks the password, recording failures for lockout and every attempt in login_attempts. Returns
    (user id, user) or None. Callers check locked_for() first."""
    username = username.strip()
    with db.pool().connection() as conn:
        row = conn.execute("""SELECT id, username, display_name, pw_hash, role FROM users
                               WHERE username = %s AND is_active = TRUE""", (username,)).fetchone()
        ok = verify_password(password, row[3] if row else _DUMMY) and row is not None
        conn.execute("INSERT INTO login_attempts (username, ip, success) VALUES (%s, %s, %s)", (username, ip, ok))
    if not ok:
        _record_fail(username, ip)
        return None
    _clear_fails(username, ip)
    return row[0], {"id": row[0], "username": row[1], "display_name": row[2], "role": row[4]}


def login(username: str, password: str, ip: str) -> tuple[str, dict] | None:
    """Browser sign-in: returns (session token for the cookie, user) or None."""
    got = authenticate(username, password, ip)
    if not got:
        return None
    uid, user = got
    token, now = secrets.token_urlsafe(32), datetime.now(timezone.utc)
    with db.pool().connection() as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at < %s", (now,))
        conn.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, %s)",
                     (_h(token), uid, now + timedelta(hours=SESSION_HOURS)))
    return token, user


def user_for(token: str | None) -> dict | None:
    if not token:
        return None
    with db.pool().connection() as conn:
        row = conn.execute("""SELECT u.id, u.username, u.display_name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
                               WHERE s.token_hash = %s AND s.expires_at > %s AND u.is_active = TRUE""",
                           (_h(token), datetime.now(timezone.utc))).fetchone()
    return {"id": row[0], "username": row[1], "display_name": row[2], "role": row[3]} if row else None


def logout(token: str | None) -> None:
    if token:
        with db.pool().connection() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = %s", (_h(token),))


def service_ok(authorization: str | None) -> bool:
    expected = config.env("API_SERVICE_TOKEN")
    if not expected or not authorization or not authorization.startswith("Bearer "):
        return False
    return hmac.compare_digest(authorization[7:].encode(), expected.encode())


def require_role(*roles: str):
    """FastAPI dependency: 403s unless the caller's role is in `roles`. A no-op when auth is off, except for an
    admin-only route: that 404s instead (hidden, DB untouched) so a disabled-auth deployment can't be used to
    mint a persistent admin account that outlives AUTH_ENABLED being turned back on. The service token satisfies
    any check that doesn't require "admin" — it has no accountable human identity."""
    def check(request: Request) -> None:
        if not enabled():
            if set(roles) == {"admin"}:
                raise HTTPException(404)
            return
        if getattr(request.state, "is_service", False) and set(roles) != {"admin"}:
            return
        user = request.state.user
        if not user or user["role"] not in roles:
            raise HTTPException(403, "Your role doesn't allow this.")
    return Depends(check)


# ---- OAuth2 bearer tokens (JWT) ------------------------------------------------------------------
def jwt_minutes() -> int:
    return int(config.env("JWT_MINUTES", "30"))


def _secret() -> str:
    s = config.env("JWT_SECRET")
    if s and len(s) < 32:
        raise RuntimeError("JWT_SECRET must be at least 32 characters")
    return s or _EPHEMERAL_SECRET


def issue_jwt(user: dict) -> tuple[str, int]:
    """Signed access token for `user`; returns (token, lifetime in seconds)."""
    now, ttl = int(time.time()), jwt_minutes() * 60
    claims = {"sub": user["username"], "name": user["display_name"], "iss": JWT_ISS, "aud": JWT_AUD,
              "iat": now, "nbf": now, "exp": now + ttl, "jti": secrets.token_urlsafe(16)}
    return jwt.encode(claims, _secret(), algorithm=JWT_ALG), ttl


def _claims(token: str) -> dict | None:
    try:  # algorithm pinned, so "alg: none" or a swapped algorithm is rejected
        return jwt.decode(token, _secret(), algorithms=[JWT_ALG], audience=JWT_AUD, issuer=JWT_ISS,
                          options={"require": ["exp", "iat", "nbf", "sub", "jti", "aud", "iss"]})
    except jwt.PyJWTError:
        return None


def user_for_jwt(token: str | None) -> dict | None:
    """The user a bearer token belongs to, if it is valid, unrevoked, and the user still exists and is active."""
    c_ = _claims(token) if token else None
    if not c_:
        return None
    with db.pool().connection() as conn:
        if conn.execute("SELECT 1 FROM revoked_jwts WHERE jti = %s", (c_["jti"],)).fetchone():
            return None
        row = conn.execute("""SELECT id, username, display_name, role FROM users
                               WHERE username = %s AND is_active = TRUE""", (c_["sub"],)).fetchone()
    return {"id": row[0], "username": row[1], "display_name": row[2], "role": row[3]} if row else None


def revoke_jwt(token: str | None) -> bool:
    c_ = _claims(token) if token else None
    if not c_:
        return False
    with db.pool().connection() as conn:
        conn.execute("DELETE FROM revoked_jwts WHERE expires_at < %s", (datetime.now(timezone.utc),))
        conn.execute("INSERT INTO revoked_jwts (jti, expires_at) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                     (c_["jti"], datetime.fromtimestamp(c_["exp"], tz=timezone.utc)))
    return True


def bearer(authorization: str | None) -> str | None:
    return authorization[7:].strip() if authorization and authorization[:7].lower() == "bearer " else None


# ---- refresh tokens ------------------------------------------------------------------------------
def issue_refresh_token(user_id: int) -> str:
    """New random refresh token for `user_id`; only its hash is stored."""
    token, now = secrets.token_urlsafe(32), datetime.now(timezone.utc)
    with db.pool().connection() as conn:
        conn.execute("INSERT INTO refresh_tokens (token_hash, user_id, expires_at) VALUES (%s, %s, %s)",
                     (_h(token), user_id, now + timedelta(days=REFRESH_TOKEN_DAYS)))
    return token


def revoke_refresh_token(token: str) -> None:
    """Revokes a single refresh token by its own value (used on logout), leaving any other device's
    refresh token for the same user untouched."""
    with db.pool().connection() as conn:
        conn.execute("UPDATE refresh_tokens SET revoked_at = %s WHERE token_hash = %s AND revoked_at IS NULL",
                     (datetime.now(timezone.utc), _h(token)))


def revoke_all_refresh_tokens(user_id: int) -> None:
    """Kills every refresh token belonging to `user_id` (used on reuse detection)."""
    with db.pool().connection() as conn:
        conn.execute("UPDATE refresh_tokens SET revoked_at = %s WHERE user_id = %s AND revoked_at IS NULL",
                     (datetime.now(timezone.utc), user_id))


def rotate_refresh_token(token: str) -> tuple[str, dict] | None:
    """Looks up `token` by hash, rotates it to a new token, and returns (new token, user). Reuse of an
    already-rotated token revokes the whole chain for that user and returns None, as does an unknown,
    expired, or otherwise-revoked (but not yet reused) token."""
    now = datetime.now(timezone.utc)
    with db.pool().connection() as conn:
        row = conn.execute("""SELECT user_id, expires_at, revoked_at FROM refresh_tokens
                               WHERE token_hash = %s""", (_h(token),)).fetchone()
        if not row:
            return None
        user_id, expires_at, revoked_at = row
        if revoked_at is not None:
            revoke_all_refresh_tokens(user_id)
            return None
        if expires_at < now:
            return None
        new_token = secrets.token_urlsafe(32)
        conn.execute("UPDATE refresh_tokens SET revoked_at = %s, replaced_by = %s WHERE token_hash = %s",
                     (now, _h(new_token), _h(token)))
        conn.execute("INSERT INTO refresh_tokens (token_hash, user_id, expires_at) VALUES (%s, %s, %s)",
                     (_h(new_token), user_id, now + timedelta(days=REFRESH_TOKEN_DAYS)))
        user = conn.execute("SELECT id, username, display_name, role FROM users WHERE id = %s AND is_active = TRUE",
                            (user_id,)).fetchone()
    if not user:
        return None
    return new_token, {"id": user[0], "username": user[1], "display_name": user[2], "role": user[3]}
