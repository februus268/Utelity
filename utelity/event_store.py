"""Store normalized events and import a saved JSON fixture into PostgreSQL."""

import argparse
import json
import os
from collections.abc import Iterable
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

from .youth_hcmute import Event, fetch_pages, normalize_pages


UPSERT_EVENT = """
INSERT INTO public.events AS stored (
    source, source_event_id, title, approved, active, announcement_url,
    registration_starts_at, registration_ends_at, event_starts_at,
    event_ends_at, source_updated_at, benefit_evidence
) VALUES (
    %(source)s, %(source_event_id)s, %(title)s, %(approved)s, %(active)s,
    %(announcement_url)s, %(registration_starts_at)s, %(registration_ends_at)s,
    %(event_starts_at)s, %(event_ends_at)s, %(source_updated_at)s,
    %(benefit_evidence)s
)
ON CONFLICT (source, source_event_id) DO UPDATE SET
    title = EXCLUDED.title,
    approved = EXCLUDED.approved,
    active = EXCLUDED.active,
    announcement_url = EXCLUDED.announcement_url,
    registration_starts_at = EXCLUDED.registration_starts_at,
    registration_ends_at = EXCLUDED.registration_ends_at,
    event_starts_at = EXCLUDED.event_starts_at,
    event_ends_at = EXCLUDED.event_ends_at,
    source_updated_at = EXCLUDED.source_updated_at,
    benefit_evidence = EXCLUDED.benefit_evidence
WHERE stored.source_updated_at IS NULL
   OR EXCLUDED.source_updated_at >= stored.source_updated_at
"""


def upsert_events(connection, events: Iterable[Event]) -> None:
    """Write source fields using the caller's transaction.

    Review metadata is independent of source imports.
    """
    with connection.cursor() as cursor:
        cursor.executemany(UPSERT_EVENT, (asdict(event) for event in events))


def list_public_events(connection) -> list[dict[str, object]]:
    """Return the public fields of events eligible for publication."""
    from psycopg.rows import dict_row

    with connection.cursor(row_factory=dict_row) as cursor:
        cursor.execute(
            """
            SELECT source, source_event_id, title, announcement_url,
                   registration_starts_at, registration_ends_at,
                   event_starts_at, event_ends_at,
                   benefit_evidence AS participation_benefits
            FROM public.events
            WHERE approved AND active AND event_starts_at > CURRENT_TIMESTAMP
            ORDER BY event_starts_at NULLS LAST, source, source_event_id
            """
        )
        return cursor.fetchall()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pages", type=Path, nargs="?", help="JSON file containing saved source pages")
    parser.add_argument("--live", action="store_true", help="Read public Youth HCMUTE pages")
    action = parser.add_mutually_exclusive_group()
    action.add_argument(
        "--publish-upcoming", action="store_true", help="Write upcoming Youth HCMUTE events to PostgreSQL"
    )
    action.add_argument(
        "--dry-run", action="store_true", help="Preview event visibility without connecting to PostgreSQL"
    )
    args = parser.parse_args()

    if args.live == (args.pages is not None):
        parser.error("Choose either a saved JSON file or --live.")
    if args.live and not (args.dry_run or args.publish_upcoming):
        parser.error("--live requires --dry-run or --publish-upcoming.")
    if args.publish_upcoming and not args.live:
        parser.error("--publish-upcoming requires --live.")

    try:
        if args.live:
            pages = fetch_pages()
        else:
            pages = json.loads(args.pages.read_text(encoding="utf-8"))
            if not isinstance(pages, list):
                raise ValueError("Expected a JSON array of saved source pages.")
        events = normalize_pages(pages)
    except (OSError, ValueError) as error:
        parser.error(str(error))

    now = datetime.now(timezone.utc)
    upcoming = {
        key for key, event in events.items()
        if event.approved and event.active and event.event_starts_at is not None
        and event.event_starts_at > now
    }
    if args.dry_run:
        preview = [
            {
                "source_event_id": event.source_event_id,
                "title": event.title,
                "participation_benefits": event.benefit_evidence,
                "visible": event.identity in upcoming,
            }
            for event in events.values()
        ]
        print(json.dumps({
            "total": len(preview),
            "visible": sum(row["visible"] for row in preview),
            "events": preview,
        }, ensure_ascii=False, indent=2))
        return

    if args.publish_upcoming:
        from dotenv import load_dotenv

        load_dotenv(Path(__file__).with_name(".env"), override=False)
        events = {key: event for key, event in events.items() if key in upcoming}
        if not events:
            print("No upcoming events to publish.")
            return

    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        parser.error("Set DATABASE_URL to the target PostgreSQL connection string.")

    try:
        import psycopg
    except ImportError:
        parser.error('Install the PostgreSQL driver with: python -m pip install "psycopg[binary]"')

    with psycopg.connect(database_url) as connection:
        upsert_events(connection, events.values())
    print(f"Processed {len(events)} unique source events.")


if __name__ == "__main__":
    main()
