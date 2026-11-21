"""Build the public event feed without calling the deployed Render service."""
import argparse
import json
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

from utelity.api import get_events


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    events = [asdict(event) for event in get_events()]
    feed = {"generated_at": datetime.now(timezone.utc).isoformat(), "events": events}
    args.output.write_text(json.dumps(feed, ensure_ascii=False, default=datetime.isoformat) + "\n",
                           encoding="utf-8")


if __name__ == "__main__":
    main()
