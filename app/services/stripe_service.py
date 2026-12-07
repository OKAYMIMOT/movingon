import hashlib
import hmac
import time
from typing import Any

import httpx

from app.config import settings


def create_checkout_session(
    *,
    property_id: int,
    amount_cents: int | None = None,
    success_url: str,
    cancel_url: str,
    mode: str = "payment",
) -> dict[str, Any]:
    """Create a Stripe Checkout session, or a deterministic local session when unconfigured."""
    fee_cents = amount_cents if amount_cents is not None else settings.stripe_flat_fee_cents
    if not settings.stripe_secret_key:
        session_id = f"cs_test_local_{property_id}_{fee_cents}"
        return {
            "id": session_id,
            "url": f"{success_url}?session_id={session_id}",
            "amount_cents": fee_cents,
            "mode": mode,
            "provider": "local_stub",
        }

    resp = httpx.post(
        "https://api.stripe.com/v1/checkout/sessions",
        auth=(settings.stripe_secret_key, ""),
        data={
            "mode": mode,
            "success_url": success_url,
            "cancel_url": cancel_url,
            "line_items[0][price_data][currency]": "usd",
            "line_items[0][price_data][product_data][name]": "MovingOn Flat-Rate Estate Service",
            "line_items[0][price_data][unit_amount]": str(fee_cents),
            "line_items[0][quantity]": "1",
            "metadata[property_id]": str(property_id),
        },
        timeout=15.0,
    )
    resp.raise_for_status()
    data = resp.json()
    return {
        "id": data["id"],
        "url": data["url"],
        "amount_cents": fee_cents,
        "mode": mode,
        "provider": "stripe",
    }


def verify_stripe_signature(payload: bytes, sig_header: str | None) -> bool:
    """Verify Stripe-Signature header using HMAC-SHA256 when STRIPE_WEBHOOK_SECRET is set."""
    if not settings.stripe_webhook_secret:
        return True
    if not sig_header:
        return False

    parts: dict[str, str] = {}
    for item in sig_header.split(","):
        if "=" in item:
            k, v = item.split("=", 1)
            parts[k.strip()] = v.strip()

    timestamp = parts.get("t")
    signature = parts.get("v1")
    if not timestamp or not signature:
        return False

    try:
        if abs(time.time() - int(timestamp)) > 300:
            return False
    except ValueError:
        return False

    signed_payload = f"{timestamp}.{payload.decode('utf-8')}".encode()
    expected = hmac.new(
        settings.stripe_webhook_secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)
