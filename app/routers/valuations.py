from statistics import median

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import ComparableSale, DispositionApproval, InventoryItem, User
from app.routers.properties import _require_property_member

router = APIRouter(prefix="/properties/{property_id}/items/{item_id}", tags=["valuations"])

IRREVERSIBLE_DISPOSITIONS = {"sell", "donate", "remove"}
VALID_DISPOSITIONS = {"sell", "keep", "donate", "remove"}


class ComparableCreate(BaseModel):
    source: str
    title: str
    price: float
    is_completed: bool = True
    url: str | None = None


class ComparableResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    item_id: int
    source: str
    title: str
    price: float
    is_completed: bool
    url: str | None


class ApprovalCreate(BaseModel):
    disposition: str
    approved_price: float | None = None
    notes: str | None = None


class ApprovalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    item_id: int
    approved_by: int | None
    disposition: str
    approved_price: float | None
    notes: str | None


def _require_item(db: Session, property_id: int, item_id: int) -> InventoryItem:
    item = db.scalar(
        select(InventoryItem).where(
            InventoryItem.id == item_id,
            InventoryItem.property_id == property_id,
        )
    )
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    return item


@router.post("/comparables", response_model=ComparableResponse, status_code=status.HTTP_201_CREATED)
def add_comparable(
    property_id: int,
    item_id: int,
    payload: ComparableCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    item = _require_item(db, property_id, item_id)

    comp = ComparableSale(
        property_id=property_id,
        item_id=item_id,
        source=payload.source,
        title=payload.title,
        price=payload.price,
        is_completed=payload.is_completed,
        url=payload.url,
    )
    db.add(comp)
    db.flush()

    all_comps = list(
        db.scalars(select(ComparableSale).where(ComparableSale.item_id == item_id)).all()
    )
    completed_prices = [c.price for c in all_comps if c.is_completed]
    prices = completed_prices if completed_prices else [c.price for c in all_comps]
    item.estimated_value = round(float(median(prices)), 2)

    db.commit()
    db.refresh(comp)

    record_audit_log(
        db,
        action="valuation.add_comparable",
        resource_type="inventory_item",
        user_id=current_user.id,
        resource_id=str(item_id),
    )
    return comp


@router.get("/comparables", response_model=list[ComparableResponse])
def list_comparables(
    property_id: int,
    item_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    _require_item(db, property_id, item_id)
    stmt = select(ComparableSale).where(
        ComparableSale.property_id == property_id,
        ComparableSale.item_id == item_id,
    )
    return list(db.scalars(stmt).all())


@router.post("/approve", response_model=ApprovalResponse, status_code=status.HTTP_201_CREATED)
def approve_disposition(
    property_id: int,
    item_id: int,
    payload: ApprovalCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    item = _require_item(db, property_id, item_id)

    if payload.disposition not in VALID_DISPOSITIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid disposition",
        )

    if item.requires_human_review and payload.disposition in IRREVERSIBLE_DISPOSITIONS:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Item requires human review before irreversible disposition",
        )

    approval = DispositionApproval(
        property_id=property_id,
        item_id=item_id,
        approved_by=current_user.id,
        disposition=payload.disposition,
        approved_price=payload.approved_price,
        notes=payload.notes,
    )
    item.disposition = payload.disposition
    db.add(approval)
    db.commit()
    db.refresh(approval)

    record_audit_log(
        db,
        action="disposition.approve",
        resource_type="inventory_item",
        user_id=current_user.id,
        resource_id=str(item_id),
        details=f"disposition={payload.disposition}",
    )
    return approval
