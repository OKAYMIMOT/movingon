---
type: Directory Index
title: Backend & Database
description: FastAPI routers, SQLAlchemy models, Alembic migrations, and Celery background tasks.
---

# Backend & Database

- **API Entrypoint**: `app/main.py` mounts `auth`, `properties`, `videos`, `inventory`, `valuations`, `listings`, `logistics`, `finance`, and `admin` routers.
- **Models & Migrations**: `app/models.py` + `migrations/versions/0001` through `0010`.
- **Background Worker**: `app/worker.py` (`movingon.process_room_video`).
- **Tests**: `tests/test_health.py`, `test_auth.py`, `test_properties.py`, `test_videos.py`, `test_inventory.py`, `test_valuations.py`, `test_listings.py`, `test_logistics.py`, `test_finance.py`, `test_admin.py`.
