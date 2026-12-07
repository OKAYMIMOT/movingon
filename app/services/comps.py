from statistics import median
from typing import Any

import httpx

from app.config import settings


def fetch_sold_comparables(
    *,
    query: str,
    brand: str | None = None,
    model_number: str | None = None,
    limit: int = 5,
) -> dict[str, Any]:
    """Fetch recent comparable sales from eBay when configured, or return a local fallback."""
    search_terms = " ".join(part for part in [brand, model_number, query] if part).strip()

    if settings.ebay_oauth_token and search_terms:
        resp = httpx.get(
            "https://api.ebay.com/buy/browse/v1/item_summary/search",
            headers={"Authorization": f"Bearer {settings.ebay_oauth_token}"},
            params={"q": search_terms, "limit": str(limit)},
            timeout=15.0,
        )
        if resp.status_code == 200:
            items = resp.json().get("itemSummaries", [])
            prices = [
                float(item["price"]["value"])
                for item in items
                if isinstance(item.get("price", {}).get("value"), (str, int, float))
            ]
            if prices:
                return {
                    "query": search_terms,
                    "source": "ebay_live",
                    "sample_size": len(prices),
                    "median_price": round(median(prices), 2),
                    "min_price": round(min(prices), 2),
                    "max_price": round(max(prices), 2),
                }

    return {
        "query": search_terms or query,
        "source": "local_heuristic",
        "sample_size": 0,
        "median_price": None,
        "min_price": None,
        "max_price": None,
    }
