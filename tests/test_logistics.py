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


def test_inquiries_pickups_and_provider_bookings():
    owner_token = _register_and_login("owner@example.com", "Owner")
    stranger_token = _register_and_login("stranger@example.com", "Stranger")

    prop_id = client.post(
        "/properties",
        json={"name": "Oak House", "address": "123 Oak St"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    room_id = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Garage"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    item_id = client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={"name": "Tool Chest", "confidence_score": 0.95, "estimated_value": 250.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    client.post(
        f"/properties/{prop_id}/items/{item_id}/approve",
        json={"disposition": "sell", "approved_price": 250.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )

    listing_id = client.post(
        f"/properties/{prop_id}/items/{item_id}/listings",
        json={
            "platform": "craigslist",
            "title": "Craftsman Tool Chest",
            "description": "Clean",
            "price": 250.0,
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    # Buyer inquiry
    inq = client.post(
        f"/properties/{prop_id}/listings/{listing_id}/inquiries",
        json={
            "buyer_name": "Bob Smith",
            "buyer_contact": "bob@example.com",
            "message": "Is this still available?",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert inq.status_code == 201

    # Schedule pickup
    pickup = client.post(
        f"/properties/{prop_id}/listings/{listing_id}/pickups",
        json={"buyer_name": "Bob Smith", "scheduled_at": "2026-12-10T14:00:00Z"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert pickup.status_code == 201

    # Provider directory & booking
    provider_id = client.post(
        "/providers",
        json={"name": "CleanSweep Junk", "service_type": "junk_removal", "service_area": "Metro"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    booking = client.post(
        f"/properties/{prop_id}/bookings",
        json={"provider_id": provider_id, "service_type": "junk_removal", "quoted_amount": 350.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert booking.status_code == 201
    assert booking.json()["quoted_amount"] == 350.0

    # Stranger blocked
    stranger_res = client.get(
        f"/properties/{prop_id}/bookings",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_res.status_code == 403
