from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import FinancialEntry, InventoryItem, User
from app.routers.properties import _require_property_member

router = APIRouter(prefix="/properties/{property_id}", tags=["finance"])

VALID_ENTRY_TYPES = {"sale_proceeds", "service_fee", "removal_expense", "donation_credit"}


class FinancialEntryCreate(BaseModel):
    entry_type: str
    amount: float
    description: str
    reference_id: str | None = None


class FinancialEntryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    entry_type: str
    amount: float
    description: str
    reference_id: str | None


class ClearanceReportResponse(BaseModel):
    property_id: int
    total_items: int
    items_by_disposition: dict[str, int]
    gross_sales_proceeds: float
    service_fees: float
    removal_expenses: float
    net_proceeds: float
    clearance_complete: bool


@router.post("/ledger", response_model=FinancialEntryResponse, status_code=status.HTTP_201_CREATED)
def create_ledger_entry(
    property_id: int,
    payload: FinancialEntryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    if payload.entry_type not in VALID_ENTRY_TYPES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid entry_type",
        )

    entry = FinancialEntry(
        property_id=property_id,
        entry_type=payload.entry_type,
        amount=payload.amount,
        description=payload.description,
        reference_id=payload.reference_id,
        recorded_by=current_user.id,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    record_audit_log(
        db,
        action="finance.record_entry",
        resource_type="financial_entry",
        user_id=current_user.id,
        resource_id=str(entry.id),
        details=f"type={payload.entry_type} amount={payload.amount}",
    )
    return entry


@router.get("/ledger", response_model=list[FinancialEntryResponse])
def list_ledger_entries(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(FinancialEntry).where(FinancialEntry.property_id == property_id)
    return list(db.scalars(stmt).all())


@router.get("/report", response_model=ClearanceReportResponse)
def get_clearance_report(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)

    items = list(
        db.scalars(select(InventoryItem).where(InventoryItem.property_id == property_id)).all()
    )
    disposition_counts = dict(Counter(item.disposition for item in items))

    entries = list(
        db.scalars(select(FinancialEntry).where(FinancialEntry.property_id == property_id)).all()
    )
    gross_sales = sum(e.amount for e in entries if e.entry_type == "sale_proceeds")
    service_fees = sum(e.amount for e in entries if e.entry_type == "service_fee")
    removal_expenses = sum(e.amount for e in entries if e.entry_type == "removal_expense")
    net_proceeds = round(gross_sales - service_fees - removal_expenses, 2)

    return ClearanceReportResponse(
        property_id=property_id,
        total_items=len(items),
        items_by_disposition=disposition_counts,
        gross_sales_proceeds=round(gross_sales, 2),
        service_fees=round(service_fees, 2),
        removal_expenses=round(removal_expenses, 2),
        net_proceeds=net_proceeds,
        clearance_complete=disposition_counts.get("pending", 0) == 0 and len(items) > 0,
    )
