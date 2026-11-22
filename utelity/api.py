"""Read-only HTTP API for events students can see."""

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from threading import Lock
from time import monotonic
from urllib.parse import urlencode


from fastapi import FastAPI, HTTPException

from .youth_hcmute import Event, fetch_upcoming_events


app = FastAPI(title="Utelity API")
logger = logging.getLogger("uvicorn.error")
_cache_lock = Lock()
_cached_events: list[Event] = []
_cache_expires_at = 0.0


def _upcoming_events() -> list[Event]:
    global _cached_events, _cache_expires_at

    with _cache_lock:
        if monotonic() >= _cache_expires_at:
            _cached_events = fetch_upcoming_events(datetime.now(timezone.utc))
            _cache_expires_at = monotonic() + 30
        return _cached_events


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
    event_time_text: str | None
    expires_at: datetime | None = None
    registration_time_text: str | None = None


@app.get("/events", response_model=list[PublicEvent])
def get_events() -> list[PublicEvent]:
    """Fetch upcoming, active events directly from Youth HCMUTE."""
    try:
        events = _upcoming_events()
    except (OSError, ValueError) as error:
        logger.error("Youth HCMUTE event request failed (%s).", type(error).__name__)
        raise HTTPException(status_code=503, detail="Event source is unavailable.") from None

    now = datetime.now(timezone.utc)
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
            event_time_text=event.event_time_text,
        )
        for event in events
        if event.event_starts_at is not None and event.event_starts_at > now
    ]
