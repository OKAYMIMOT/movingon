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


def _register_and_login(email: str, full_name: str, role: str = "owner") -> str:
    client.post(
        "/auth/register",
        json={
            "email": email,
            "full_name": full_name,
            "password": "password-123",
            "role": role,
        },
    )
    res = client.post("/auth/login", json={"email": email, "password": "password-123"})
    return res.json()["access_token"]


def test_property_isolation_and_rooms():
    owner_token = _register_and_login("owner@example.com", "Owner User")
    stranger_token = _register_and_login("stranger@example.com", "Stranger User")
    family_token = _register_and_login("sister@example.com", "Sister User", role="family_member")

    prop_res = client.post(
        "/properties",
        json={"name": "Oak Street House", "address": "123 Oak St"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert prop_res.status_code == 201
    prop_id = prop_res.json()["id"]

    # Stranger cannot see or access the property
    stranger_list = client.get(
        "/properties",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_list.status_code == 200
    assert stranger_list.json() == []

    stranger_get = client.get(
        f"/properties/{prop_id}",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_get.status_code == 403

    # Owner invites family member
    invite = client.post(
        f"/properties/{prop_id}/members",
        json={"email": "sister@example.com", "role": "family_member"},
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert invite.status_code == 201

    # Family member can now view property and add a room
    fam_get = client.get(
        f"/properties/{prop_id}",
        headers={"Authorization": f"Bearer {family_token}"},
    )
    assert fam_get.status_code == 200

    room_res = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Living Room", "floor": "1st", "notes": "Grandfather clock"},
        headers={"Authorization": f"Bearer {family_token}"},
    )
    assert room_res.status_code == 201
    assert room_res.json()["name"] == "Living Room"

    rooms_list = client.get(
        f"/properties/{prop_id}/rooms",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert rooms_list.status_code == 200
    assert len(rooms_list.json()) == 1

    # Non-owner family member cannot invite others
    bad_invite = client.post(
        f"/properties/{prop_id}/members",
        json={"email": "stranger@example.com", "role": "family_member"},
        headers={"Authorization": f"Bearer {family_token}"},
    )
    assert bad_invite.status_code == 403
