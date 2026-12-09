import threading

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import SessionLocal, get_db
from app.models import InventoryItem, MarketplaceListing, User
from app.routers.properties import _require_property_member
from app.routers.valuations import _require_item
from app.worker import publish_listing_to_marketplace

router = APIRouter(prefix="/properties/{property_id}", tags=["listings"])


class ListingCreate(BaseModel):
    platform: str
    title: str
    description: str
    price: float


class ListingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    item_id: int
    platform: str
    title: str
    description: str
    price: float
    status: str
    external_id: str | None
    external_url: str | None


@router.post(
    "/items/{item_id}/listings",
    response_model=ListingResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_listing(
    property_id: int,
    item_id: int,
    payload: ListingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    item = _require_item(db, property_id, item_id)

    if item.disposition != "sell":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Item must be approved for sale before creating a listing",
        )

    listing = MarketplaceListing(
        property_id=property_id,
        item_id=item_id,
        platform=payload.platform,
        title=payload.title,
        description=payload.description,
        price=payload.price,
        status="draft",
    )
    db.add(listing)
    db.commit()
    db.refresh(listing)

    record_audit_log(
        db,
        action="listing.create",
        resource_type="marketplace_listing",
        user_id=current_user.id,
        resource_id=str(listing.id),
    )
    return listing


def _purge_item_photo_after_publish(item_id: int) -> None:
    """Purge stored photo data (Postgres image_url + S3/R2 object) 5 mins after publish."""
    from app.storage import delete_object_by_url

    db = SessionLocal()
    try:
        item = db.scalar(select(InventoryItem).where(InventoryItem.id == item_id))
        if item is None or not item.image_url:
            return
        if item.image_url.startswith("http"):
            delete_object_by_url(item.image_url)
        item.image_url = None
        db.commit()
    except Exception:
        pass
    finally:
        db.close()


@router.post("/listings/{listing_id}/publish", response_model=ListingResponse)
def publish_listing(
    property_id: int,
    listing_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    listing = db.scalar(
        select(MarketplaceListing).where(
            MarketplaceListing.id == listing_id,
            MarketplaceListing.property_id == property_id,
        )
    )
    if listing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Listing not found")

    listing.status = "published"
    db.commit()
    db.refresh(listing)
    try:
        publish_listing_to_marketplace.delay(listing.id)
    except Exception:
        pass

    # Works on Render Free Plan (no Celery/Redis required): purge stored photo 5 mins after publish
    if listing.item_id is not None:
        timer = threading.Timer(300.0, _purge_item_photo_after_publish, args=[listing.item_id])
        timer.daemon = True
        timer.start()

    record_audit_log(
        db,
        action="listing.publish",
        resource_type="marketplace_listing",
        user_id=current_user.id,
        resource_id=str(listing.id),
    )
    return listing


@router.get("/listings", response_model=list[ListingResponse])
def list_listings(
    property_id: int,
    listing_status: str | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(MarketplaceListing).where(MarketplaceListing.property_id == property_id)
    if listing_status is not None:
        stmt = stmt.where(MarketplaceListing.status == listing_status)
    return list(db.scalars(stmt).all())
