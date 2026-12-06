from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.db import get_db
from app.models import (
    FinancialEntry,
    InventoryItem,
    MarketplaceListing,
    Room,
    User,
)
from app.routers.properties import _require_property_member

router = APIRouter(prefix="/properties/{property_id}", tags=["pilot"])


class PilotMetricsResponse(BaseModel):
    property_id: int
    total_rooms: int
    total_items: int
    human_review_items: int
    automation_percentage: float
    listings_generated: int
    items_sold: int
    sales_conversion_rate: float
    gross_sales_proceeds: float
    removal_expenses: float
    net_proceeds: float


@router.get("/pilot-metrics", response_model=PilotMetricsResponse)
def get_pilot_metrics(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)

    rooms = db.scalars(select(Room).where(Room.property_id == property_id)).all()
    items = db.scalars(
        select(InventoryItem).where(InventoryItem.property_id == property_id)
    ).all()
    listings = db.scalars(
        select(MarketplaceListing).where(MarketplaceListing.property_id == property_id)
    ).all()
    entries = db.scalars(
        select(FinancialEntry).where(FinancialEntry.property_id == property_id)
    ).all()

    total_items = len(items)
    human_review_items = sum(1 for i in items if i.requires_human_review)
    automation_percentage = (
        round(((total_items - human_review_items) / total_items) * 100.0, 2)
        if total_items > 0
        else 0.0
    )

    listings_generated = len(listings)
    items_sold = sum(1 for l in listings if l.status == "sold")
    sales_conversion_rate = (
        round((items_sold / listings_generated) * 100.0, 2)
        if listings_generated > 0
        else 0.0
    )

    gross_sales = sum(e.amount for e in entries if e.entry_type == "sale_proceeds")
    removal_expenses = sum(
        e.amount for e in entries if e.entry_type == "removal_expense"
    )
    service_fees = sum(e.amount for e in entries if e.entry_type == "service_fee")

    return PilotMetricsResponse(
        property_id=property_id,
        total_rooms=len(rooms),
        total_items=total_items,
        human_review_items=human_review_items,
        automation_percentage=automation_percentage,
        listings_generated=listings_generated,
        items_sold=items_sold,
        sales_conversion_rate=sales_conversion_rate,
        gross_sales_proceeds=gross_sales,
        removal_expenses=removal_expenses,
        net_proceeds=gross_sales - removal_expenses - service_fees,
    )
