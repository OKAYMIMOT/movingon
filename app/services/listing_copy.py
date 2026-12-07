from typing import Any


def draft_listing_copy(
    *,
    name: str,
    category: str,
    brand: str | None = None,
    model_number: str | None = None,
    condition: str = "good",
    estimated_value: float | None = None,
    comparable_median: float | None = None,
) -> dict[str, Any]:
    """Generate a ready-to-publish marketplace title, description, and suggested price."""
    title_parts = [p for p in [brand, model_number, name] if p]
    title = " ".join(title_parts)[:80]

    suggested_price = comparable_median if comparable_median is not None else (estimated_value or 25.0)
    desc_lines = [
        f"{title} ({condition} condition).",
        f"Category: {category}.",
    ]
    if brand or model_number:
        desc_lines.append(f"Brand/Model: {' '.join(p for p in [brand, model_number] if p)}.")
    desc_lines.append("Local pickup available. Proceeds support an estate transition.")

    return {
        "title": title,
        "description": " ".join(desc_lines),
        "suggested_price": round(float(suggested_price), 2),
    }
