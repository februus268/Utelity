"""Read-only HTTP API for events students can see."""

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlencode

from fastapi import FastAPI, HTTPException

from .youth_hcmute import fetch_upcoming_events


app = FastAPI(title="Utelity API")
logger = logging.getLogger("uvicorn.error")


@dataclass
class PublicEvent:
    source: str
    source_event_id: str
    title: str
    announcement_url: str | None
    registration_starts_at: datetime | None
    registration_ends_at: datetime | None
    event_starts_at: datetime | None
    event_ends_at: datetime | None
    participation_benefits: str | None
    cover_image_url: str | None
    rules_url: str | None
    registration_url: str | None
    source_event_url: str


@app.get("/events", response_model=list[PublicEvent])
def get_events() -> list[PublicEvent]:
    """Fetch upcoming, active events directly from Youth HCMUTE."""
    try:
        events = fetch_upcoming_events(datetime.now(timezone.utc))
    except (OSError, ValueError) as error:
        logger.error("Youth HCMUTE event request failed (%s).", type(error).__name__)
        raise HTTPException(status_code=503, detail="Event source is unavailable.") from None

    return [
        PublicEvent(
            source=event.source,
            source_event_id=event.source_event_id,
            title=event.title,
            announcement_url=event.announcement_url,
            registration_starts_at=event.registration_starts_at,
            registration_ends_at=event.registration_ends_at,
            event_starts_at=event.event_starts_at,
            event_ends_at=event.event_ends_at,
            participation_benefits=event.benefit_evidence,
            cover_image_url=event.cover_image_url,
            rules_url=event.rules_url,
            registration_url=event.registration_url,
            source_event_url="https://youth.hcmute.edu.vn/?" + urlencode({"ct": event.source_event_id}),
        )
        for event in events
    ]
