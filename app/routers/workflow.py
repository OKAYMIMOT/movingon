from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import DispositionApproval, InventoryItem, Room, RoomVideo, User
from app.routers.properties import _require_property_member

router = APIRouter(prefix="/properties/{property_id}", tags=["workflow"])

VALID_DISPOSITIONS = {"sell", "keep", "donate", "remove"}


class BulkApproveRequest(BaseModel):
    disposition: str = "sell"
    notes: str | None = "Bulk-approved high-confidence items"


@router.post("/items/bulk-approve")
def bulk_approve_items(
    property_id: int,
    payload: BulkApproveRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    if payload.disposition not in VALID_DISPOSITIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"disposition must be one of {sorted(VALID_DISPOSITIONS)}",
        )

    items = db.scalars(select(InventoryItem).where(InventoryItem.property_id == property_id)).all()
    approved_ids: list[int] = []
    skipped_review_ids: list[int] = []

    for item in items:
        if item.requires_human_review:
            skipped_review_ids.append(item.id)
            continue
        item.disposition = payload.disposition
        db.add(
            DispositionApproval(
                property_id=property_id,
                item_id=item.id,
                approved_by=current_user.id,
                disposition=payload.disposition,
                notes=payload.notes,
            )
        )
        approved_ids.append(item.id)

    record_audit_log(
        db,
        user_id=current_user.id,
        action="workflow.bulk_approve",
        resource_type="property",
        resource_id=str(property_id),
        details=f"approved={len(approved_ids)} skipped_review={len(skipped_review_ids)}",
    )
    db.commit()
    return {
        "property_id": property_id,
        "approved_count": len(approved_ids),
        "skipped_review_count": len(skipped_review_ids),
        "approved_item_ids": approved_ids,
        "skipped_review_item_ids": skipped_review_ids,
    }


@router.get("/progress")
def get_room_progress(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    rooms = db.scalars(select(Room).where(Room.property_id == property_id)).all()
    videos = db.scalars(select(RoomVideo).where(RoomVideo.property_id == property_id)).all()
    items = db.scalars(select(InventoryItem).where(InventoryItem.property_id == property_id)).all()

    video_rooms = {v.room_id for v in videos if v.room_id is not None}
    room_summaries = []
    for room in rooms:
        room_items = [i for i in items if i.room_id == room.id]
        approved = sum(1 for i in room_items if i.disposition != "pending")
        needs_review = sum(1 for i in room_items if i.requires_human_review and i.disposition == "pending")
        room_summaries.append(
            {
                "room_id": room.id,
                "name": room.name,
                "scanned": room.id in video_rooms,
                "total_items": len(room_items),
                "approved_items": approved,
                "needs_review_items": needs_review,
            }
        )

    return {
        "property_id": property_id,
        "total_rooms": len(rooms),
        "scanned_rooms": sum(1 for r in room_summaries if r["scanned"]),
        "total_items": len(items),
        "rooms": room_summaries,
    }
