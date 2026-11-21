import json
import unittest
from datetime import datetime, timezone
from pathlib import Path

from utelity.youth_hcmute import normalize_event, normalize_pages


class YouthHcmuteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fixture = Path(__file__).parent / "fixtures" / "youth_hcmute_pages.json"
        cls.pages = json.loads(fixture.read_text(encoding="utf-8"))
        cls.events = normalize_pages(cls.pages)
        cls.drl = cls.pages[0]["content"][0]

    def test_preserves_source_benefits(self):
        event = normalize_event(self.drl)
        self.assertEqual(event.identity, ("youth_hcmute", "demo-drl"))
        self.assertEqual(event.benefit_evidence, self.drl["quyenLoiThamGia"].strip())
        self.assertEqual(
            self.events[("youth_hcmute", "demo-ctxh")].benefit_evidence, "Điểm CTXH"
        )
        self.assertIsNone(self.events[("youth_hcmute", "demo-missing")].benefit_evidence)

    def test_preserves_source_approval_and_activity(self):
        self.assertFalse(self.events[("youth_hcmute", "demo-pending")].approved)
        event = normalize_event({**self.drl, "trangThai": False})
        self.assertTrue(event.approved)
        self.assertFalse(event.active)

    def test_cover_uses_the_source_file_id(self):
        cover_id = "6afe743119161008475e1ebd"
        event = normalize_event({**self.drl, "anhBia": cover_id})
        self.assertEqual(
            event.cover_image_url,
            f"https://api.hcmute.edu.vn:8443/zuul/youth-hcmute/rest/file/view/{cover_id}",
        )
        self.assertIsNone(normalize_event(self.drl).cover_image_url)
        self.assertIsNone(normalize_event({**self.drl, "anhBia": "../../invalid"}).cover_image_url)

    def test_extracts_labeled_rules_and_registration_urls(self):
        description = (
            "📌 THỂ LỆ CUỘC THI VÀ CÁCH THỨC ĐĂNG KÝ\n"
            "- Thể lệ cuộc thi: https://example.org/rules\n"
            "- Form đăng ký tại:\nhttps://forms.gle/test.\n"
            "Liên hệ: https://example.org/contact"
        )
        event = normalize_event({**self.drl, "moTa": description})
        self.assertEqual(event.rules_url, "https://example.org/rules")
        self.assertEqual(event.registration_url, "https://forms.gle/test")
        self.assertIsNone(normalize_event(self.drl).registration_url)

    def test_only_exposes_a_clock_written_on_the_event_time_line(self):
        with_time = {**self.drl, "moTa": "- Thời gian: Từ 07g30 đến 11g30, ngày 22/11/2026."}
        self.assertEqual(normalize_event(with_time).event_time_text, "07g30 đến 11g30")
        date_only = {**self.drl, "moTa": "Thời gian: 22/11/2026\nThời gian đăng ký: đến 23:59"}
        self.assertIsNone(normalize_event(date_only).event_time_text)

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
