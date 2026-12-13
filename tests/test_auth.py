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
