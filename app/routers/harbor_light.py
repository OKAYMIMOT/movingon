import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.db import get_db
from app.models import HarborLightDonation, User

router = APIRouter(prefix="/harbor-light", tags=["harbor-light"])


class HarborLightCreate(BaseModel):
    propertyAddress: str = "Property address on file"
    sellerName: str = "MovingOn Seller"
    sellerEmail: str = ""
    sellerPhone: str = ""
    preferredDates: list[str] = []
    items: list[dict[str, Any]] = []


class HarborLightPatch(BaseModel):
    id: str | int
    status: str | None = None
    confirmedDate: str | None = None


def _serialize(row: HarborLightDonation) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "propertyAddress": row.property_address,
        "sellerName": row.seller_name,
        "sellerEmail": row.seller_email,
        "sellerPhone": row.seller_phone,
        "preferredDates": json.loads(row.preferred_dates_json or "[]"),
        "items": json.loads(row.items_json or "[]"),
        "totalEstimatedValue": row.total_estimated_value,
        "status": row.status,
        "confirmedDate": row.confirmed_date,
        "createdAt": row.created_at.isoformat(),
    }


@router.get("")
def list_donations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = db.query(HarborLightDonation).order_by(HarborLightDonation.created_at.desc()).all()
    return {"requests": [_serialize(r) for r in rows]}


@router.post("", status_code=201)
def create_donation(
    payload: HarborLightCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not payload.items:
        raise HTTPException(status_code=400, detail="At least one donated item is required.")
    total_val = sum(int(i.get("estimatedValue") or 0) for i in payload.items)
    row = HarborLightDonation(
        property_address=payload.propertyAddress.strip() or "Property address on file",
        seller_name=payload.sellerName.strip() or "MovingOn Seller",
        seller_email=payload.sellerEmail.strip(),
        seller_phone=payload.sellerPhone.strip(),
        preferred_dates_json=json.dumps(payload.preferredDates),
        items_json=json.dumps(payload.items),
        total_estimated_value=total_val,
        status="pending",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"request": _serialize(row)}


@router.patch("")
def update_donation(
    payload: HarborLightPatch,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        row_id = int(payload.id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid donation ID.")
    row = db.query(HarborLightDonation).filter(HarborLightDonation.id == row_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Donation request not found.")
    if payload.status:
        row.status = payload.status
    if payload.confirmedDate is not None:
        row.confirmed_date = payload.confirmedDate
    db.commit()
    db.refresh(row)
    return {"request": _serialize(row)}
