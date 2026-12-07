from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.services.calendar_service import build_pickup_ics
from app.services.marketplace import publish_to_marketplace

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
        json={"email": email, "password": "StrongPassword123!", "full_name": "Billing User"},
    )
    res = client.post("/auth/login", json={"email": email, "password": "StrongPassword123!"})
    return res.json()["access_token"]


def test_stripe_checkout_and_webhook_records_financial_entry():
    token = _register_and_login("billing@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    prop = client.post(
        "/properties",
        json={"name": "Billing Estate", "address": "100 Main St"},
        headers=headers,
    ).json()

    checkout = client.post(
        "/billing/checkout-session",
        json={"property_id": prop["id"], "amount_cents": 49900},
        headers=headers,
    )
    assert checkout.status_code == 200
    assert checkout.json()["provider"] == "local_stub"
    assert checkout.json()["amount_cents"] == 49900

    webhook = client.post(
        "/billing/webhook",
        json={
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": "cs_test_123",
                    "amount_total": 49900,
                    "metadata": {"property_id": str(prop["id"])},
                }
            },
        },
    )
    assert webhook.status_code == 200
    assert webhook.json()["received"] is True

    ledger = client.get(f"/properties/{prop['id']}/ledger", headers=headers)
    assert ledger.status_code == 200
    entries = ledger.json()
    assert any(e["entry_type"] == "service_fee" and e["amount"] == 499.0 for e in entries)


def test_marketplace_adapter_and_ical_generation():
    res = publish_to_marketplace(
        platform="ebay",
        listing_id=42,
        title="Vintage Lamp",
        description="Brass desk lamp",
        price=75.0,
    )
    assert res["platform"] == "ebay"
    assert res["external_id"] == "ebay-42"

    ics = build_pickup_ics(
        pickup_id=7,
        property_id=1,
        scheduled_at=datetime(2026, 12, 10, 14, 0, tzinfo=UTC),
        location="100 Main St",
    )
    assert "BEGIN:VCALENDAR" in ics
    assert "UID:pickup-7@movingon.local" in ics
    assert "LOCATION:100 Main St" in ics
