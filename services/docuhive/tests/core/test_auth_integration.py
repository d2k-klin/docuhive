"""Real storage tests for session lifecycle, scoped tokens and visibility SQL."""

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from docuhive.api.app import create_app
from docuhive.auth import create_user, token_hash, visible_docs, visible_docs_incl_trash
from docuhive.auth.rate_limit import LoginLimiter
from docuhive.contracts import CurrentUser
from docuhive.db import session
from docuhive.db.models import ApiToken, AuthSession, Document
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text

pytestmark = pytest.mark.integration
CSRF = {"X-DocuHive-CSRF": "1"}
PASSWORD = "a synthetic strong password"


@pytest.fixture
def client(postgres, monkeypatch):
    monkeypatch.setattr("docuhive.api.app.start_intelligence", lambda: None)
    monkeypatch.setattr("docuhive.api.auth.limiter", LoginLimiter())
    create_user("owner", PASSWORD, admin=True)
    create_user("other", PASSWORD)
    with TestClient(create_app(), base_url="https://testserver") as client:
        yield client


def login(client, username="owner"):
    response = client.post(
        "/api/auth/login", json={"username": username, "password": PASSWORD}, headers=CSRF
    )
    assert response.status_code == 204
    return client.cookies["dh_session"]


def test_login_csrf_cookie_hash_slide_and_logout(client):
    assert (
        client.post("/api/auth/login", json={"username": "owner", "password": PASSWORD}).status_code
        == 403
    )
    raw = login(client)
    with session() as db:
        row = db.get(AuthSession, token_hash(raw))
        assert row and row.token_hash != raw
        row.expires_at = datetime.now(UTC) + timedelta(days=1)
    assert client.get("/api/auth/me").json()["username"] == "owner"
    with session() as db:
        assert db.get(AuthSession, token_hash(raw)).expires_at > datetime.now(UTC) + timedelta(
            days=29
        )
    # An old session is renewed only up to 90 days after sign-in.
    with session() as db:
        row = db.get(AuthSession, token_hash(raw))
        row.created_at = datetime.now(UTC) - timedelta(days=85)
        row.expires_at = datetime.now(UTC) + timedelta(days=1)
    assert client.get("/api/auth/me").status_code == 200
    with session() as db:
        assert db.get(AuthSession, token_hash(raw)).expires_at < datetime.now(UTC) + timedelta(
            days=6
        )
    assert client.post("/api/auth/logout", headers=CSRF).status_code == 204
    assert client.get("/api/auth/me").status_code == 401
    assert login(client) != raw


def test_request_during_logout_observes_the_revocation(client):
    """Hold logout open until a concurrent request is waiting for its session row."""
    key = token_hash(login(client))
    with ThreadPoolExecutor(max_workers=1) as pool:
        with session() as db:
            db.execute(delete(AuthSession).where(AuthSession.token_hash == key))
            response = pool.submit(client.get, "/api/auth/me")
            blocked = text(
                "SELECT EXISTS (SELECT FROM pg_locks "
                "WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))"
            )
            deadline = time.monotonic() + 10
            while not db.scalar(blocked):
                assert time.monotonic() < deadline, "Request did not wait for logout"
                time.sleep(0.02)
        assert response.result(timeout=10).status_code == 401


def test_login_failure_rate_limit_and_expiry(client):
    for _ in range(5):
        assert (
            client.post(
                "/api/auth/login", json={"username": "owner", "password": "incorrect"}, headers=CSRF
            ).status_code
            == 401
        )
    assert (
        client.post(
            "/api/auth/login", json={"username": "owner", "password": PASSWORD}, headers=CSRF
        ).status_code
        == 429
    )
    raw = login(client, "other")
    with session() as db:
        db.get(AuthSession, token_hash(raw)).expires_at = datetime.now(UTC) - timedelta(seconds=1)
    assert client.get("/api/auth/me").status_code == 401


def test_personal_tokens_scopes_revocation_and_user_boundaries(client):
    login(client)
    created = client.post(
        "/api/tokens", json={"name": "scanner", "scopes": ["upload"]}, headers=CSRF
    )
    assert created.status_code == 201
    data = created.json()
    assert data["token"].startswith(f"dh_{data['prefix']}_")
    with session() as db:
        assert db.get(ApiToken, data["id"]).token_hash == token_hash(data["token"])
    assert "token" not in client.get("/api/tokens").json()["items"][0]
    bearer = {"Authorization": f"Bearer {data['token']}"}
    # No CSRF is needed for a valid bearer, but its upload scope cannot read user data.
    assert client.get("/api/auth/me", headers=bearer).status_code == 403
    assert client.get("/api/system/jobs", headers=bearer).status_code == 403
    login(client, "other")
    assert client.delete(f"/api/tokens/{data['id']}", headers=CSRF).status_code == 404
    assert (
        client.post(
            "/api/tokens", json={"name": "escalation", "scopes": ["admin"]}, headers=CSRF
        ).status_code
        == 403
    )
    login(client)
    assert client.delete(f"/api/tokens/{data['id']}", headers=CSRF).status_code == 204
    assert client.get("/api/auth/me", headers=bearer).status_code == 401


def test_calendar_token_opens_only_the_feed(client):
    login(client)
    token = client.post(
        "/api/tokens", json={"name": "phone calendar", "scopes": ["calendar"]}, headers=CSRF
    ).json()["token"]
    bearer = {"Authorization": f"Bearer {token}"}
    # Its URL is stored, and maybe logged, by calendar services: it must read nothing else.
    for path in ("/api/auth/me", "/api/documents", "/api/search?q=x", "/api/tokens"):
        assert client.get(path, headers=bearer).status_code == 403, path
    assert client.get(f"/api/reminders.ics?token={token}").status_code == 200
    for scopes in (["calendar", "read"], ["calendar", "admin"]):
        mixed = client.post("/api/tokens", json={"name": "mixed", "scopes": scopes}, headers=CSRF)
        assert mixed.status_code == 422, scopes


def test_the_last_administrator_cannot_be_demoted_or_disabled(client):
    login(client)
    owner_id = client.get("/api/auth/me").json()["id"]
    for change in ({"role": "member"}, {"disabled": True}):
        refused = client.patch(f"/api/users/{owner_id}", json=change, headers=CSRF)
        assert refused.status_code == 409, change
    second = client.post(
        "/api/users",
        json={"username": "second", "password": PASSWORD, "role": "admin"},
        headers=CSRF,
    ).json()["id"]
    assert (
        client.patch(f"/api/users/{owner_id}", json={"role": "member"}, headers=CSRF).status_code
        == 204
    )
    login(client, "second")
    assert (
        client.patch(f"/api/users/{second}", json={"disabled": True}, headers=CSRF).status_code
        == 409
    )


def test_admin_users_and_password_revokes_old_credentials(client):
    login(client)
    response = client.post(
        "/api/users", json={"username": "third", "password": PASSWORD}, headers=CSRF
    )
    assert response.status_code == 201
    third_id = response.json()["id"]
    assert (
        client.patch(f"/api/users/{third_id}", json={"disabled": True}, headers=CSRF).status_code
        == 204
    )
    assert (
        client.post(
            "/api/auth/login", json={"username": "third", "password": PASSWORD}, headers=CSRF
        ).status_code
        == 401
    )
    assert client.get("/api/users?limit=1").json()["next_cursor"]
    login(client, "other")
    assert client.get("/api/users").status_code == 403
    assert (
        client.post(
            "/api/auth/password",
            json={"current_password": PASSWORD, "new_password": "a different synthetic password"},
            headers=CSRF,
        ).status_code
        == 204
    )
    assert client.get("/api/auth/me").status_code == 401


@pytest.mark.parametrize("role", ["admin", "member", "bookkeeper"])
@pytest.mark.parametrize("shared", [False, True])
@pytest.mark.parametrize("trashed", [False, True])
def test_visibility_matrix(postgres, role, shared, trashed):
    owner_id = create_user("owner", PASSWORD)
    other_id = create_user("other", PASSWORD, role=role)
    with session() as db:
        db.add(
            Document(
                id="synthetic",
                owner_id=owner_id,
                shared=shared,
                status="stored",
                sha256="a" * 64,
                mime="application/pdf",
                deleted_at=datetime.now(UTC) if trashed else None,
            )
        )
    for user_id, expected in ((owner_id, not trashed), (other_id, shared and not trashed)):
        user = CurrentUser(id=user_id, username="test", role=role)
        with session() as db:
            assert bool(db.scalar(select(Document.id).where(visible_docs(user)))) is expected
            assert bool(db.scalar(select(Document.id).where(visible_docs_incl_trash(user)))) is (
                user_id == owner_id or shared
            )


def test_a_bookkeeper_sees_exactly_the_assigned_categories(postgres):
    from docuhive.config import set_setting

    owner_id = create_user("owner", PASSWORD)
    keeper = CurrentUser(
        id=create_user("keeper", PASSWORD, role="bookkeeper"), username="k", role="bookkeeper"
    )
    member = CurrentUser(id=create_user("member", PASSWORD), username="m", role="member")
    with session() as db:
        for doc_id, category in (("tax", "finance/tax"), ("bank", "finance"), ("health", "health")):
            db.add(
                Document(
                    id=doc_id,
                    owner_id=owner_id,
                    shared=False,
                    status="stored",
                    sha256=doc_id.ljust(64, "0"),
                    mime="application/pdf",
                    category=category,
                )
            )

    def seen(user):
        with session() as db:
            return sorted(db.scalars(select(Document.id).where(visible_docs(user))))

    assert seen(keeper) == [] == seen(member)  # off until an administrator assigns categories
    set_setting("roles.bookkeeper.categories", ["finance"])
    assert seen(keeper) == ["bank", "tax"]  # a category includes its subcategories
    assert seen(member) == []


def test_optional_second_factor(client):
    import base64
    import secrets

    from cryptography.hazmat.primitives.hashes import SHA1
    from cryptography.hazmat.primitives.twofactor.totp import TOTP
    from docuhive.config.settings import get_settings
    from docuhive.db.models import User
    from pydantic import SecretStr

    path = "/api/auth/2fa"
    creds = {"password": PASSWORD}
    login_body = {**creds, "username": "owner"}
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(get_settings(), "secret_key", SecretStr(secrets.token_hex(32)))
        login(client)
        assert not client.get(path).json()["enabled"]
        assert client.post(path + "/setup", json=creds).status_code == 403
        setup = client.post(path + "/setup", json=creds, headers=CSRF)
        assert "no-store" in setup.headers["cache-control"]
        secret = setup.json()["secret"]
        codes = setup.json()["recovery_codes"]
        assert len(set(codes)) == 8 and setup.json()["qr"].startswith("data:image/png")
        assert not client.get(path).json()["enabled"]
        otp = TOTP(base64.b32decode(secret), 6, SHA1(), 30)
        current = int(time.time())
        code = otp.generate(current).decode()
        assert (
            client.post(
                path + "/enable", json={**creds, "code": codes[0]}, headers=CSRF
            ).status_code
            == 401
        )
        assert (
            client.post(path + "/enable", json={**creds, "code": code}, headers=CSRF).status_code
            == 204
        )
        with session() as db:
            row = db.scalar(select(User).where(User.username == "owner"))
            assert secret not in row.totp and codes[0] not in row.totp and not row.totp_setup
        client.post("/api/auth/logout", headers=CSRF)

        def attempt(**kwargs):
            return client.post("/api/auth/login", json={**login_body, **kwargs}, headers=CSRF)

        assert attempt().json()["error"]["code"] == "factor_required"
        assert attempt(code=code).status_code == 401
        assert client.get("/api/auth/me").status_code == 401
        assert attempt(code=otp.generate(current + 30).decode()).status_code == 204
        assert attempt(code=codes[0]).status_code == 204
        assert attempt(code=codes[0]).status_code == 401
        assert client.get(path).json()["remaining"] == 7
        assert (
            client.post(
                path + "/disable", json={**creds, "code": codes[1]}, headers=CSRF
            ).status_code
            == 204
        )
        assert not client.get(path).json()["enabled"]
        login(client)
