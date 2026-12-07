from datetime import UTC, datetime, timedelta


def build_pickup_ics(
    *,
    pickup_id: int,
    property_id: int,
    scheduled_at: datetime,
    location: str | None = None,
    summary: str = "MovingOn Estate Item Pickup",
) -> str:
    """Generate an RFC 5545 iCalendar (.ics) invite for a scheduled pickup."""
    dt_start = scheduled_at.astimezone(UTC) if scheduled_at.tzinfo else scheduled_at.replace(tzinfo=UTC)
    dt_end = dt_start + timedelta(hours=1)
    fmt = "%Y%m%dT%H%M%SZ"
    loc = (location or f"Property #{property_id}").replace("\n", " ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//MovingOn//Estate Liquidation//EN",
        "BEGIN:VEVENT",
        f"UID:pickup-{pickup_id}@movingon.local",
        f"DTSTAMP:{datetime.now(UTC).strftime(fmt)}",
        f"DTSTART:{dt_start.strftime(fmt)}",
        f"DTEND:{dt_end.strftime(fmt)}",
        f"SUMMARY:{summary}",
        f"LOCATION:{loc}",
        f"DESCRIPTION:Scheduled pickup #{pickup_id} for property #{property_id}.",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"
