import json

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import get_current_user, record_audit_log
from app.db import get_db
from app.models import FinancialEntry, User
from app.routers.properties import _require_property_member
from app.services.stripe_service import create_checkout_session, verify_stripe_signature

router = APIRouter(prefix="/billing", tags=["billing"])


class CheckoutRequest(BaseModel):
    property_id: int
    amount_cents: int | None = None
    success_url: str = "http://localhost:3000/portal?payment=success"
    cancel_url: str = "http://localhost:3000/portal?payment=cancelled"
    mode: str = "payment"


@router.post("/checkout-session")
def start_checkout(
    payload: CheckoutRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_property_member(db, payload.property_id, current_user.id)
    session = create_checkout_session(
        property_id=payload.property_id,
        amount_cents=payload.amount_cents,
        success_url=payload.success_url,
        cancel_url=payload.cancel_url,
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
        if property_id_raw is not None:
            amount_cents = int(obj.get("amount_total", 0) or 0)
            entry = FinancialEntry(
                property_id=int(property_id_raw),
                entry_type="service_fee",
                amount=round(amount_cents / 100.0, 2),
                description=f"Stripe {event_type}",
                reference_id=obj.get("id"),
            )
            db.add(entry)
            db.commit()

    return {"received": True, "type": event_type}
