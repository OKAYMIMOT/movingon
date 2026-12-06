from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import record_audit_log, require_roles
from app.db import get_db
from app.models import (
    AuditLog,
    InventoryItem,
    MarketplaceListing,
    PartnerOrganization,
    Property,
    User,
    UserRole,
)

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminOverviewResponse(BaseModel):
    total_users: int
    total_properties: int
    total_items: int
    items_needing_review: int
    total_listings: int
    total_partners: int


class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int | None
    action: str
    resource_type: str
    resource_id: str | None
    details: str | None
    created_at: datetime


class PartnerCreate(BaseModel):
    name: str
    partner_type: str
    contact_email: str


class PartnerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    partner_type: str
    contact_email: str
    is_active: bool


@router.get("/overview", response_model=AdminOverviewResponse)
def admin_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return AdminOverviewResponse(
        total_users=db.scalar(select(func.count(User.id))) or 0,
        total_properties=db.scalar(select(func.count(Property.id))) or 0,
        total_items=db.scalar(select(func.count(InventoryItem.id))) or 0,
        items_needing_review=db.scalar(
            select(func.count(InventoryItem.id)).where(
                InventoryItem.requires_human_review.is_(True)
            )
        )
        or 0,
        total_listings=db.scalar(select(func.count(MarketplaceListing.id))) or 0,
        total_partners=db.scalar(select(func.count(PartnerOrganization.id))) or 0,
    )


@router.get("/audit-logs", response_model=list[AuditLogResponse])
def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    stmt = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)
    return list(db.scalars(stmt).all())


@router.post("/partners", response_model=PartnerResponse, status_code=status.HTTP_201_CREATED)
def create_partner(
    payload: PartnerCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    partner = PartnerOrganization(
        name=payload.name,
        partner_type=payload.partner_type,
        contact_email=payload.contact_email,
    )
    db.add(partner)
    db.commit()
    db.refresh(partner)

    record_audit_log(
        db,
        action="partner.create",
        resource_type="partner_organization",
        user_id=current_user.id,
        resource_id=str(partner.id),
    )
    return partner


@router.get("/partners", response_model=list[PartnerResponse])
def list_partners(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return list(db.scalars(select(PartnerOrganization)).all())
