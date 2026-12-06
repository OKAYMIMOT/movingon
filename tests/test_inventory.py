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


def _register_and_login(email: str, full_name: str) -> str:
    client.post(
        "/auth/register",
        json={"email": email, "full_name": full_name, "password": "password-123"},
    )
    res = client.post("/auth/login", json={"email": email, "password": "password-123"})
    return res.json()["access_token"]


def test_inventory_creation_human_review_and_isolation():
    owner_token = _register_and_login("owner@example.com", "Owner")
    stranger_token = _register_and_login("stranger@example.com", "Stranger")

    prop_id = client.post(
        "/properties",
        json={"name": "Oak House", "address": "123 Oak St"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    room_id = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Study"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    # High-confidence, low-value item -> no human review required
    lamp = client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={
            "name": "Desk Lamp",
            "category": "Lighting",
            "brand": "Artemide",
            "condition": "good",
            "confidence_score": 0.92,
            "estimated_value": 85.0,
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert lamp.status_code == 201
    assert lamp.json()["requires_human_review"] is False

    # High-value item -> flagged for human review
    clock = client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={
            "name": "Grandfather Clock",
            "category": "Antiques",
            "condition": "good",
            "confidence_score": 0.88,
            "estimated_value": 1200.0,
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert clock.status_code == 201
    clock_id = clock.json()["id"]
    assert clock.json()["requires_human_review"] is True

    # Filter items needing human review
    review_list = client.get(
        f"/properties/{prop_id}/items?requires_human_review=true",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert review_list.status_code == 200
    assert len(review_list.json()) == 1
    assert review_list.json()[0]["id"] == clock_id

    # Mark reviewed
    patched = client.patch(
        f"/properties/{prop_id}/items/{clock_id}",
        json={"requires_human_review": False, "estimated_value": 1350.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert patched.status_code == 200
    assert patched.json()["requires_human_review"] is False
    assert patched.json()["estimated_value"] == 1350.0

    # Stranger is blocked
    stranger_res = client.get(
        f"/properties/{prop_id}/items",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_res.status_code == 403
