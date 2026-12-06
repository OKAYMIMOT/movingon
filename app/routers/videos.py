import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import Room, RoomVideo, User
from app.routers.properties import _require_property_member
from app.storage import create_presigned_upload_url
from app.worker import process_room_video

router = APIRouter(
    prefix="/properties/{property_id}/rooms/{room_id}/videos",
    tags=["videos"],
)


class VideoUploadCreate(BaseModel):
    filename: str
    content_type: str = "video/mp4"
    duration_seconds: int | None = None


class VideoResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    property_id: int
    room_id: int
    s3_key: str
    filename: str
    content_type: str
    status: str
    duration_seconds: int | None
    frame_count: int | None


class VideoUploadResponse(BaseModel):
    video: VideoResponse
    upload_url: str


def _require_room(db: Session, property_id: int, room_id: int) -> Room:
    room = db.scalar(
        select(Room).where(Room.id == room_id, Room.property_id == property_id)
    )
    if room is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Room not found")
    return room


@router.post("", response_model=VideoUploadResponse, status_code=status.HTTP_201_CREATED)
def create_video_upload(
    property_id: int,
    room_id: int,
    payload: VideoUploadCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    _require_room(db, property_id, room_id)

    s3_key = f"properties/{property_id}/rooms/{room_id}/{uuid.uuid4()}-{payload.filename}"
    video = RoomVideo(
        property_id=property_id,
        room_id=room_id,
        uploaded_by=current_user.id,
        s3_key=s3_key,
        filename=payload.filename,
        content_type=payload.content_type,
        duration_seconds=payload.duration_seconds,
        status="pending_upload",
    )
    db.add(video)
    db.commit()
    db.refresh(video)

    upload_url = create_presigned_upload_url(s3_key, content_type=payload.content_type)
    record_audit_log(
        db,
        action="video.upload_init",
        resource_type="room_video",
        user_id=current_user.id,
        resource_id=str(video.id),
    )
    return VideoUploadResponse(video=VideoResponse.model_validate(video), upload_url=upload_url)


@router.post("/{video_id}/complete", response_model=VideoResponse)
def complete_video_upload(
    property_id: int,
    room_id: int,
    video_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    _require_room(db, property_id, room_id)

    video = db.scalar(
        select(RoomVideo).where(
            RoomVideo.id == video_id,
            RoomVideo.property_id == property_id,
            RoomVideo.room_id == room_id,
        )
    )
    if video is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")

    video.status = "uploaded"
    db.commit()
    db.refresh(video)

    process_room_video.delay(video.id)
    record_audit_log(
        db,
        action="video.upload_complete",
        resource_type="room_video",
        user_id=current_user.id,
        resource_id=str(video.id),
    )
    return video


@router.get("", response_model=list[VideoResponse])
def list_room_videos(
    property_id: int,
    room_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, property_id, current_user.id)
    _require_room(db, property_id, room_id)

    stmt = select(RoomVideo).where(
        RoomVideo.property_id == property_id,
        RoomVideo.room_id == room_id,
    )
    return list(db.scalars(stmt).all())
