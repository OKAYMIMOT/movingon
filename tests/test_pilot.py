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


def test_pilot_metrics_endpoint():
    client.post(
        "/auth/register",
        json={
            "email": "pilot@movingon.test",
            "password": "StrongPass123!",
            "full_name": "Pilot User",
        },
    )
    token = client.post(
        "/auth/login",
        json={"email": "pilot@movingon.test", "password": "StrongPass123!"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    prop_id = client.post(
        "/properties",
        json={"name": "Pilot Home", "address": "456 Maple Ave"},
        headers=headers,
    ).json()["id"]

    room_id = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Dining Room"},
        headers=headers,
    ).json()["id"]

    client.post(
        f"/properties/{prop_id}/rooms/{room_id}/items",
        json={
            "name": "Oak Table",
            "category": "Furniture",
            "condition": "good",
            "confidence_score": 0.95,
            "estimated_value": 200.0,
        },
        headers=headers,
    )

    res = client.get(f"/properties/{prop_id}/pilot-metrics", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["total_rooms"] == 1
    assert data["total_items"] == 1
    assert data["automation_percentage"] == 100.0
