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
    assert data["scans_remaining"] == 300
    assert data["enhancements_remaining"] == 300
    assert data["price_checks_remaining"] == 300
    assert data["listings_remaining"] == 300

    # Set enhancements_remaining to 2 to test hitting 0 cleanly
    with TestingSessionLocal() as db:
        u = db.query(User).filter(User.email == "trial@example.com").first()
        u.enhancements_remaining = 2
        db.commit()

    # Consume both enhancements
    for expected_left in [1, 0]:
        resp = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
        assert resp.status_code == 200
        assert resp.json()["remaining"] == expected_left
        assert resp.json()["unlimited"] is False

    # Next enhancement is blocked with 402 Payment Required
    blocked = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert blocked.status_code == 402
    assert blocked.json()["detail"]["code"] == "CREDIT_LIMIT_REACHED"
    assert blocked.json()["detail"]["estate_pass_price_cents"] == 5000

    # Usage events recorded in DB
    with TestingSessionLocal() as db:
        count = db.query(AiUsageEvent).filter(AiUsageEvent.action == "enhance_photo").count()
        assert count == 2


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


def test_lifetime_20_dollar_cap_triggers_stripe_offer_and_unlock(monkeypatch):
    from app.config import settings

    token = _register_and_login("cap-user@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Simulate lifetime free cap of 5 cents: 1st enhance (4c) passes, 2nd (4c -> 8c > 5c) returns 402 with Stripe checkout offer
    monkeypatch.setattr(settings, "total_free_ai_cap_cents", 5)
    monkeypatch.setattr(settings, "daily_free_ai_cap_cents", 500)

    first = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert first.status_code == 200

    blocked = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert blocked.status_code == 402
    detail = blocked.json()["detail"]
    assert detail["code"] == "FREE_BUDGET_REACHED"
    assert detail["upgrade_required"] is True
    assert detail["checkout_endpoint"] == "/billing/pass-checkout"

    # User creates a Stripe Estate Pass checkout session
    checkout = client.post(
        "/billing/pass-checkout",
        headers=headers,
        json={"tier": "estate_pass"},
    )
    assert checkout.status_code == 200
    assert checkout.json()["amount_cents"] == settings.stripe_estate_pass_cents

    # Retrieve user ID and simulate Stripe checkout.session.completed webhook
    me = client.get("/auth/me", headers=headers).json()
    webhook = client.post(
        "/billing/webhook",
        json={
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": "cs_test_pass_123",
                    "amount_total": settings.stripe_estate_pass_cents,
                    "metadata": {"user_id": str(me["id"]), "tier": "estate_pass"},
                }
            },
        },
    )
    assert webhook.status_code == 200

    # Paid user now has estate_pass credits and bypasses the $20 free-tier cap!
    bal = client.get("/ai/credits", headers=headers).json()
    assert bal["plan_tier"] == "estate_pass"
    assert bal["scans_remaining"] >= 300
    assert bal["enhancements_remaining"] >= 150

    after_pay = client.post("/ai/consume-credit", headers=headers, json={"action": "enhance_photo"})
    assert after_pay.status_code == 200
    assert after_pay.json()["plan_tier"] == "estate_pass"
