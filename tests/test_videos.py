from unittest.mock import patch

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


def test_video_upload_and_complete_flow():
    owner_token = _register_and_login("owner@example.com", "Owner")
    stranger_token = _register_and_login("stranger@example.com", "Stranger")

    prop_id = client.post(
        "/properties",
        json={"name": "Estate Home", "address": "456 Elm St"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    room_id = client.post(
        f"/properties/{prop_id}/rooms",
        json={"name": "Kitchen"},
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json()["id"]

    with patch(
        "app.routers.videos.create_presigned_upload_url",
        return_value="https://s3.example.com/presigned-put",
    ):
        init_res = client.post(
            f"/properties/{prop_id}/rooms/{room_id}/videos",
            json={"filename": "kitchen-walkthrough.mp4", "duration_seconds": 45},
            headers={"Authorization": f"Bearer {owner_token}"},
        )
    assert init_res.status_code == 201
    data = init_res.json()
    assert data["upload_url"] == "https://s3.example.com/presigned-put"
    video_id = data["video"]["id"]
    assert data["video"]["status"] == "pending_upload"

    with patch("app.routers.videos.process_room_video.delay") as mock_delay:
        complete_res = client.post(
            f"/properties/{prop_id}/rooms/{room_id}/videos/{video_id}/complete",
            headers={"Authorization": f"Bearer {owner_token}"},
        )
    assert complete_res.status_code == 200
    assert complete_res.json()["status"] == "uploaded"
    mock_delay.assert_called_once_with(video_id)

    list_res = client.get(
        f"/properties/{prop_id}/rooms/{room_id}/videos",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    # Stranger is blocked by property-level isolation
    stranger_res = client.get(
        f"/properties/{prop_id}/rooms/{room_id}/videos",
        headers={"Authorization": f"Bearer {stranger_token}"},
    )
    assert stranger_res.status_code == 403
