"""Read-only HTTP API for events students can see."""

import json
import logging
import os
import re
import sqlite3
import unicodedata
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timezone
from threading import Lock
from time import monotonic
from urllib.parse import urlencode

from tools.scraper.scraper import VIETNAM, post_url, prune_state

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


def _title_key(title: str, day: str | None) -> tuple[str, str] | None:
    title = re.sub(r"^[^\w\[]*\[(?:chính thức )?mở (?:cổng|đơn) đăng ký\]\W*", "", title, flags=re.I)
    words = " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", title).casefold()))
    return (words, day) if day and len(words.split()) >= 4 else None


def _read_facebook_events(now: datetime) -> list[dict]:
    path = os.getenv("UTELITY_SCRAPER_DB")
    if not path:
        return []
    try:
        with closing(sqlite3.connect(path, timeout=0.2)) as connection, connection:
            local_now = now.astimezone(VIETNAM)
            prune_state(connection, local_now)
            return [json.loads(row[0]) for row in connection.execute(
                "SELECT payload FROM scraper_events WHERE expires_on > ? ORDER BY expires_on",
                (local_now.isoformat(),),
            )]
    except (sqlite3.Error, ValueError) as error:
        logger.warning("Facebook event snapshot unavailable (%s).", type(error).__name__)
        return []


def _merge_facebook(youth: list[PublicEvent], records: list[dict]) -> list[PublicEvent]:
    urls = {}
    titles = {}
    for item in youth:
        if item.announcement_url:
            url = post_url(item.announcement_url)
            if url:
                urls[url] = item
        day = item.event_starts_at.astimezone(VIETNAM).date().isoformat() if item.event_starts_at else None
        key = _title_key(item.title, day)
        if key:
            titles.setdefault(key, []).append(item)
    merged = list(youth)
    for record in records:
        if record.get("benefit") not in {"Điểm rèn luyện", "Điểm CTXH"}:
            continue
        event = record["event"]
        title = event["title_candidate"]
        url = record["post_url"]
        key = _title_key(title, event["event_date"])
        candidates = titles.get(key, [])
        existing = urls.get(url) or (candidates[0] if len(candidates) == 1 else None)
        forms = record["form_urls"]
        registration = forms[0] if len(forms) == 1 else None
        if existing:
            existing.announcement_url = existing.announcement_url or url
            existing.registration_url = existing.registration_url or registration
            existing.participation_benefits = existing.participation_benefits or record["benefit"]
            continue
        start = event["event_starts_at"]
        deadline = record.get("registration_ends_at")
        # The snapshot expiry can be earlier than the stated signup deadline.
        cutoff = record["expires_at"]
        merged.append(PublicEvent(
            source="facebook", source_event_id=url, title=title,
            announcement_url=url, registration_starts_at=None,
            registration_ends_at=datetime.fromisoformat(deadline) if deadline else None,
            event_starts_at=datetime.fromisoformat(start) if start else None,
            event_ends_at=None, participation_benefits=record["benefit"],
            cover_image_url=None, rules_url=None, registration_url=registration,
            source_event_url=url, event_time_text=event["timing_text"],
            expires_at=datetime.fromisoformat(cutoff),
            registration_time_text=record.get("registration_time_text"),
        ))
    return merged


@app.get("/events", response_model=list[PublicEvent])
def get_events() -> list[PublicEvent]:
    """Fetch upcoming, active events directly from Youth HCMUTE."""
    try:
        events = _upcoming_events()
    except (OSError, ValueError) as error:
        logger.error("Youth HCMUTE event request failed (%s).", type(error).__name__)
        raise HTTPException(status_code=503, detail="Event source is unavailable.") from None

    now = datetime.now(timezone.utc)
    youth = [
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
    return _merge_facebook(youth, _read_facebook_events(now))
