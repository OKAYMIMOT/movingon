from celery import Celery

from app.config import settings
from app.db import SessionLocal
from app.models import InventoryItem, RoomVideo
from app.services.vision import detect_objects_in_video

celery_app = Celery("movingon", broker=settings.redis_url, backend=settings.redis_url)


@celery_app.task(name="movingon.process_room_video")
def process_room_video(video_id: int) -> dict:
    db = SessionLocal()
    try:
        video = db.get(RoomVideo, video_id)
        if video is None:
            return {"status": "not_found", "video_id": video_id}
        video.status = "processing"
        db.commit()

        detections = detect_objects_in_video(video.storage_key)
        for det in detections:
            db.add(
                InventoryItem(
                    property_id=video.property_id,
                    room_id=video.room_id,
                    name=det.name,
                    category=det.category,
                    brand=det.brand,
                    condition=det.condition,
                    confidence_score=det.confidence_score,
                    estimated_value=det.estimated_value,
                    requires_human_review=det.requires_human_review,
                )
            )

        video.status = "processed"
        db.commit()
        return {"status": "processed", "video_id": video_id, "items_detected": len(detections)}
    finally:
        db.close()
celery_app.conf.update(task_serializer="json", accept_content=["json"], result_serializer="json")

@celery_app.task
def ping() -> str:
    return "pong"
