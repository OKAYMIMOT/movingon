from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.services.listing_copy import draft_listing_copy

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
        json={"email": email, "password": "StrongPassword123!", "full_name": "Workflow User"},
    )
    res = client.post("/auth/login", json={"email": email, "password": "StrongPassword123!"})
    return res.json()["access_token"]


def test_bulk_approve_and_room_progress():
    token = _register_and_login("workflow@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    prop = client.post(
        "/properties",
        json={"name": "Workflow Estate", "address": "300 Pine St"},
        headers=headers,
    ).json()
    room = client.post(
        f"/properties/{prop['id']}/rooms",
        json={"name": "Living Room"},
        headers=headers,
    ).json()

    # High-confidence item (< $500) -> should be bulk-approved
    r1 = client.post(
        f"/properties/{prop['id']}/rooms/{room['id']}/items",
        json={
            "name": "Oak Side Table",
            "category": "furniture",
            "condition": "good",
            "confidence_score": 0.92,
            "estimated_value": 120.0,
        },
        headers=headers,
    )
    assert r1.status_code in (200, 201), r1.text
    # Low-confidence item -> should be skipped for human review
    r2 = client.post(
        f"/properties/{prop['id']}/rooms/{room['id']}/items",
        json={
            "name": "Mystery Painting",
            "category": "decor",
            "condition": "good",
            "confidence_score": 0.45,
            "estimated_value": 200.0,
        },
        headers=headers,
    )
    assert r2.status_code in (200, 201), r2.text

    bulk = client.post(
        f"/properties/{prop['id']}/items/bulk-approve",
        json={"disposition": "sell"},
        headers=headers,
    )
    assert bulk.status_code == 200
    assert bulk.json()["approved_count"] == 1
    assert bulk.json()["skipped_review_count"] == 1

    progress = client.get(f"/properties/{prop['id']}/progress", headers=headers)
    assert progress.status_code == 200
    data = progress.json()
    assert data["total_rooms"] == 1
    assert data["total_items"] == 2
    assert data["rooms"][0]["approved_items"] == 1
    assert data["rooms"][0]["needs_review_items"] == 1


def test_draft_listing_copy():
    draft = draft_listing_copy(
        name="Credenza",
        category="furniture",
        brand="Lane",
        model_number="1088-02",
        condition="good",
        estimated_value=400.0,
        comparable_median=475.0,
    )
    assert draft["title"] == "Lane 1088-02 Credenza"
    assert draft["suggested_price"] == 475.0
    assert "Lane 1088-02" in draft["description"]
