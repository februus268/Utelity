import json
import unittest
from datetime import datetime, timezone
from pathlib import Path

from utelity.youth_hcmute import ReviewStatus, normalize_event, normalize_pages


class YouthHcmuteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fixture = Path(__file__).parent / "fixtures" / "youth_hcmute_pages.json"
        cls.pages = json.loads(fixture.read_text(encoding="utf-8"))
        cls.events = normalize_pages(cls.pages)
        cls.drl = cls.pages[0]["content"][0]

    def test_explicit_drl_still_requires_manual_review(self):
        event = normalize_event(self.drl)
        self.assertEqual(event.review_status, ReviewStatus.NEEDS_REVIEW)
        self.assertEqual(event.identity, ("youth_hcmute", "demo-drl"))
        self.assertEqual(event.benefit_evidence, self.drl["quyenLoiThamGia"].strip())

    def test_unsafe_or_insufficient_evidence(self):
        expected = {
            "demo-ctxh": ReviewStatus.REJECTED,
            "demo-missing": ReviewStatus.NEEDS_REVIEW,
            "demo-ambiguous": ReviewStatus.NEEDS_REVIEW,
            "demo-pending": ReviewStatus.REJECTED,
        }
        for event_id, status in expected.items():
            with self.subTest(event_id=event_id):
                self.assertEqual(self.events[("youth_hcmute", event_id)].review_status, status)

    def test_inactive_event_is_rejected(self):
        event = normalize_event({**self.drl, "trangThai": False})
        self.assertEqual(event.review_status, ReviewStatus.REJECTED)

    def test_offset_conversion_and_null_dates(self):
        event = normalize_event(self.drl)
        self.assertEqual(
            event.registration_starts_at, datetime(2026, 11, 21, 2, tzinfo=timezone.utc)
        )
        self.assertIsNone(event.registration_ends_at)
        self.assertIsNone(event.event_starts_at)
        self.assertIsNone(event.event_ends_at)

    def test_duplicate_id_keeps_updated_record_even_if_seen_first(self):
        reverse_order = normalize_pages(reversed(self.pages))
        self.assertEqual(reverse_order, self.events)
        self.assertEqual(len(self.events), 5)
        event = self.events[("youth_hcmute", "demo-drl")]
        self.assertEqual(event.title, "Synthetic workshop, rescheduled")
        self.assertEqual(
            event.registration_starts_at, datetime(2026, 11, 22, 2, tzinfo=timezone.utc)
        )

    def test_invalid_page_shape_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "content array"):
            normalize_pages([{"content": {}}])

    def test_timestamp_without_offset_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "UTC offset"):
            normalize_event({**self.drl, "lastModifiedDate": "2026-11-21T09:00:00"})


if __name__ == "__main__":
    unittest.main()
