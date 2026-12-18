from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings
from app.db import get_db
from app.models import AiUsageEvent, User, UserRole

router = APIRouter(prefix="/ai", tags=["ai-credits"])

ACTION_TO_COLUMN: dict[str, str] = {
    "identify": "scans_remaining",
    "enhance_photo": "enhancements_remaining",
    "price_check": "price_checks_remaining",
    "marketplace_listing": "listings_remaining",
    "marketplace_reply": "listings_remaining",
}

ACTION_ESTIMATED_COST_CENTS: dict[str, int] = {
    "identify": 1,
    "enhance_photo": 4,
    "price_check": 1,
    "marketplace_listing": 1,
    "marketplace_reply": 1,
}


class ConsumeCreditRequest(BaseModel):
    action: str


class CreditBalanceResponse(BaseModel):
    plan_tier: str
    is_beta_unlimited: bool
    scans_remaining: int
    enhancements_remaining: int
    price_checks_remaining: int
    listings_remaining: int


class ConsumeCreditResponse(BaseModel):
    allowed: bool
    action: str
    plan_tier: str
    remaining: int | None
    unlimited: bool


@router.get("/credits", response_model=CreditBalanceResponse)
def get_credits(current_user: User = Depends(get_current_user)):
    return CreditBalanceResponse(
        plan_tier=current_user.plan_tier,
        is_beta_unlimited=current_user.is_beta_unlimited or current_user.role == UserRole.ADMIN,
        scans_remaining=current_user.scans_remaining,
        enhancements_remaining=current_user.enhancements_remaining,
        price_checks_remaining=current_user.price_checks_remaining,
        listings_remaining=current_user.listings_remaining,
    )


@router.post("/consume-credit", response_model=ConsumeCreditResponse)
def consume_credit(
    payload: ConsumeCreditRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    action = payload.action.strip().lower()
    if action not in ACTION_TO_COLUMN:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported AI action: {action}",
        )

    is_unlimited = (
        current_user.role == UserRole.ADMIN
        or current_user.is_beta_unlimited
        or current_user.plan_tier == "pro"
    )
    cost_cents = ACTION_ESTIMATED_COST_CENTS[action]

    if is_unlimited:
        db.add(
            AiUsageEvent(
                user_id=current_user.id,
                action=action,
                plan_tier=current_user.plan_tier,
                estimated_cost_cents=cost_cents,
            )
        )
        db.commit()
        return ConsumeCreditResponse(
            allowed=True,
            action=action,
            plan_tier=current_user.plan_tier,
            remaining=None,
            unlimited=True,
        )

    col_name = ACTION_TO_COLUMN[action]
    current_balance = int(getattr(current_user, col_name, 0) or 0)
    if current_balance <= 0:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail={
                "code": "CREDIT_LIMIT_REACHED",
                "action": action,
                "plan_tier": current_user.plan_tier,
                "upgrade_required": True,
                "checkout_endpoint": "/billing/pass-checkout",
                "estate_pass_price_cents": settings.stripe_estate_pass_cents,
                "message": "You have used your free allowance for this feature. Purchase a MovingOn Estate Pass to unlock your whole home.",
            },
        )

    # Hard lifetime $20 total free-tier cap (plus optional daily cap). Paid users bypass this completely.
    if current_user.plan_tier == "free":
        if settings.total_free_ai_cap_cents > 0:
            total_free_spent = (
                db.scalar(
                    select(func.coalesce(func.sum(AiUsageEvent.estimated_cost_cents), 0)).where(
                        AiUsageEvent.plan_tier == "free"
                    )
                )
                or 0
            )
            if int(total_free_spent) + cost_cents > settings.total_free_ai_cap_cents:
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail={
                        "code": "FREE_BUDGET_REACHED",
                        "action": action,
                        "plan_tier": current_user.plan_tier,
                        "upgrade_required": True,
                        "checkout_endpoint": "/billing/pass-checkout",
                        "estate_pass_price_cents": settings.stripe_estate_pass_cents,
                        "message": "MovingOn's free community AI budget ($20 total) has been reached. Purchase a MovingOn Estate Pass via Stripe to unlock your whole estate sale.",
                    },
                )
        now = datetime.now(UTC)
        if settings.daily_free_ai_cap_cents > 0:
            day_start = now - timedelta(hours=24)
            daily_spent = (
                db.scalar(
                    select(func.coalesce(func.sum(AiUsageEvent.estimated_cost_cents), 0)).where(
                        AiUsageEvent.plan_tier == "free",
                        AiUsageEvent.created_at >= day_start,
                    )
                )
                or 0
            )
            if int(daily_spent) + cost_cents > settings.daily_free_ai_cap_cents:
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail={
                        "code": "DAILY_CAP_REACHED",
                        "action": action,
                        "plan_tier": current_user.plan_tier,
                        "upgrade_required": True,
                        "checkout_endpoint": "/billing/pass-checkout",
                        "estate_pass_price_cents": settings.stripe_estate_pass_cents,
                        "message": "MovingOn's daily free AI budget has been reached. Purchase a MovingOn Estate Pass via Stripe to continue immediately, or try again tomorrow.",
                    },
                )

    new_balance = current_balance - 1
    setattr(current_user, col_name, new_balance)
    db.add(
        AiUsageEvent(
            user_id=current_user.id,
            action=action,
            plan_tier=current_user.plan_tier,
            estimated_cost_cents=cost_cents,
        )
    )
    db.commit()
    return ConsumeCreditResponse(
        allowed=True,
        action=action,
        plan_tier=current_user.plan_tier,
        remaining=new_balance,
        unlimited=False,
    )
