"""Store normalized events and import a saved JSON fixture into PostgreSQL."""

import argparse
import json
import os
from collections.abc import Iterable
from dataclasses import asdict
from pathlib import Path

from .youth_hcmute import Event, normalize_pages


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

    New rows use the database's review default. On updates, the database
    trigger handles changes to benefit evidence.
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
                   event_starts_at, event_ends_at
            FROM public.events
            WHERE approved AND active AND review_status = 'verified'
            ORDER BY event_starts_at NULLS LAST, source, source_event_id
            """
        )
        return cursor.fetchall()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pages", type=Path, help="JSON file containing saved source pages")
    args = parser.parse_args()

    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        parser.error("Set DATABASE_URL to the target PostgreSQL connection string.")

    try:
        import psycopg
    except ImportError:
        parser.error('Install the PostgreSQL driver with: python -m pip install "psycopg[binary]"')

    pages = json.loads(args.pages.read_text(encoding="utf-8"))
    if not isinstance(pages, list):
        parser.error("Expected a JSON array of saved source pages.")
    events = normalize_pages(pages)
    with psycopg.connect(database_url) as connection:
        upsert_events(connection, events.values())
    print(f"Processed {len(events)} unique source events.")


if __name__ == "__main__":
    main()
