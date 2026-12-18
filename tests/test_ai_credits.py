from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import AiUsageEvent, User, UserRole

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


def _register_and_login(email: str) -> str:
    reg = client.post(
        "/auth/register",
        json={"email": email, "full_name": "Credit Tester", "password": "password-123"},
    )
    assert reg.status_code == 201
    res = client.post("/auth/login", json={"email": email, "password": "password-123"})
    assert res.status_code == 200
    return res.json()["access_token"]


def test_free_trial_credits_consume_and_block_at_zero():
    token = _register_and_login("trial@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    bal = client.get("/ai/credits", headers=headers)
    assert bal.status_code == 200
    data = bal.json()
    assert data["plan_tier"] == "free"
    assert data["scans_remaining"] == 15
    assert data["enhancements_remaining"] == 5

    # Consume all 5 free photo enhancements
    for expected_left in [4, 3, 2, 1, 0]:
        resp = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
        assert resp.status_code == 200
        assert resp.json()["remaining"] == expected_left
        assert resp.json()["unlimited"] is False

    # 6th enhancement is blocked with 402 Payment Required
    blocked = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert blocked.status_code == 402
    assert blocked.json()["detail"]["code"] == "CREDIT_LIMIT_REACHED"

    # Usage events recorded in DB
    with TestingSessionLocal() as db:
        count = db.query(AiUsageEvent).filter(AiUsageEvent.action == "enhance_photo").count()
        assert count == 5


def test_admin_and_beta_unlimited_bypass_credit_limits():
    token = _register_and_login("beta@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    with TestingSessionLocal() as db:
        user = db.query(User).filter(User.email == "beta@example.com").first()
        user.scans_remaining = 0
        user.is_beta_unlimited = True
        db.commit()

    resp = client.post("/ai/consume-credit", headers=headers, json={"action": "identify"})
    assert resp.status_code == 200
    assert resp.json()["unlimited"] is True

    # Also verify ADMIN role bypass
    admin_token = _register_and_login("admin-ai@example.com")
    with TestingSessionLocal() as db:
        admin = db.query(User).filter(User.email == "admin-ai@example.com").first()
        admin.scans_remaining = 0
        admin.role = UserRole.ADMIN
        db.commit()

    admin_resp = client.post(
        "/ai/consume-credit",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"action": "identify"},
    )
    assert admin_resp.status_code == 200
    assert admin_resp.json()["unlimited"] is True


def test_global_daily_and_monthly_free_spend_circuit_breakers(monkeypatch):
    from app.config import settings

    token = _register_and_login("cap-user@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Set daily free cap to 5 cents: 1 enhance_photo (4c) passes, 2nd (4c -> 8c > 5c) blocked with 429
    monkeypatch.setattr(settings, "daily_free_ai_cap_cents", 5)
    monkeypatch.setattr(settings, "monthly_free_ai_cap_cents", 2000)

    first = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert first.status_code == 200

    blocked_daily = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert blocked_daily.status_code == 429
    assert blocked_daily.json()["detail"]["code"] == "DAILY_CAP_REACHED"

    # Raise daily cap, tighten monthly cap to 5 cents -> blocked by monthly $20-style ceiling
    monkeypatch.setattr(settings, "daily_free_ai_cap_cents", 500)
    monkeypatch.setattr(settings, "monthly_free_ai_cap_cents", 5)

    blocked_monthly = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert blocked_monthly.status_code == 429
    assert blocked_monthly.json()["detail"]["code"] == "MONTHLY_CAP_REACHED"
