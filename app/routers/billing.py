import json

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.config import settings
from app.db import get_db
from app.models import FinancialEntry, Property, User
from app.routers.properties import _require_property_member
from app.services.stripe_service import create_checkout_session, verify_stripe_signature

router = APIRouter(prefix="/billing", tags=["billing"])


class CheckoutRequest(BaseModel):
    property_id: int
    amount_cents: int | None = None
    success_url: str | None = None
    cancel_url: str | None = None
    mode: str = "payment"


class PassCheckoutRequest(BaseModel):
    tier: str = "estate_pass"  # "estate_pass" ($29) or "pro" ($499)
    property_id: int | None = None
    success_url: str | None = None
    cancel_url: str | None = None


def _default_web_url(path: str) -> str:
    return f"{settings.app_web_url.rstrip('/')}{path}"


@router.post("/checkout-session")
def start_checkout(
    payload: CheckoutRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, payload.property_id, current_user.id)
    session = create_checkout_session(
        property_id=payload.property_id,
        user_id=current_user.id,
        tier="pro",
        product_name="MovingOn Flat-Rate Estate Service",
        amount_cents=payload.amount_cents,
        success_url=payload.success_url or _default_web_url("/portal?payment=success"),
        cancel_url=payload.cancel_url or _default_web_url("/portal?payment=cancelled"),
        mode=payload.mode,
    )
    record_audit_log(
        db,
        user_id=current_user.id,
        action="billing.checkout_created",
        resource_type="property",
        resource_id=str(payload.property_id),
        details=f"session={session['id']} provider={session['provider']}",
    )
    db.commit()
    return session


@router.post("/pass-checkout")
def start_pass_checkout(
    payload: PassCheckoutRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    tier = payload.tier.strip().lower()
    if tier not in {"estate_pass", "pro"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="tier must be 'estate_pass' or 'pro'",
        )
    if payload.property_id is not None:
        _require_property_member(db, payload.property_id, current_user.id)

    amount_cents = (
        settings.stripe_flat_fee_cents if tier == "pro" else settings.stripe_estate_pass_cents
    )
    product_name = (
        "MovingOn Full-Service Estate Pass" if tier == "pro" else "MovingOn Estate Pass (Whole Home)"
    )
    session = create_checkout_session(
        property_id=payload.property_id,
        user_id=current_user.id,
        tier=tier,
        product_name=product_name,
        amount_cents=amount_cents,
        success_url=payload.success_url or _default_web_url("/portal?payment=success"),
        cancel_url=payload.cancel_url or _default_web_url("/portal?payment=cancelled"),
    )
    record_audit_log(
        db,
        user_id=current_user.id,
        action="billing.pass_checkout_created",
        resource_type="user",
        resource_id=str(current_user.id),
        details=f"tier={tier} session={session['id']} provider={session['provider']}",
    )
    db.commit()
    return session


def _unlock_user_credits(db: Session, user: User, tier: str) -> None:
    if tier == "pro":
        user.plan_tier = "pro"
    else:
        user.plan_tier = "estate_pass"
        user.scans_remaining = int(user.scans_remaining or 0) + 300
        user.enhancements_remaining = int(user.enhancements_remaining or 0) + 150
        user.price_checks_remaining = int(user.price_checks_remaining or 0) + 200
        user.listings_remaining = int(user.listings_remaining or 0) + 300
    record_audit_log(
        db,
        user_id=user.id,
        action="billing.credits_unlocked",
        resource_type="user",
        resource_id=str(user.id),
        details=f"tier={user.plan_tier} scans={user.scans_remaining} enhancements={user.enhancements_remaining}",
    )


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    if not verify_stripe_signature(raw_body, stripe_signature):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Stripe signature")

    event = json.loads(raw_body.decode("utf-8"))
    event_type = event.get("type", "")
    if event_type in {"checkout.session.completed", "invoice.paid"}:
        obj = event.get("data", {}).get("object", {})
        metadata = obj.get("metadata", {})
        property_id_raw = metadata.get("property_id")
        user_id_raw = metadata.get("user_id")
        tier = str(metadata.get("tier") or "estate_pass").strip().lower()

        target_user: User | None = None
        if user_id_raw is not None:
            target_user = db.get(User, int(user_id_raw))

        if property_id_raw is not None:
            prop_id = int(property_id_raw)
            amount_cents = int(obj.get("amount_total", 0) or 0)
            entry = FinancialEntry(
                property_id=prop_id,
                entry_type="service_fee",
                amount=round(amount_cents / 100.0, 2),
                description=f"Stripe {event_type}",
                reference_id=obj.get("id"),
            )
            db.add(entry)
            if target_user is None:
                prop = db.get(Property, prop_id)
                if prop is not None:
                    target_user = db.get(User, prop.owner_id)

        if target_user is not None:
            _unlock_user_credits(db, target_user, tier)

        db.commit()

    return {"received": True, "type": event_type}
