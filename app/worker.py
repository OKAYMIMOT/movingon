from celery import Celery
from sqlalchemy import select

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


@celery_app.task(name="movingon.publish_listing_to_marketplace")
def publish_listing_to_marketplace(listing_id: int) -> dict:
    """Publish a single MarketplaceListing to its target marketplace in the background."""
    from app.models import MarketplaceListing

    db = SessionLocal()
    try:
        listing = db.scalar(select(MarketplaceListing).where(MarketplaceListing.id == listing_id))
        if listing is None:
            return {"status": "not_found", "listing_id": listing_id}

        from app.services.marketplace import publish_to_marketplace

        result = publish_to_marketplace(
            platform=listing.platform,
            listing_id=listing.id,
            title=listing.title,
            description=listing.description or "",
            price=float(listing.price or 0.0),
        )
        listing.external_id = listing.external_id or result["external_id"]
        listing.external_url = listing.external_url or result["external_url"]
        listing.status = "published"
        db.commit()
        return {"status": "published", "listing_id": listing_id, "platform": listing.platform}
    finally:
        db.close()
