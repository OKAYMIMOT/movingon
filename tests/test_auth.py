from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app

engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


def setup_function():
    Base.metadata.create_all(bind=engine)
    app.dependency_overrides[get_db] = override_get_db


def teardown_function():
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


client = TestClient(app)


def test_register_and_login_flow():
    reg = client.post(
        "/auth/register",
        json={
            "email": "family@example.com",
            "full_name": "Jane Doe",
            "password": "strong-password-123",
            "role": "owner",
        },
    )
    assert reg.status_code == 201
    user = reg.json()
    assert user["email"] == "family@example.com"
    assert user["role"] == "owner"

    dup = client.post(
        "/auth/register",
        json={
            "email": "family@example.com",
            "full_name": "Jane Doe",
            "password": "strong-password-123",
        },
    )
    assert dup.status_code == 409

    login = client.post(
        "/auth/login",
        json={"email": "family@example.com", "password": "strong-password-123"},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]

    me = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "family@example.com"


def test_invalid_login_and_missing_token():
    bad_login = client.post(
        "/auth/login",
        json={"email": "nobody@example.com", "password": "wrong"},
    )
    assert bad_login.status_code == 401

    unauth = client.get("/auth/me")
    assert unauth.status_code == 401


def test_role_based_access_control():
    client.post(
        "/auth/register",
        json={
            "email": "member@example.com",
            "full_name": "Family Member",
            "password": "password-123",
            "role": "family_member",
        },
    )
    member_token = client.post(
        "/auth/login",
        json={"email": "member@example.com", "password": "password-123"},
    ).json()["access_token"]

    forbidden = client.get(
        "/auth/admin-check",
        headers={"Authorization": f"Bearer {member_token}"},
    )
    assert forbidden.status_code == 403

    reg_resp = client.post(
        "/auth/register",
        json={
            "email": "admin@example.com",
            "full_name": "Admin User",
            "password": "password-123",
            "role": "admin",
        },
    )
    assert reg_resp.status_code == 201
    assert reg_resp.json()["role"] == "owner"
    from app.models import User, UserRole
    with TestingSessionLocal() as db:
        user = db.query(User).filter(User.email == "admin@example.com").first()
        user.role = UserRole.ADMIN
        db.commit()
    admin_token = client.post(
        "/auth/login",
        json={"email": "admin@example.com", "password": "password-123"},
    ).json()["access_token"]

    allowed = client.get(
        "/auth/admin-check",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert allowed.status_code == 200
    assert allowed.json()["status"] == "ok"


def test_register_validation_rate_limit_and_turnstile(monkeypatch):
    from app.config import settings
    from app.routers import auth as auth_router

    auth_router.reset_register_rate_limit()

    # Invalid email rejected
    bad_email = client.post(
        "/auth/register",
        json={"email": "not-an-email", "full_name": "Bad", "password": "password-123"},
    )
    assert bad_email.status_code == 400

    # Short password rejected
    short_pw = client.post(
        "/auth/register",
        json={"email": "short@example.com", "full_name": "Short", "password": "123"},
    )
    assert short_pw.status_code == 400

    # Email normalized to lowercase on register & login
    ok = client.post(
        "/auth/register",
        json={"email": "  MixedCase@Example.COM ", "full_name": "Mixed", "password": "password-123"},
    )
    assert ok.status_code == 201
    assert ok.json()["email"] == "mixedcase@example.com"

    # Rate limit enforced per IP
    monkeypatch.setattr(settings, "register_rate_limit_per_hour", 2)
    headers = {"x-forwarded-for": "203.0.113.42"}
    assert client.post(
        "/auth/register",
        headers=headers,
        json={"email": "rl1@example.com", "full_name": "RL1", "password": "password-123"},
    ).status_code == 201
    assert client.post(
        "/auth/register",
        headers=headers,
        json={"email": "rl2@example.com", "full_name": "RL2", "password": "password-123"},
    ).status_code == 201
    blocked = client.post(
        "/auth/register",
        headers=headers,
        json={"email": "rl3@example.com", "full_name": "RL3", "password": "password-123"},
    )
    assert blocked.status_code == 429

    # Turnstile enforced when secret key is configured
    auth_router.reset_register_rate_limit()
    monkeypatch.setattr(settings, "turnstile_secret_key", "test-turnstile-secret")
    missing_ts = client.post(
        "/auth/register",
        json={"email": "bot@example.com", "full_name": "Bot", "password": "password-123"},
    )
    assert missing_ts.status_code == 400
    monkeypatch.setattr(auth_router, "_verify_turnstile_token", lambda token, ip: token == "valid-token")
    valid_ts = client.post(
        "/auth/register",
        json={
            "email": "human@example.com",
            "full_name": "Human",
            "password": "password-123",
            "turnstile_token": "valid-token",
        },
    )
    assert valid_ts.status_code == 201
    auth_router.reset_register_rate_limit()
