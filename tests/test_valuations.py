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


def test_comparables_valuation_and_approval_safeguards():
    owner_token = _register_and_login("owner@example.com", "Owner")
    stranger_token = _register_and_login("stranger@example.com", "Stranger")

    prop_id = client.post(
        "/properties",
        json={"name": "Oak House", "address": "123 Oak St"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    room_id = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Living Room"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    # Create an uncertain item (confidence < 0.75 -> requires_human_review=True)
    item_id = client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={"name": "Vintage Vase", "confidence_score": 0.60},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    # Add two completed comparable sales
    client.post(
        f"/properties/{prop_id}/items/{item_id}/comparables",
        json={"source": "ebay", "title": "Vintage Vase A", "price": 100.0, "is_completed": True},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    client.post(
        f"/properties/{prop_id}/items/{item_id}/comparables",
        json={"source": "ebay", "title": "Vintage Vase B", "price": 150.0, "is_completed": True},
        headers={"Authorization": f"Bearer {owner_token}"},
    )

    comps = client.get(
        f"/properties/{prop_id}/items/{item_id}/comparables",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert comps.status_code == 200
    assert len(comps.json()) == 2

    # Irreversible disposition is blocked while requires_human_review is True
    blocked = client.post(
        f"/properties/{prop_id}/items/{item_id}/approve",
        json={"disposition": "sell", "approved_price": 125.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert blocked.status_code == 409

    # Clear human review, then approve
    client.patch(
        f"/properties/{prop_id}/items/{item_id}",
        json={"requires_human_review": False},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    approved = client.post(
        f"/properties/{prop_id}/items/{item_id}/approve",
        json={"disposition": "sell", "approved_price": 125.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert approved.status_code == 201
    assert approved.json()["disposition"] == "sell"

    # Stranger is blocked
    stranger_res = client.get(
        f"/properties/{prop_id}/items/{item_id}/comparables",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_res.status_code == 403
