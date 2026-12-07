from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.routers import listings as listings_router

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


def test_marketplace_listing_safeguards_and_publish(monkeypatch):
    monkeypatch.setattr(
        listings_router.publish_listing_to_marketplace,
        "delay",
        lambda *_args, **_kwargs: None,
    )
    owner_token = _register_and_login("owner@example.com", "Owner")
    stranger_token = _register_and_login("stranger@example.com", "Stranger")

    prop_id = client.post(
        "/properties",
        json={"name": "Oak House", "address": "123 Oak St"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    room_id = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Dining Room"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    item_id = client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={"name": "Oak Dining Table", "confidence_score": 0.95, "estimated_value": 400.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    # Blocked before family approval for sale
    blocked = client.post(
        f"/properties/{prop_id}/items/{item_id}/listings",
        json={
            "platform": "facebook_marketplace",
            "title": "Solid Oak Dining Table",
            "description": "Great condition",
            "price": 400.0,
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert blocked.status_code == 409

    # Approve for sale
    client.post(
        f"/properties/{prop_id}/items/{item_id}/approve",
        json={"disposition": "sell", "approved_price": 400.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )

    # Create draft listing
    created = client.post(
        f"/properties/{prop_id}/items/{item_id}/listings",
        json={
            "platform": "facebook_marketplace",
            "title": "Solid Oak Dining Table",
            "description": "Great condition",
            "price": 400.0,
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert created.status_code == 201
    listing_id = created.json()["id"]
    assert created.json()["status"] == "draft"

    # Publish listing
    published = client.post(
        f"/properties/{prop_id}/listings/{listing_id}/publish",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert published.status_code == 200
    assert published.json()["status"] == "published"

    # List published listings
    listed = client.get(
        f"/properties/{prop_id}/listings?status=published",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    # Stranger is blocked
    stranger_res = client.get(
        f"/properties/{prop_id}/listings",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_res.status_code == 403
