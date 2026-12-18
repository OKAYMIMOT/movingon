from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import record_audit_log, require_roles
from app.config import settings
from app.db import get_db
from app.models import (
    AiUsageEvent,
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
    ai_calls_24h: int = 0
    ai_free_spend_24h_cents: int = 0
    ai_free_spend_30d_cents: int = 0
    ai_free_spend_total_cents: int = 0
    daily_free_ai_cap_cents: int = 500
    monthly_free_ai_cap_cents: int = 2000
    total_free_ai_cap_cents: int = 2000


class BetaGrantRequest(BaseModel):
    is_beta_unlimited: bool = True
    bonus_scans: int = 0
    bonus_enhancements: int = 0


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
    now = datetime.now(UTC)
    day_start = now - timedelta(hours=24)
    month_start = now - timedelta(days=30)

    ai_calls_24h = (
        db.scalar(
            select(func.count(AiUsageEvent.id)).where(AiUsageEvent.created_at >= day_start)
        )
        or 0
    )
    ai_free_spend_24h_cents = (
        db.scalar(
            select(func.coalesce(func.sum(AiUsageEvent.estimated_cost_cents), 0)).where(
                AiUsageEvent.plan_tier == "free",
                AiUsageEvent.created_at >= day_start,
            )
        )
        or 0
    )
    ai_free_spend_30d_cents = (
        db.scalar(
            select(func.coalesce(func.sum(AiUsageEvent.estimated_cost_cents), 0)).where(
                AiUsageEvent.plan_tier == "free",
                AiUsageEvent.created_at >= month_start,
            )
        )
        or 0
    )
    ai_free_spend_total_cents = (
        db.scalar(
            select(func.coalesce(func.sum(AiUsageEvent.estimated_cost_cents), 0)).where(
                AiUsageEvent.plan_tier == "free",
            )
        )
        or 0
    )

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
        ai_calls_24h=int(ai_calls_24h),
        ai_free_spend_24h_cents=int(ai_free_spend_24h_cents),
        ai_free_spend_30d_cents=int(ai_free_spend_30d_cents),
        ai_free_spend_total_cents=int(ai_free_spend_total_cents),
        daily_free_ai_cap_cents=settings.daily_free_ai_cap_cents,
        monthly_free_ai_cap_cents=settings.monthly_free_ai_cap_cents,
        total_free_ai_cap_cents=settings.total_free_ai_cap_cents,
    )


@router.post("/users/{user_id}/beta-grant")
def grant_beta_access(
    user_id: int,
    payload: BetaGrantRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    target.is_beta_unlimited = payload.is_beta_unlimited
    if payload.bonus_scans > 0:
        target.scans_remaining += payload.bonus_scans
    if payload.bonus_enhancements > 0:
        target.enhancements_remaining += payload.bonus_enhancements
    db.commit()
    record_audit_log(
        db,
        action="admin.beta_grant",
        resource_type="user",
        user_id=current_user.id,
        resource_id=str(target.id),
        details=f"unlimited={target.is_beta_unlimited} scans={target.scans_remaining} enhancements={target.enhancements_remaining}",
    )
    return {
        "user_id": target.id,
        "email": target.email,
        "is_beta_unlimited": target.is_beta_unlimited,
        "scans_remaining": target.scans_remaining,
        "enhancements_remaining": target.enhancements_remaining,
    }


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
