"""Read-only HTTP API for events students can see."""

import logging
import os
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException

from .event_store import list_public_events


load_dotenv(Path(__file__).with_name(".env"), override=False)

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


@app.get("/events", response_model=list[PublicEvent])
def get_events():
    """List upcoming, active events that the source has approved."""
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        logger.error("Event database is unavailable: DATABASE_URL is missing.")
        raise HTTPException(status_code=503, detail="Event database is unavailable.")

    try:
        with psycopg.connect(database_url, connect_timeout=5) as connection:
            return list_public_events(connection)
    except psycopg.Error as error:
        logger.error(
            "Event database request failed (%s; SQLSTATE=%s).",
            type(error).__name__,
            error.sqlstate or "unavailable",
        )
        raise HTTPException(status_code=503, detail="Event database is unavailable.") from None
