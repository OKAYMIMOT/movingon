from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import Property, RoomVideo, User
from app.routers.properties import _require_property_member

router = APIRouter(prefix="/properties/{property_id}", tags=["governance"])

VALID_AUTHORITY_TYPES = {"executor", "power_of_attorney", "sole_heir", "court_appointed"}


class AuthorityVerifyRequest(BaseModel):
    authority_type: str
    document_reference: str
    attested_by_name: str


@router.post("/authority/verify")
def verify_authority(
    property_id: int,
    payload: AuthorityVerifyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    if payload.authority_type not in VALID_AUTHORITY_TYPES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"authority_type must be one of {sorted(VALID_AUTHORITY_TYPES)}",
        )

    record_audit_log(
        db,
        user_id=current_user.id,
        action="governance.authority_verified",
        resource_type="property",
        resource_id=str(property_id),
        details=f"type={payload.authority_type} ref={payload.document_reference} attested_by={payload.attested_by_name}",
    )
    db.commit()
    return {
        "property_id": property_id,
        "verified": True,
        "authority_type": payload.authority_type,
        "document_reference": payload.document_reference,
    }


@router.post("/retention/purge")
def purge_property_media(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    prop = db.get(Property, property_id)
    if prop is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Property not found")

    videos = db.scalars(select(RoomVideo).where(RoomVideo.property_id == property_id)).all()
    purged_count = len(videos)
    for video in videos:
        db.delete(video)

    record_audit_log(
        db,
        user_id=current_user.id,
        action="governance.retention_purge",
        resource_type="property",
        resource_id=str(property_id),
        details=f"purged_videos={purged_count}",
    )
    db.commit()
    return {"property_id": property_id, "purged_videos": purged_count, "status": "purged"}
