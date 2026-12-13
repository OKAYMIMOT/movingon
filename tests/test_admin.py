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
        json={"email": email, "full_name": full_name, "password": "password-123"},
    )
    if role != "owner":
        from app.models import User, UserRole
        with TestingSessionLocal() as db:
            user = db.query(User).filter(User.email == email).first()
            if user:
                user.role = UserRole(role)
                db.commit()
    res = client.post("/auth/login", json={"email": email, "password": "password-123"})
    return res.json()["access_token"]


def test_admin_overview_audit_logs_and_partners():
    owner_token = _register_and_login("owner@example.com", "Owner", role="owner")
    admin_token = _register_and_login("admin@example.com", "Admin", role="admin")

    # Non-admin blocked
    assert (
        client.get("/admin/overview", headers={"Authorization": f"Bearer {owner_token}"}).status_code
        == 403
    )
    assert (
        client.get(
            "/admin/audit-logs", headers={"Authorization": f"Bearer {owner_token}"}
        ).status_code
        == 403
    )

    # Admin can create partner & view overview + audit logs
    partner = client.post(
        "/admin/partners",
        json={
            "name": "Acme Life Insurance",
            "partner_type": "life_insurance",
            "contact_email": "partners@acmelife.example.com",
        },
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert partner.status_code == 201

    overview = client.get("/admin/overview", headers={"Authorization": f"Bearer {admin_token}"})
    assert overview.status_code == 200
    assert overview.json()["total_users"] == 2
    assert overview.json()["total_partners"] == 1

    logs = client.get("/admin/audit-logs", headers={"Authorization": f"Bearer {admin_token}"})
    assert logs.status_code == 200
    assert len(logs.json()) >= 1
