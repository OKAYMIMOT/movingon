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


def test_financial_ledger_and_clearance_report():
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

    item_id = client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={"name": "Sofa", "confidence_score": 0.95, "estimated_value": 600.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    client.patch(
        f"/properties/{prop_id}/items/{item_id}",
        json={"requires_human_review": False},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    client.post(
        f"/properties/{prop_id}/items/{item_id}/approve",
        json={"disposition": "sell", "approved_price": 600.0},
        headers={"Authorization": f"Bearer {owner_token}"},
    )

    # Record sale proceeds, flat-rate service fee, and removal expense
    client.post(
        f"/properties/{prop_id}/ledger",
        json={"entry_type": "sale_proceeds", "amount": 600.0, "description": "Sold Sofa"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    client.post(
        f"/properties/{prop_id}/ledger",
        json={"entry_type": "service_fee", "amount": 150.0, "description": "Flat-rate fee"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    client.post(
        f"/properties/{prop_id}/ledger",
        json={"entry_type": "removal_expense", "amount": 100.0, "description": "Junk haul"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )

    report = client.get(
        f"/properties/{prop_id}/report",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert report.status_code == 200
    data = report.json()
    assert data["total_items"] == 1
    assert data["items_by_disposition"] == {"sell": 1}
    assert data["gross_sales_proceeds"] == 600.0
    assert data["service_fees"] == 150.0
    assert data["removal_expenses"] == 100.0
    assert data["net_proceeds"] == 350.0
    assert data["clearance_complete"] is True

    # Stranger blocked
    stranger_res = client.get(
        f"/properties/{prop_id}/report",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_res.status_code == 403
