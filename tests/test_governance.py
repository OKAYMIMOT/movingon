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
    app.dependency_overrides[get_db] = override_get_db
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


client = TestClient(app)


def _register_and_login(email: str) -> str:
    client.post(
        "/auth/register",
        json={"email": email, "password": "StrongPassword123!", "full_name": "Gov User"},
    )
    res = client.post("/auth/login", json={"email": email, "password": "StrongPassword123!"})
    return res.json()["access_token"]


def test_authority_verification_and_retention_purge():
    token = _register_and_login("executor@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    prop = client.post(
        "/properties",
        json={"name": "Gov Estate", "address": "200 Oak Ave"},
        headers=headers,
    ).json()

    verify = client.post(
        f"/properties/{prop['id']}/authority/verify",
        json={
            "authority_type": "executor",
            "document_reference": "PROBATE-2026-001",
            "attested_by_name": "Jane Doe",
        },
        headers=headers,
    )
    assert verify.status_code == 200
    assert verify.json()["verified"] is True
    assert verify.json()["authority_type"] == "executor"

    purge = client.post(f"/properties/{prop['id']}/retention/purge", headers=headers)
    assert purge.status_code == 200
    assert purge.json()["status"] == "purged"
