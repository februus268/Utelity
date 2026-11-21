"""Normalize saved Youth HCMUTE event pages for the Utelity prototype."""

import json
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


@dataclass(frozen=True)
class Event:
    source: str
    source_event_id: str
    title: str
    approved: bool
    active: bool
    benefit_evidence: str | None
    announcement_url: str | None
    registration_starts_at: datetime | None
    registration_ends_at: datetime | None
    event_starts_at: datetime | None
    event_ends_at: datetime | None
    source_updated_at: datetime | None
    cover_image_url: str | None = None
    rules_url: str | None = None
    registration_url: str | None = None
    event_time_text: str | None = None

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


def _event_links(description: str | None) -> tuple[str | None, str | None]:
    if not description:
        return None, None

    rules_url = registration_url = None
    for match in re.finditer(
        r"(?im)^[^\w\r\n]*(thể lệ|(?:form|link|đường dẫn) đăng ký|"
        r"đăng ký(?: tham gia)?|cách thức đăng ký)\b[^:\r\n]*:[ \t]*(?:\r?\n[ \t]*)?"
        r"(https?://[^\s<>]+)",
        description,
    ):
        label, raw_url = match.groups()
        url = raw_url.rstrip(".,;!?)]*")
        try:
            parsed = urlsplit(url)
            if not parsed.hostname or parsed.username is not None:
                continue
        except ValueError:
            continue
        if label.casefold() == "thể lệ":
            rules_url = rules_url or url
        else:
            registration_url = registration_url or url
    return rules_url, registration_url


def _explicit_event_time(description: str | None) -> str | None:
    if not description:
        return None

    clock = r"(?:[01]?\d|2[0-3])(?:[gGhH:][0-5]\d|[gGhH](?!\d))"
    for match in re.finditer(r"(?im)^[^\w\r\n]*thời gian[ \t]*:[ \t]*([^\r\n]+)", description):
        time = re.search(rf"(?<!\w){clock}(?:[ \t]*(?:[-–—]|đến|tới)[ \t]*{clock})?(?!\w)", match[1], re.I)
        if time:
            return time[0]
    return None


def normalize_event(record: dict) -> Event:
    event_id = _optional_text(record.get("id"))
    title = _optional_text(record.get("tenChuongTrinh"))
    if not event_id or not title:
        raise ValueError("Event requires an id and title")

    approved = record.get("daDuyet") is True
    active = record.get("trangThai") is True
    evidence = _optional_text(record.get("quyenLoiThamGia"))
    description = _optional_text(record.get("moTa"))
    rules_url, registration_url = _event_links(description)
    cover_id = _optional_text(record.get("anhBia"))
    cover_image_url = None
    if cover_id and re.fullmatch(r"[0-9a-fA-F]{24}", cover_id):
        cover_image_url = f"https://api.hcmute.edu.vn:8443/zuul/youth-hcmute/rest/file/view/{cover_id}"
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
        benefit_evidence=evidence,
        announcement_url=_optional_text(record.get("linkTruyenThong")),
        registration_starts_at=registration_start,
        registration_ends_at=registration_end,
        event_starts_at=event_start,
        event_ends_at=event_end,
        source_updated_at=updated_at,
        cover_image_url=cover_image_url,
        rules_url=rules_url,
        registration_url=registration_url,
        event_time_text=_explicit_event_time(description),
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


def fetch_pages(*, starts_at_desc: bool = False) -> Iterator[dict]:
    """Read a bounded set of public Youth HCMUTE pages for one catalog snapshot."""
    endpoint = "https://api.hcmute.edu.vn:8443/youth-hcmute/rest/chuong-trinh/paging"
    body = json.dumps({"search": "", "nguoiTao": ""}).encode("utf-8")

    for index in range(20):
        params = urlencode({
            "page": index,
            "size": 10 if starts_at_desc else 50,
            "search": "",
            "sort": "desc" if starts_at_desc else "",
            "column": "thoiGianDienRa.thoiGianBatDau" if starts_at_desc else "",
        })
        request = Request(
            f"{endpoint}?{params}",
            data=body,
            headers={"Accept": "application/json", "Content-Type": "application/json"},
            method="POST",
        )
        with urlopen(request, timeout=15) as response:
            page = json.loads(response.read(4 * 1024 * 1024))
        if not isinstance(page, dict) or not isinstance(page.get("content"), list):
            raise ValueError("Youth HCMUTE did not return an event page.")
        if page.get("number", index) != index:
            raise ValueError("Youth HCMUTE returned an unexpected page number.")
        total_pages = page.get("totalPages")
        if type(total_pages) is not int or total_pages < 0 or (not starts_at_desc and total_pages > 20):
            raise ValueError("Youth HCMUTE returned an unsupported page count (limit: 20).")

        yield page

        if page.get("last") is True or index + 1 >= total_pages:
            return
    raise ValueError("Youth HCMUTE pagination exceeded the 20-page preview limit.")


def fetch_upcoming_events(now: datetime) -> list[Event]:
    """Read start times in descending order and confirm the cutoff with two dated events."""
    pages = []
    previous = None
    started_count = 0
    for page in fetch_pages(starts_at_desc=True):
        pages.append(page)
        starts = (_window(row, "thoiGianDienRa")[0] for row in page["content"])
        for start in starts:
            if start is None:
                continue
            if previous is not None and start > previous:
                raise ValueError("Youth HCMUTE returned dates out of descending order.")
            previous = start
            if start <= now:
                started_count += 1
        if started_count >= 2:
            break

    return sorted(
        (
            event for event in normalize_pages(pages).values()
            if event.approved and event.active
            and event.event_starts_at is not None and event.event_starts_at > now
        ),
        key=lambda event: (event.event_starts_at, event.source_event_id),
    )
