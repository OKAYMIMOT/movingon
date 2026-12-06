from celery import Celery

from app.config import settings
from app.db import SessionLocal
from app.models import RoomVideo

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

        # Frame extraction & AI object identification will plug in here in Milestone 5
        video.status = "processed"
        db.commit()
        return {"status": "processed", "video_id": video_id}
    finally:
        db.close()
celery_app.conf.update(task_serializer="json", accept_content=["json"], result_serializer="json")

@celery_app.task
def ping() -> str:
    return "pong"
