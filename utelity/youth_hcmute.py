"""Normalize saved Youth HCMUTE event pages for the Utelity prototype."""

import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum


class ReviewStatus(str, Enum):
    VERIFIED = "verified"
    NEEDS_REVIEW = "needs_review"
    REJECTED = "rejected"


@dataclass(frozen=True)
class Event:
    source: str
    source_event_id: str
    title: str
    approved: bool
    active: bool
    review_status: ReviewStatus
    benefit_evidence: str | None
    announcement_url: str | None
    registration_starts_at: datetime | None
    registration_ends_at: datetime | None
    event_starts_at: datetime | None
    event_ends_at: datetime | None
    source_updated_at: datetime | None

    @property
    def identity(self) -> tuple[str, str]:
        return self.source, self.source_event_id


def _optional_text(value: object) -> str | None:
    return value.strip() or None if isinstance(value, str) else None


def _utc(value: object) -> datetime | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("Expected an ISO 8601 timestamp or null")
    timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if timestamp.tzinfo is None:
        raise ValueError("Source timestamp must include a UTC offset")
    return timestamp.astimezone(timezone.utc)


def _window(record: dict, field: str) -> tuple[datetime | None, datetime | None]:
    window = record.get(field)
    if window is None:
        return None, None
    if not isinstance(window, dict):
        raise ValueError(f"Expected an object or null for {field}")
    return _utc(window.get("thoiGianBatDau")), _utc(window.get("thoiGianKetThuc"))


def _review_status(approved: bool, active: bool, evidence: str | None) -> ReviewStatus:
    if not approved or not active:
        return ReviewStatus.REJECTED
    if evidence is None:
        return ReviewStatus.NEEDS_REVIEW

    normalized = " ".join(unicodedata.normalize("NFC", evidence).casefold().split())
    if "điểm rèn luyện" in normalized or "đrl" in normalized:
        return ReviewStatus.NEEDS_REVIEW
    return ReviewStatus.REJECTED


def normalize_event(record: dict) -> Event:
    event_id = _optional_text(record.get("id"))
    title = _optional_text(record.get("tenChuongTrinh"))
    if not event_id or not title:
        raise ValueError("Event requires an id and title")

    approved = record.get("daDuyet") is True
    active = record.get("trangThai") is True
    evidence = _optional_text(record.get("quyenLoiThamGia"))
    registration_start, registration_end = _window(record, "thoiGianDangKy")
    event_start, event_end = _window(record, "thoiGianDienRa")
    updated_at = _utc(record.get("lastModifiedDate"))
    if updated_at is None:
        updated_at = _utc(record.get("creationDate"))

    return Event(
        source="youth_hcmute",
        source_event_id=event_id,
        title=title,
        approved=approved,
        active=active,
        review_status=_review_status(approved, active, evidence),
        benefit_evidence=evidence,
        announcement_url=_optional_text(record.get("linkTruyenThong")),
        registration_starts_at=registration_start,
        registration_ends_at=registration_end,
        event_starts_at=event_start,
        event_ends_at=event_end,
        source_updated_at=updated_at,
    )


def normalize_pages(pages: Iterable[dict]) -> dict[tuple[str, str], Event]:
    """Keep the newest event per source ID. For equal dates, keep the last record."""
    events: dict[tuple[str, str], Event] = {}
    undated = datetime.min.replace(tzinfo=timezone.utc)
    for page in pages:
        if not isinstance(page, dict) or not isinstance(page.get("content"), list):
            raise ValueError("Expected a page object with a content array")
        for record in page["content"]:
            if not isinstance(record, dict):
                raise ValueError("Expected an event object")
            event = normalize_event(record)
            previous = events.get(event.identity)
            if previous is None or (
                (event.source_updated_at or undated) >= (previous.source_updated_at or undated)
            ):
                events[event.identity] = event
    return events
