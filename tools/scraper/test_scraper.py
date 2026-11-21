from contextlib import closing
from datetime import datetime
from unittest import TestCase
import unittest
from unittest.mock import patch

from scraper import (
    VIETNAM, EmbedParser, browser_candidates, browser_timestamp, collect_posts, discover_posts, extract_event, newest_posts,
    open_state, post_url, prune_state, public_profile_id, read_post,
)


class ScraperTest(unittest.TestCase):
    def test_post_text_and_unwrapped_link(self):
        parser = EmbedParser()
        parser.feed(
            f'<abbr data-utime="{int(NOW.timestamp())}"></abbr>'
            '<div data-testid="post_message"><p>Workshop sinh viên</p>'
            '<div>Thời gian: 08h00, 21/11/2026</div>'
            '<div>Địa điểm: Phòng E5-201</div>'
            '<a href="https://l.facebook.com/l.php?u=https%3A%2F%2Fforms.gle%2Fdemo">Form</a>'
            '</div><p>Other content</p>'
        )
        with patch("scraper.fetch_html", return_value=parser):
            post = read_post("https://www.facebook.com/school/posts/123")
        self.assertEqual(post["published_on"], "2026-11-21")
        self.assertEqual(post["published_at"], "2026-11-21T09:00:00+07:00")
        self.assertNotIn("Other content", post["text"])
        self.assertEqual(post["links"], ["https://forms.gle/demo"])
        self.assertEqual(post["form_urls"], ["https://forms.gle/demo"])
        self.assertEqual(post["event"]["event_starts_at"], "2026-11-21T08:00:00+07:00")
        self.assertEqual(post["event"]["venue"], "Phòng E5-201")

    def test_date_only_keeps_hour_unknown(self):
        event = extract_event("Workshop\nThời gian diễn ra: 21/11/2026")
        self.assertEqual(event["event_date"], "2026-11-21")
        self.assertIsNone(event["event_starts_at"])

    def test_partial_date_range_does_not_use_end_as_start(self):
        event = extract_event("Minigame\nThời gian diễn ra: 15/11 – 19/11/2026")
        self.assertIsNone(event["event_date"])

    def test_timeline_only_uses_links_from_target_page(self):
        parser = EmbedParser()
        timestamp = int(NOW.timestamp())
        parser.feed(
            f'<a href="/school/posts/123/"><abbr data-utime="{timestamp}"></abbr></a>'
            f'<a href="/school/posts/456/"><abbr data-utime="{timestamp - 86400}"></abbr></a>'
            f'<a href="/other/posts/789/"><abbr data-utime="{timestamp}"></abbr></a>'
            '<a href="/school/posts/101/">No date</a>'
        )
        with patch("scraper.fetch_html", return_value=parser):
            self.assertEqual(discover_posts("https://www.facebook.com/school", 5, NOW.date()),
                             ([URL], "ok"))

    def test_browser_dates_sort_newest_today_and_skip_unknown_format(self):
        early = browser_timestamp("14 hours agoSaturday 21 November 2026 at 08:0014h")
        late = browser_timestamp("Saturday, November 21, 2026 at 10:30 PM")
        previous = browser_timestamp("Friday 20 November 2026 at 23:59")
        self.assertEqual(early.isoformat(), "2026-11-21T08:00:00+07:00")
        self.assertEqual(late.hour, 22)
        self.assertIsNone(browser_timestamp("14 hours ago"))
        self.assertEqual(
            newest_posts("https://www.facebook.com/school/", [
                (URL, early), (FUTURE, late), ("https://www.facebook.com/school/posts/7/", previous)
            ], NOW.date(), 2),
            ([FUTURE, URL], "ok"),
        )

    def test_browser_candidates_keep_page_links_even_if_date_is_relative(self):
        rows = [
            {"url": URL, "timestamp": "Saturday 21 November 2026 at 09:00"},
            {"url": URL, "timestamp": "14 hours ago"},
            {"url": FUTURE, "timestamp": "1 hour ago"},
            {"url": "https://www.facebook.com/another/posts/42/", "timestamp": ""},
        ]
        self.assertEqual(browser_candidates(rows, {"school"}), {URL: NOW, FUTURE: None})

    def test_numeric_owner_from_public_profile_metadata(self):
        profile = public_profile_id("fb://profile/12345678")
        self.assertIsNone(public_profile_id("fb://profile/12345678/other"))
        self.assertIsNone(public_profile_id("https://elsewhere.example/profile/12345678"))
        numeric = "https://www.facebook.com/story.php?story_fbid=42&id=12345678"
        rows = [
            {"url": numeric, "timestamp": "3 hours ago", "unix": str(int(NOW.timestamp()))},
            {"url": URL, "timestamp": "", "datetime": "2026-11-21T03:00:00Z"},
            {"url": FUTURE, "timestamp": "", "datetime": "2026-11-21T03:00:00"},
            {"url": "https://www.facebook.com/999/posts/42/", "timestamp": "",
             "unix": str(int(NOW.timestamp()))},
        ]
        candidates = browser_candidates(rows, {"school", profile})
        self.assertEqual(candidates, {numeric: NOW, URL: NOW.replace(hour=10), FUTURE: None})
        self.assertEqual(newest_posts("https://www.facebook.com/school/",
                                      [(numeric, NOW)], NOW.date(), 5, aliases={profile}),
                         ([numeric], "ok"))

    def test_share_canonical_url_and_offsite_rejection(self):
        self.assertEqual(post_url("https://www.facebook.com/school/posts/long-slug/123/"),
                         "https://www.facebook.com/school/posts/123/")
        self.assertIsNone(post_url("https://www.facebook.com.example.org/school/posts/123"))

    def test_preview_without_body_is_not_a_post(self):
        parser = EmbedParser()
        parser.feed('<meta property="og:description" content="Short preview">')
        with patch("scraper.fetch_html", return_value=parser):
            with self.assertRaisesRegex(ValueError, "post body"):
                read_post("https://www.facebook.com/school/posts/123")


NOW = datetime(2026, 11, 21, 9, tzinfo=VIETNAM)
URL = "https://www.facebook.com/school/posts/123/"
FUTURE = "https://www.facebook.com/school/posts/456/"


def sample(url, text, published_on="2026-11-21", benefit="Quyền lợi: Cộng điểm rèn luyện"):
    text += "\n" + benefit
    return {
        "source": "facebook", "post_url": url, "text": text,
        "published_on": published_on, "published_at": NOW.isoformat() if published_on else None,
        "form_urls": ["https://forms.gle/test"],
        "event": extract_event(text),
    }


class RetentionTest(TestCase):
    def test_removes_event_at_deadline_and_preserves_seen_key_for_today(self):
        post = sample(URL, "Workshop\nThời gian: 22/11/2026\nHạn đăng ký: 10h30 ngày 21/11/2026")
        with closing(open_state(":memory:")) as state, patch("scraper.read_post", return_value=post) as read:
            saved = collect_posts([URL], [], state=state, now=NOW)
            self.assertNotIn("text", saved[0])
            self.assertEqual(saved[0]["expires_at"], "2026-11-21T10:30:00+07:00")
            self.assertEqual(prune_state(state, NOW.replace(hour=10, minute=29))["expired_events"], 0)
            self.assertEqual(prune_state(state, NOW.replace(hour=10, minute=30))["expired_events"], 1)
            self.assertEqual(collect_posts([URL], [], state=state, now=NOW), [])
            read.assert_called_once_with(URL)
            self.assertEqual(prune_state(state, NOW.replace(day=22))["old_post_ids"], 1)

    def test_future_event_survives_overnight_until_end_of_its_day(self):
        post = sample(FUTURE, "Minigame\nThời gian: 21/11 – 22/11/2026")
        with closing(open_state(":memory:")) as state, patch("scraper.read_post", return_value=post):
            self.assertEqual(len(collect_posts([FUTURE], [], state=state, now=NOW)), 1)
            self.assertEqual(prune_state(state, NOW.replace(day=22, hour=23))["expired_events"], 0)
            self.assertEqual(prune_state(state, NOW.replace(day=23, hour=0))["expired_events"], 1)

    def test_skips_old_undated_unrelated_expired_and_uncertain_posts(self):
        candidates = [
            ("Workshop\nThời gian: 22/11/2026", "2026-11-20"),
            ("Workshop\nThời gian: 22/11/2026", None),
            ("Thông báo học phí\nThời gian: 22/11/2026", "2026-11-21"),
            ("Workshop\nThời gian: 08h00, 21/11/2026", "2026-11-21"),
            ("Minigame\nThời gian: 21/11/2026", "2026-11-21"),
        ]
        for text, published_on in candidates:
            with self.subTest(text=text, published_on=published_on):
                post = sample(URL, text, published_on)
                with closing(open_state(":memory:")) as state, patch("scraper.read_post", return_value=post):
                    self.assertEqual(collect_posts([URL], [], state=state, now=NOW), [])

    def test_requires_explicit_points_and_uses_earliest_cutoff(self):
        text = "Workshop sinh viên\nThời gian: 10h, 21/11/2026\nHạn đăng ký: 22/11/2026"
        with closing(open_state(":memory:")) as state:
            with patch("scraper.read_post", return_value=sample(URL, text, benefit="Có thể được cộng ĐRL?")):
                self.assertEqual(collect_posts([URL], [], state=state, now=NOW), [])
            with patch("scraper.read_post", return_value=sample(FUTURE, text, benefit="Được cộng 2 điểm CTXH")):
                records = collect_posts([FUTURE], [], state=state, now=NOW)
            self.assertEqual(records[0]["benefit"], "Điểm CTXH")
            self.assertEqual(records[0]["expires_at"], "2026-11-21T10:00:00+07:00")

    def test_registration_range_uses_last_day_and_preserves_display_date(self):
        post = sample(URL, "Cuộc thi MasterChef\nThời gian đăng ký: 21/11/2026 - 23/11/2026"
                      "\nThời gian: Từ 07g30 đến 11g30, ngày 25/11/2026.")
        with closing(open_state(":memory:")) as state, patch("scraper.read_post", return_value=post):
            saved = collect_posts([URL], [], state=state, now=NOW)[0]
        self.assertEqual(saved["expires_at"], "2026-11-24T00:00:00+07:00")
        self.assertEqual(saved["registration_time_text"], "23/11/2026")
