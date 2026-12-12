import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import Property, PropertyMember, Room, User

router = APIRouter(prefix="/properties", tags=["properties"])


class PropertyCreate(BaseModel):
    name: str
    address: str


class PropertyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    address: str
    owner_id: int
    status: str


class MemberInvite(BaseModel):
    email: str
    role: str = "family_member"


class MemberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    user_id: int
    role: str


class RoomCreate(BaseModel):
    name: str
    floor: str | None = None
    notes: str | None = None


class RoomResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    name: str
    floor: str | None
    notes: str | None


def _require_property_member(
    db: Session, property_id: int, user_id: int, owner_only: bool = False
) -> tuple[Property, PropertyMember]:
    prop = db.get(Property, property_id)
    if prop is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Property not found")

    member = db.scalar(
        select(PropertyMember).where(
            PropertyMember.property_id == property_id,
            PropertyMember.user_id == user_id,
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    if owner_only and member.role != "owner":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only property owner can perform this"
        )
    return prop, member


@router.post("", response_model=PropertyResponse, status_code=status.HTTP_201_CREATED)
def create_property(
    payload: PropertyCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    prop = Property(name=payload.name, address=payload.address, owner_id=current_user.id)
    db.add(prop)
    db.flush()

    membership = PropertyMember(
        property_id=prop.id,
        user_id=current_user.id,
        role="owner",
        invited_by=current_user.id,
    )
    db.add(membership)
    db.commit()
    db.refresh(prop)

    record_audit_log(
        db,
        action="property.create",
        resource_type="property",
        user_id=current_user.id,
        resource_id=str(prop.id),
    )
    return prop


@router.get("", response_model=list[PropertyResponse])
def list_properties(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Property)
        .join(PropertyMember, PropertyMember.property_id == Property.id)
        .where(PropertyMember.user_id == current_user.id)
    )
    return list(db.scalars(stmt).all())


@router.get("/{property_id}", response_model=PropertyResponse)
def get_property(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    prop, _ = _require_property_member(db, property_id, current_user.id)
    return prop


@router.post(
    "/{property_id}/members",
    response_model=MemberResponse,
    status_code=status.HTTP_201_CREATED,
)
def invite_member(
    property_id: int,
    payload: MemberInvite,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id, owner_only=True)

    target_user = db.scalar(select(User).where(User.email == payload.email))
    if target_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    existing = db.scalar(
        select(PropertyMember).where(
            PropertyMember.property_id == property_id,
            PropertyMember.user_id == target_user.id,
        )
    )
    if existing is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="User is already a member")

    member = PropertyMember(
        property_id=property_id,
        user_id=target_user.id,
        role=payload.role,
        invited_by=current_user.id,
    )
    db.add(member)
    db.commit()
    db.refresh(member)

    record_audit_log(
        db,
        action="property.invite_member",
        resource_type="property",
        user_id=current_user.id,
        resource_id=str(property_id),
        details=f"invited user_id={target_user.id} role={payload.role}",
    )
    return member


@router.post(
    "/{property_id}/rooms",
    response_model=RoomResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_room(
    property_id: int,
    payload: RoomCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)

    room = Room(
        property_id=property_id,
        name=payload.name,
        floor=payload.floor,
        notes=payload.notes,
    )
    db.add(room)
    db.commit()
    db.refresh(room)

    record_audit_log(
        db,
        action="room.create",
        resource_type="room",
        user_id=current_user.id,
        resource_id=str(room.id),
    )
    return room


@router.get("/{property_id}/rooms", response_model=list[RoomResponse])
def list_rooms(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    stmt = select(Room).where(Room.property_id == property_id)
    return list(db.scalars(stmt).all())


class PortalStatePayload(BaseModel):
    state: dict[str, Any] = {}
    updated_at: int = 0


@router.get("/{property_id}/portal-state", response_model=PortalStatePayload)
def get_portal_state(
    property_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    prop, _ = _require_property_member(db, property_id, current_user.id)
    if not prop.portal_state:
        return PortalStatePayload(state={}, updated_at=0)
    try:
        parsed = json.loads(prop.portal_state)
        if isinstance(parsed, dict):
            return PortalStatePayload(
                state=parsed.get("state") if isinstance(parsed.get("state"), dict) else {},
                updated_at=int(parsed.get("updated_at") or 0),
            )
    except Exception:
        pass
    return PortalStatePayload(state={}, updated_at=0)


@router.put("/{property_id}/portal-state", response_model=PortalStatePayload)
def save_portal_state(
    property_id: int,
    payload: PortalStatePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    prop, _ = _require_property_member(db, property_id, current_user.id)
    prev_version = 0
    if prop.portal_state:
        try:
            existing = json.loads(prop.portal_state)
            if isinstance(existing, dict):
                prev_version = int(existing.get("updated_at") or 0)
        except Exception:
            prev_version = 0
    next_version = prev_version + 1
    prop.portal_state = json.dumps(
        {"state": payload.state, "updated_at": next_version}
    )
    db.commit()
    return PortalStatePayload(state=payload.state, updated_at=next_version)
