import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import InventoryItem, Room, User
from app.routers.properties import _require_property_member
from app.storage import create_presigned_upload_url

router = APIRouter(prefix="/properties/{property_id}", tags=["inventory"])

LOW_CONFIDENCE_THRESHOLD = 0.75
HIGH_VALUE_THRESHOLD = 500.0


class ItemCreate(BaseModel):
    name: str
    category: str | None = None
    brand: str | None = None
    model: str | None = None
    condition: str = "good"
    confidence_score: float = 1.0
    estimated_value: float | None = None
    video_id: int | None = None
    image_url: str | None = None
    notes: str | None = None
    quantity: int = 1


class ItemUpdate(BaseModel):
    name: str | None = None
    category: str | None = None
    brand: str | None = None
    model: str | None = None
    condition: str | None = None
    estimated_value: float | None = None
    requires_human_review: bool | None = None
    image_url: str | None = None
    notes: str | None = None
    quantity: int | None = None


class ItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    room_id: int
    video_id: int | None
    name: str
    category: str | None
    brand: str | None
    model: str | None
    condition: str
    confidence_score: float
    requires_human_review: bool
    estimated_value: float | None
    disposition: str
    image_url: str | None
    notes: str | None
    quantity: int = 1


def _needs_human_review(confidence_score: float, estimated_value: float | None) -> bool:
    if confidence_score < LOW_CONFIDENCE_THRESHOLD:
        return True
    return bool(estimated_value is not None and estimated_value >= HIGH_VALUE_THRESHOLD)


@router.post(
    "/rooms/{room_id}/items",
    response_model=ItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inventory_item(
    property_id: int,
    room_id: int,
    payload: ItemCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    room = db.scalar(select(Room).where(Room.id == room_id, Room.property_id == property_id))
    if room is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Room not found")

    item = InventoryItem(
        property_id=property_id,
        room_id=room_id,
        video_id=payload.video_id,
        name=payload.name,
        category=payload.category,
        brand=payload.brand,
        model=payload.model,
        condition=payload.condition,
        confidence_score=payload.confidence_score,
        requires_human_review=_needs_human_review(
            payload.confidence_score, payload.estimated_value
        ),
        estimated_value=payload.estimated_value,
        image_url=payload.image_url,
        notes=payload.notes,
        quantity=max(1, payload.quantity),
    )
    db.add(item)
    db.commit()
    db.refresh(item)

    record_audit_log(
        db,
        action="inventory.create",
        resource_type="inventory_item",
        user_id=current_user.id,
        resource_id=str(item.id),
    )
    return item


@router.get("/items", response_model=list[ItemResponse])
def list_inventory_items(
    property_id: int,
    room_id: int | None = Query(default=None),
    requires_human_review: bool | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(InventoryItem).where(InventoryItem.property_id == property_id)
    if room_id is not None:
        stmt = stmt.where(InventoryItem.room_id == room_id)
    if requires_human_review is not None:
        stmt = stmt.where(InventoryItem.requires_human_review == requires_human_review)
    stmt = stmt.order_by(InventoryItem.id.asc())
    return list(db.scalars(stmt).all())


@router.patch("/items/{item_id}", response_model=ItemResponse)
def update_inventory_item(
    property_id: int,
    item_id: int,
    payload: ItemUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    item = db.scalar(
        select(InventoryItem).where(
            InventoryItem.id == item_id,
            InventoryItem.property_id == property_id,
        )
    )
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(item, field, value)

    db.commit()
    db.refresh(item)

    record_audit_log(
        db,
        action="inventory.update",
        resource_type="inventory_item",
        user_id=current_user.id,
        resource_id=str(item.id),
    )
    return item


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_inventory_item(
    property_id: int,
    item_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    item = db.scalar(
        select(InventoryItem).where(
            InventoryItem.id == item_id,
            InventoryItem.property_id == property_id,
        )
    )
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")
    if item.image_url and item.image_url.startswith("http"):
        from app.storage import delete_object_by_url
        delete_object_by_url(item.image_url)
    db.delete(item)
    db.commit()
    record_audit_log(
        db,
        action="inventory.delete",
        resource_type="inventory_item",
        user_id=current_user.id,
        resource_id=str(item_id),
    )


class ItemPhotoUploadRequest(BaseModel):
    filename: str = "studio.png"
    content_type: str = "image/png"


class ItemPhotoUploadResponse(BaseModel):
    upload_url: str
    s3_key: str
    image_url: str


@router.post("/items/{item_id}/photo-upload", response_model=ItemPhotoUploadResponse)
def create_item_photo_upload(
    property_id: int,
    item_id: int,
    payload: ItemPhotoUploadRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    item = db.scalar(
        select(InventoryItem).where(
            InventoryItem.id == item_id,
            InventoryItem.property_id == property_id,
        )
    )
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

    s3_key = f"properties/{property_id}/items/{item_id}/{uuid.uuid4()}-{payload.filename}"
    upload_url = create_presigned_upload_url(s3_key, content_type=payload.content_type)
    image_url = upload_url.split("?", 1)[0]
    item.image_url = image_url
    db.commit()
    return ItemPhotoUploadResponse(upload_url=upload_url, s3_key=s3_key, image_url=image_url)
