from typing import Any

import httpx

from app.config import settings


def publish_to_marketplace(
    *,
    platform: str,
    listing_id: int,
    title: str,
    description: str,
    price: float,
) -> dict[str, Any]:
    """Publish a listing to the target marketplace, falling back to local stub when unconfigured."""
    normalized = platform.lower().strip()

    if normalized == "ebay" and settings.ebay_oauth_token:
        resp = httpx.post(
            "https://api.ebay.com/sell/inventory/v1/offer",
            headers={"Authorization": f"Bearer {settings.ebay_oauth_token}"},
            json={
                "sku": f"movingon-{listing_id}",
                "marketplaceId": "EBAY_US",
                "format": "FIXED_PRICE",
                "listingDescription": description,
                "pricingSummary": {"price": {"value": f"{price:.2f}", "currency": "USD"}},
            },
            timeout=15.0,
        )
        resp.raise_for_status()
        data = resp.json()
        return {
            "platform": "ebay",
            "external_id": data.get("offerId", f"ebay-{listing_id}"),
            "external_url": f"https://www.ebay.com/itm/{data.get('offerId', listing_id)}",
            "mode": "live",
        }

    if normalized in {"facebook", "facebook_marketplace"} and settings.meta_graph_token:
        resp = httpx.post(
            "https://graph.facebook.com/v20.0/me/marketplace_listings",
            headers={"Authorization": f"Bearer {settings.meta_graph_token}"},
            json={"name": title, "description": description, "price": round(price * 100)},
            timeout=15.0,
        )
        resp.raise_for_status()
        data = resp.json()
        return {
            "platform": "facebook",
            "external_id": data.get("id", f"fb-{listing_id}"),
            "external_url": f"https://www.facebook.com/marketplace/item/{data.get('id', listing_id)}",
            "mode": "live",
        }

    return {
        "platform": normalized,
        "external_id": f"{normalized}-{listing_id}",
        "external_url": f"https://movingon.local/listings/{normalized}/{listing_id}",
        "mode": "local_stub",
    }
