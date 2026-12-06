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


def _register_and_login(email: str, password: str = "StrongPass123!") -> dict[str, str]:
    reg = client.post(
        "/auth/register",
        json={"email": email, "password": password, "full_name": "Test User"},
    )
    assert reg.status_code == 201
    login = client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )
    assert login.status_code == 200
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_e2e_estate_liquidation_lifecycle_and_isolation():
    owner_headers = _register_and_login("owner@movingon.test")
    outsider_headers = _register_and_login("outsider@movingon.test")

    # 1. Create Property & Room
    prop_res = client.post(
        "/properties",
        json={"name": "Oak Street Estate", "address": "123 Oak St"},
        headers=owner_headers,
    )
    assert prop_res.status_code == 201
    property_id = prop_res.json()["id"]

    room_res = client.post(
        f"/properties/{property_id}/rooms",
        json={"name": "Living Room"},
        headers=owner_headers,
    )
    assert room_res.status_code == 201
    room_id = room_res.json()["id"]

    # 2. Verify property-level isolation
    iso_res = client.get(f"/properties/{property_id}", headers=outsider_headers)
    assert iso_res.status_code in (403, 404)

    # 3. Create Inventory Item
    item_res = client.post(
        f"/properties/{property_id}/rooms/{room_id}/items",
        json={
            "name": "Mid-Century Credenza",
            "category": "Furniture",
            "condition": "good",
            "confidence_score": 0.9,
            "estimated_value": 450.0,
        },
        headers=owner_headers,
    )
    assert item_res.status_code == 201
    item_id = item_res.json()["id"]

    # 4. Approve disposition for sale
    approval_res = client.post(
        f"/properties/{property_id}/items/{item_id}/approve",
        json={"disposition": "sell"},
        headers=owner_headers,
    )
    assert approval_res.status_code in (200, 201)

    # 5. Record Financial Entry & fetch Clearance Report
    ledger_res = client.post(
        f"/properties/{property_id}/ledger",
        json={
            "entry_type": "sale_proceeds",
            "amount": 425.0,
            "description": "Sold Mid-Century Credenza",
        },
        headers=owner_headers,
    )
    assert ledger_res.status_code == 201

    report_res = client.get(f"/properties/{property_id}/report", headers=owner_headers)
    assert report_res.status_code == 200
    assert report_res.json()["gross_sales_proceeds"] >= 425.0
