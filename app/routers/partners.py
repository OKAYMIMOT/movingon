from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import PartnerOrganization, Property, PropertyMember, User

router = APIRouter(prefix="/partners/{partner_id}", tags=["partners"])


class PartnerSummaryResponse(BaseModel):
    partner_id: int
    name: str
    partner_type: str
    active: bool


class PartnerReferralCreate(BaseModel):
    property_name: str
    property_address: str


class PartnerReferralResponse(BaseModel):
    partner_id: int
    property_id: int
    property_name: str
    status: str


@router.get("/summary", response_model=PartnerSummaryResponse)
def get_partner_summary(
    partner_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    partner = db.scalar(
        select(PartnerOrganization).where(PartnerOrganization.id == partner_id)
    )
    if not partner:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Partner not found"
        )
    return PartnerSummaryResponse(
        partner_id=partner.id,
        name=partner.name,
        partner_type=partner.partner_type,
        active=partner.is_active,
    )


@router.post(
    "/referrals",
    response_model=PartnerReferralResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_partner_referral(
    partner_id: int,
    payload: PartnerReferralCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    partner = db.scalar(
        select(PartnerOrganization).where(PartnerOrganization.id == partner_id)
    )
    if not partner:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Partner not found"
        )

    prop = Property(
        name=payload.property_name,
        address=payload.property_address,
        created_by_user_id=current_user.id,
    )
    db.add(prop)
    db.flush()

    db.add(
        PropertyMember(
            property_id=prop.id,
            user_id=current_user.id,
            role="owner",
        )
    )
    record_audit_log(
        db,
        user_id=current_user.id,
        action="partner_referral_created",
        entity_type="property",
        entity_id=prop.id,
        details=f"partner_id={partner_id}",
    )
    db.commit()

    return PartnerReferralResponse(
        partner_id=partner.id,
        property_id=prop.id,
        property_name=prop.name,
        status="referred",
    )
