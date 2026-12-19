import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers.admin import router as admin_router
from app.routers.ai_credits import router as ai_credits_router
from app.routers.auth import router as auth_router
from app.routers.billing import router as billing_router
from app.routers.finance import router as finance_router
from app.routers.governance import router as governance_router
from app.routers.harbor_light import router as harbor_light_router
from app.routers.inventory import router as inventory_router
from app.routers.listings import router as listings_router
from app.routers.logistics import router as logistics_router
from app.routers.partners import router as partners_router
from app.routers.pilot import router as pilot_router
from app.routers.properties import router as properties_router
from app.routers.valuations import router as valuations_router
from app.routers.videos import router as videos_router
from app.routers.workflow import router as workflow_router
from app.storage import storage_status

if settings.sentry_dsn:
    try:
        import sentry_sdk

        sentry_sdk.init(dsn=settings.sentry_dsn, environment=settings.app_env)
    except ImportError:
        pass

app = FastAPI(title="MovingOn API", version="0.1.0")

_cors_env = os.getenv(
    "CORS_ORIGINS",
    "https://www.movingonpantry.com,https://movingonpantry.com,https://movingon-nine.vercel.app,http://localhost:3000,http://localhost:3001",
)
_allowed_origins = [o.strip() for o in _cors_env.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(ai_credits_router)
app.include_router(billing_router)
app.include_router(properties_router)
app.include_router(videos_router)
app.include_router(inventory_router)
app.include_router(valuations_router)
app.include_router(listings_router)
app.include_router(logistics_router)
app.include_router(finance_router)
app.include_router(governance_router)
app.include_router(harbor_light_router)
app.include_router(admin_router)
app.include_router(pilot_router)
app.include_router(partners_router)
app.include_router(workflow_router)

@app.get("/health/live", tags=["health"])
def live():
    return {"status": "ok"}

@app.get("/health/ready", tags=["health"])
def ready():
    return {"status": "ok", "environment": settings.app_env, "storage": storage_status()}
