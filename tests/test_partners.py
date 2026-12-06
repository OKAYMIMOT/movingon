from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import PartnerOrganization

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


def test_partner_summary_and_referral():
    client.post(
        "/auth/register",
        json={
            "email": "partner@movingon.test",
            "password": "StrongPass123!",
            "full_name": "Partner Rep",
        },
    )
    token = client.post(
        "/auth/login",
        json={"email": "partner@movingon.test", "password": "StrongPass123!"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    db = TestingSessionLocal()
    partner = PartnerOrganization(
        name="Acme Life Insurance",
        partner_type="insurance",
        contact_email="claims@acme.test",
        is_active=True,
    )
    db.add(partner)
    db.commit()
    db.refresh(partner)
    partner_id = partner.id
    db.close()

    summary = client.get(f"/partners/{partner_id}/summary", headers=headers)
    assert summary.status_code == 200
    assert summary.json()["name"] == "Acme Life Insurance"

    referral = client.post(
        f"/partners/{partner_id}/referrals",
        json={
            "property_name": "Estate of Jane Doe",
            "property_address": "789 Pine Rd",
        },
        headers=headers,
    )
    assert referral.status_code == 201
    assert referral.json()["status"] == "referred"
