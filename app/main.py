from fastapi import FastAPI

from app.config import settings
from app.storage import storage_status

app = FastAPI(title="MovingOn API", version="0.1.0")

@app.get("/health/live", tags=["health"])
def live():
    return {"status": "ok"}

@app.get("/health/ready", tags=["health"])
def ready():
    return {"status": "ok", "environment": settings.app_env, "storage": storage_status()}
