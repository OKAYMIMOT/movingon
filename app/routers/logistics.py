from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import (
    BuyerInquiry,
    MarketplaceListing,
    PickupSchedule,
    ProviderBooking,
    ServiceProvider,
    User,
)
from app.routers.properties import _require_property_member

router = APIRouter(tags=["logistics"])


class InquiryCreate(BaseModel):
    buyer_name: str
    buyer_contact: str
    message: str


class InquiryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    listing_id: int
    buyer_name: str
    buyer_contact: str
    message: str
    status: str


class PickupCreate(BaseModel):
    buyer_name: str
    scheduled_at: datetime
    notes: str | None = None


class PickupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    listing_id: int
    buyer_name: str
    scheduled_at: datetime
    status: str
    notes: str | None


class ProviderCreate(BaseModel):
    name: str
    service_type: str
    phone: str | None = None
    email: str | None = None
    service_area: str | None = None


class ProviderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    service_type: str
    phone: str | None
    email: str | None
    service_area: str | None


class BookingCreate(BaseModel):
    provider_id: int
    service_type: str
    scheduled_date: datetime | None = None
    quoted_amount: float | None = None
    notes: str | None = None


class BookingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    provider_id: int
    service_type: str
    scheduled_date: datetime | None
    quoted_amount: float | None
    status: str
    notes: str | None


def _require_listing(db: Session, property_id: int, listing_id: int) -> MarketplaceListing:
    listing = db.scalar(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.property_id == property_id,
        )
    )
    if listing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Listing not found")
    return listing


@router.post(
    "/properties/{property_id}/listings/{listing_id}/inquiries",
    response_model=InquiryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inquiry(
    property_id: int,
    listing_id: int,
    payload: InquiryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    _require_listing(db, property_id, listing_id)

    inquiry = BuyerInquiry(
        property_id=property_id,
        listing_id=listing_id,
        buyer_name=payload.buyer_name,
        buyer_contact=payload.buyer_contact,
        message=payload.message,
    )
    db.add(inquiry)
    db.commit()
    db.refresh(inquiry)
    return inquiry


@router.get("/properties/{property_id}/inquiries", response_model=list[InquiryResponse])
def list_inquiries(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(BuyerInquiry).where(BuyerInquiry.property_id == property_id)
    return list(db.scalars(stmt).all())


@router.post(
    "/properties/{property_id}/listings/{listing_id}/pickups",
    response_model=PickupResponse,
    status_code=status.HTTP_201_CREATED,
)
def schedule_pickup(
    property_id: int,
    listing_id: int,
    payload: PickupCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    _require_listing(db, property_id, listing_id)

    pickup = PickupSchedule(
        property_id=property_id,
        listing_id=listing_id,
        buyer_name=payload.buyer_name,
        scheduled_at=payload.scheduled_at,
        notes=payload.notes,
    )
    db.add(pickup)
    db.commit()
    db.refresh(pickup)

    record_audit_log(
        db,
        action="pickup.schedule",
        resource_type="pickup_schedule",
        user_id=current_user.id,
        resource_id=str(pickup.id),
    )
    return pickup


@router.get("/properties/{property_id}/pickups", response_model=list[PickupResponse])
def list_pickups(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(PickupSchedule).where(PickupSchedule.property_id == property_id)
    return list(db.scalars(stmt).all())


@router.post("/providers", response_model=ProviderResponse, status_code=status.HTTP_201_CREATED)
def create_provider(
    payload: ProviderCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    provider = ServiceProvider(
        name=payload.name,
        service_type=payload.service_type,
        phone=payload.phone,
        email=payload.email,
        service_area=payload.service_area,
    )
    db.add(provider)
    db.commit()
    db.refresh(provider)
    return provider


@router.get("/providers", response_model=list[ProviderResponse])
def list_providers(
    service_type: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(ServiceProvider)
    if service_type is not None:
        stmt = stmt.where(ServiceProvider.service_type == service_type)
    return list(db.scalars(stmt).all())


@router.post(
    "/properties/{property_id}/bookings",
    response_model=BookingResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_booking(
    property_id: int,
    payload: BookingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    provider = db.get(ServiceProvider, payload.provider_id)
    if provider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")

    booking = ProviderBooking(
        property_id=property_id,
        provider_id=payload.provider_id,
        service_type=payload.service_type,
        scheduled_date=payload.scheduled_date,
        quoted_amount=payload.quoted_amount,
        notes=payload.notes,
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)

    record_audit_log(
        db,
        action="provider.book",
        resource_type="provider_booking",
        user_id=current_user.id,
        resource_id=str(booking.id),
    )
    return booking


@router.get("/properties/{property_id}/bookings", response_model=list[BookingResponse])
def list_bookings(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(ProviderBooking).where(ProviderBooking.property_id == property_id)
    return list(db.scalars(stmt).all())
