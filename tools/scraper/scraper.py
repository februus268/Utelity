"""Read public Facebook post embeds and export data for Utelity."""
import argparse
import json
import re
import sqlite3
import sys
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import URLError
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen

FACEBOOK = "https://www.facebook.com"
HOSTS = {"www.facebook.com", "facebook.com", "m.facebook.com"}
SOURCE_INVENTORY = Path(__file__).resolve().parents[2] / "docs" / "product" / "source-inventory.md"
VIETNAM = timezone(timedelta(hours=7))
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input",
             "link", "meta", "param", "source", "track", "wbr"}
DATE = re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b")
CLOCK = re.compile(r"\b([01]?\d|2[0-3])(?:[:hHgG]([0-5]\d)|[hHgG](?!\d))\b")


SHARED_POST_PATH = re.compile(r"/share/[pr]/[A-Za-z0-9]+/?")
REEL_PATH = re.compile(r"/reel/([0-9]+)/?")
SUBMISSION_PATH = re.compile(r"/[a-z0-9._-]+/(?:posts|permalink|videos)/[A-Za-z0-9]+/")


def post_url(value):
    parts = urlsplit(urljoin(FACEBOOK, value))
    if parts.scheme != "https" or parts.netloc.lower() not in HOSTS:
        return None
    path = parts.path.rstrip("/")
    if re.fullmatch(r"/[^/]+/(?:posts|permalink|videos)/[^/]+", path):
        return FACEBOOK + path + "/"
    if re.fullmatch(r"/[^/]+/posts/[^/]+/[^/]+", path):
        owner, _, _, post_id = path.strip("/").split("/")
        return f"{FACEBOOK}/{owner}/posts/{post_id}/"
    if SHARED_POST_PATH.fullmatch(path) or REEL_PATH.fullmatch(path):
        return FACEBOOK + path + "/"
    if path in {"/story.php", "/permalink.php"}:
        query = parse_qs(parts.query)
        if query.get("story_fbid") and query.get("id"):
            return FACEBOOK + path + "?" + urlencode({
                "story_fbid": query["story_fbid"][0], "id": query["id"][0]
            })
    return None


def page_url(value):
    parts = urlsplit(value)
    if parts.scheme != "https" or parts.netloc.lower() not in HOSTS:
        raise ValueError("Expected a public Facebook Page URL.")
    if parts.path == "/profile.php":
        profile_id = parse_qs(parts.query).get("id", [""])[0]
        if re.fullmatch(r"[0-9]+", profile_id):
            return FACEBOOK + "/profile.php?" + urlencode({"id": profile_id})
        raise ValueError("Expected a numeric Facebook profile ID.")
    if (parts.query or not re.fullmatch(r"/[\w.-]+/?", parts.path)
            or parts.path.strip("/").lower() in {"login", "share", "plugins"}):
        raise ValueError("Expected a public Facebook Page URL.")
    return FACEBOOK + parts.path.rstrip("/") + "/"


def inventory_pages(path=SOURCE_INVENTORY):
    """Read Facebook channels from inventory tables, skipping post links."""
    pages = {}
    for row in path.read_text(encoding="utf-8").splitlines():
        if not row.lstrip().startswith("|"):
            continue
        for candidate in re.findall(r"https://[^\s|)<>,]+", row):
            try:
                page = page_url(candidate)
            except ValueError:
                continue
            if urlsplit(page).path.strip("/").casefold() != "dambacaidrl":
                pages.setdefault(page.casefold(), page)
    return list(pages.values())


def link_target(value):
    parts = urlsplit(urljoin(FACEBOOK, value))
    if parts.hostname in {"l.facebook.com", "lm.facebook.com"} and parts.path == "/l.php":
        parts = urlsplit(parse_qs(parts.query).get("u", [""])[0])
    if parts.scheme not in {"http", "https"} or not parts.hostname or parts.username is not None:
        return None
    return urlunsplit((parts.scheme, parts.netloc, parts.path, parts.query, ""))


class EmbedParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.text = []
        self.links = []
        self.linked_post = None
        self.post_timestamps = {}
        self.timestamps = set()
        self.canonical = None
        self.permalink = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta" and attrs.get("property") == "og:url":
            self.canonical = attrs.get("content")
        if tag == "abbr" and not self.depth:
            try:
                published = datetime.fromtimestamp(int(attrs.get("data-utime", "")), VIETNAM)
            except (ValueError, OverflowError, OSError):
                published = None
            if published is not None:
                self.timestamps.add(published)
                if self.linked_post:
                    self.post_timestamps[self.linked_post] = published
        if tag == "a" and attrs.get("href"):
            source = post_url(attrs["href"])
            self.linked_post = source
            if source:
                if not self.depth and "ref=embed_post" in attrs["href"]:
                    self.permalink = source
            if self.depth:
                target = link_target(attrs["href"])
                if target:
                    self.links.append(target)
        if not self.depth:
            if tag == "div" and attrs.get("data-testid") == "post_message":
                self.depth = 1
            return
        if tag in {"br", "p", "li", "div"}:
            self.text.append("\n")
        if tag not in VOID_TAGS:
            self.depth += 1

    def handle_endtag(self, tag):
        if tag == "a":
            self.linked_post = None
        if self.depth and tag not in VOID_TAGS:
            self.depth -= 1
            if tag in {"p", "li", "div"}:
                self.text.append("\n")

    def handle_data(self, data):
        if self.depth:
            self.text.append(data)

    def content(self):
        return "\n".join(line.strip() for line in "".join(self.text).splitlines() if line.strip())


def fetch_html(url):
    request = Request(url, headers={"Accept": "text/html"})
    with urlopen(request, timeout=15) as response:
        parts = urlsplit(response.geturl())
        if parts.scheme != "https" or parts.netloc.lower() not in HOSTS:
            raise ValueError("Unexpected redirect outside Facebook.")
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("Response exceeded the HTML size limit.")
    parser = EmbedParser()
    parser.response_url = parts.geturl()
    parser.feed(raw.decode("utf-8", errors="replace"))
    return parser


def discover_posts(url, limit, today):
    url = page_url(url)
    query = urlencode({"href": url, "tabs": "timeline", "width": 380, "height": 600})
    frame = fetch_html(FACEBOOK + "/plugins/page.php?" + query)
    return newest_posts(url, frame.post_timestamps.items(), today, limit)


def facebook_owner(url):
    parts = urlsplit(url)
    return parse_qs(parts.query).get("id", [parts.path.strip("/").split("/")[0].casefold()])[0]


def newest_posts(page, entries, today, limit, *, aliases=()):
    owners = {facebook_owner(page), *aliases}
    dated = {url: timestamp for url, timestamp in entries if facebook_owner(url) in owners}
    ordered = sorted(dated, key=dated.get, reverse=True)
    return [url for url in ordered if dated[url].date() == today][:limit], (
        "ok" if dated else "timeline_unavailable"
    )


def browser_timestamp(value):
    # The browser context uses English and Vietnam time. Match full dates only.
    match = re.search(
        r"(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+"
        r"(\d{1,2} [A-Za-z]+ \d{4}|[A-Za-z]+ \d{1,2}, \d{4}) at (\d{1,2}:\d{2})(?:\s*([AP]M))?",
        value,
    )
    if not match:
        return None
    day, clock, meridiem = match.groups()
    date_format = "%B %d, %Y" if "," in day else "%d %B %Y"
    clock_format = "%I:%M %p" if meridiem else "%H:%M"
    try:
        return datetime.strptime(
            f"{day} {clock}" + (f" {meridiem}" if meridiem else ""), f"{date_format} {clock_format}"
        ).replace(tzinfo=VIETNAM)
    except ValueError:
        return None


TIMELINE_LINKS = 'a[href*="/posts/"], a[href*="/permalink/"], a[href*="story_fbid="]'


def public_profile_id(app_url):
    match = re.fullmatch(r"fb://(?:page|profile)/([0-9]+)", app_url or "")
    return match[1] if match else None


def post_header_timestamp(row):
    unix = row.get("unix")
    if unix and re.fullmatch(r"[0-9]{1,10}", unix):
        return datetime.fromtimestamp(int(unix), VIETNAM)
    iso = row.get("datetime")
    if iso:
        try:
            parsed = datetime.fromisoformat(iso)
            if parsed.tzinfo is not None:
                return parsed.astimezone(VIETNAM)
        except ValueError:
            pass
    return browser_timestamp(row["timestamp"])


def browser_candidates(rows, owners):
    candidates = {}
    for row in rows:
        permalink = post_url(row["url"])
        if not permalink or facebook_owner(permalink) not in owners:
            continue
        timestamp = post_header_timestamp(row)
        if timestamp or permalink not in candidates:
            candidates[permalink] = timestamp
    return candidates


def discover_browser_posts(url, limit, today):
    """Read a bounded sample of visible public timeline links."""
    try:
        from playwright.sync_api import Error, TimeoutError as BrowserTimeout, sync_playwright
    except ImportError:
        return [], "browser_not_installed"

    url = page_url(url)
    owners = {facebook_owner(url)}
    candidates = {}
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chromium", headless=True)
            page = browser.new_page(
                locale="en-US", timezone_id="Asia/Ho_Chi_Minh",
                viewport={"width": 1440, "height": 1000},
            )
            try:
                response = page.goto(url, wait_until="domcontentloaded", timeout=15000)
            except BrowserTimeout:
                response = None
            if response and response.status >= 400:
                return [], f"browser_http_{response.status}"
            if urlsplit(page.url).path.startswith(("/login", "/checkpoint")):
                return [], "browser_login_required"

            canonical = page.locator('meta[property="og:url"]').first
            app_link = page.locator('meta[property="al:android:url"]').first
            # The profile ID belongs to this source only when its canonical
            # page identifies the same owner. Never learn it from a post link.
            if canonical.count() and app_link.count():
                canonical_url = canonical.get_attribute("content")
                if canonical_url and facebook_owner(canonical_url) in owners:
                    profile = public_profile_id(app_link.get_attribute("content"))
                    if profile:
                        owners.add(profile)
            links = page.locator(TIMELINE_LINKS)
            close = page.get_by_role("button", name="Close", exact=True)
            for distance in (650, 550):
                if close.first.is_visible():
                    try:
                        close.first.click(timeout=2000)
                    except BrowserTimeout:
                        pass
                page.mouse.wheel(0, distance)
                try:
                    links.first.wait_for(state="attached", timeout=7000)
                except BrowserTimeout:
                    continue
                rows = links.evaluate_all("""links => links.slice(0, 40).map(link => {
                    const header = link.parentElement;
                    return {
                        url: link.href,
                        timestamp: header?.textContent ?? "",
                        unix: header?.querySelector("abbr[data-utime]")?.getAttribute("data-utime"),
                        datetime: header?.querySelector("time[datetime]")?.getAttribute("datetime")
                    };
                })""")
                for candidate, stamp in browser_candidates(rows, owners).items():
                    if stamp or candidate not in candidates:
                        candidates[candidate] = stamp
                if any(candidates.values()):
                    break
            if urlsplit(page.url).path.startswith(("/login", "/checkpoint")):
                return [], "browser_login_required"
    except Error as error:
        raise ValueError("Could not read the public timeline with Playwright.") from error

    if not candidates:
        return [], "browser_no_post_links"
    dated = [(link, stamp) for link, stamp in candidates.items() if stamp]
    if not dated:
        # Some public headers display a relative date only. Confirm a small
        # sample through the post embed, which can expose an absolute timestamp.
        for link in list(candidates)[:min(limit, 2)]:
            try:
                published_at = read_post(link)["published_at"]
            except (ValueError, URLError, TimeoutError):
                continue
            if published_at:
                dated.append((link, datetime.fromisoformat(published_at)))
    if not dated:
        return [], "browser_post_dates_unavailable"
    return newest_posts(url, dated, today, limit, aliases=owners)


def resolve_post_url(url):
    if not SHARED_POST_PATH.fullmatch(urlsplit(url).path):
        return url
    page = fetch_html(url)
    for candidate in (page.canonical, getattr(page, "response_url", None)):
        resolved = post_url(candidate) if candidate else None
        if resolved and not SHARED_POST_PATH.fullmatch(urlsplit(resolved).path):
            return resolved
    raise ValueError("Could not resolve the share link to a post.")


def matches_submitted_source(original, reported):
    original_path = urlsplit(original).path
    reported_path = urlsplit(reported).path
    if REEL_PATH.fullmatch(original_path) or REEL_PATH.fullmatch(reported_path):
        # Reel URLs do not identify a fanpage. Match the video ID instead.
        return original_path.rstrip("/").split("/")[-1] == reported_path.rstrip("/").split("/")[-1]
    return facebook_owner(original) == facebook_owner(reported)


def read_post(url):
    url = post_url(url)
    if url is None:
        raise ValueError("Expected a Facebook public post or share link.")
    url = resolve_post_url(url)
    query = urlencode({"href": url, "show_text": "true", "width": 500})
    frame = fetch_html(FACEBOOK + "/plugins/post.php?" + query)
    text = frame.content()
    if not text:
        raise ValueError("Public embed did not expose the post body.")
    links = list(dict.fromkeys(frame.links))
    forms = [
        link for link in links
        if urlsplit(link).hostname == "forms.gle"
        or (urlsplit(link).hostname == "docs.google.com" and urlsplit(link).path.startswith("/forms/"))
    ]
    published_at = frame.post_timestamps.get(frame.permalink or url)
    if published_at is None and len(frame.timestamps) == 1:
        published_at = next(iter(frame.timestamps))
    return {"source": "facebook", "post_url": frame.permalink or url, "text": text,
            "published_at": published_at.isoformat() if published_at else None,
            "published_on": published_at.date().isoformat() if published_at else None,
            "links": links, "form_urls": forms, "event": extract_event(text)}


def event_date(line):
    match = DATE.search(line)
    if not match:
        return None, None
    day, month, year = map(int, match.groups())
    try:
        day_value = date(year, month, day)
    except ValueError:
        return None, None
    clock = CLOCK.search(line[:match.start()]) or CLOCK.search(line[match.end():])
    if not clock:
        return day_value.isoformat(), None
    hours, minutes = int(clock[1]), int(clock[2] or 0)
    return day_value.isoformat(), datetime(year, month, day, hours, minutes, tzinfo=VIETNAM).isoformat()


def extract_event(text):
    """Extract conservative candidates. Preserve unknown values for the caller."""
    lines = text.splitlines()
    timing = next((line.split(":", 1)[1].strip() for line in lines
                   if re.match(r"^[^\w]*thời gian(?:\s+(?:diễn ra|tham gia))?\s*:", line, re.I)), None)
    venue = next((line.split(":", 1)[1].strip() for line in lines
                  if re.match(r"^[^\w]*địa điểm(?:\s+dự kiến)?\s*:", line, re.I)), None)
    event_day, starts_at = event_date(timing) if timing else (None, None)
    # A line such as "15/11 – 19/11/2026" gives an end date, not a full start date.
    if timing and re.search(r"\d{1,2}/\d{1,2}\s*[-–—]\s*\d{1,2}/\d{1,2}/20\d{2}", timing):
        event_day, starts_at = None, None
    return {"title_candidate": lines[0] if lines else None, "event_date": event_day,
            "event_starts_at": starts_at, "timing_text": timing, "venue": venue}


def open_state(path):
    connection = sqlite3.connect(path)
    connection.executescript("""
        CREATE TABLE IF NOT EXISTS scraper_seen (
            post_url TEXT PRIMARY KEY,
            last_seen_on TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS scraper_events (
            post_url TEXT PRIMARY KEY,
            expires_on TEXT NOT NULL,
            payload TEXT NOT NULL
        );
    """)
    # Recheck old snapshots under the explicit points requirement.
    with connection:
        legacy = "SELECT post_url FROM scraper_events WHERE json_extract(payload, '$.benefit') IS NULL"
        connection.execute(f"DELETE FROM scraper_seen WHERE post_url IN ({legacy})")
        connection.execute(f"DELETE FROM scraper_events WHERE post_url IN ({legacy})")
    return connection


def confirmed_benefits(text):
    """Recognize affirmative, explicit participation benefits."""
    points = r"(?:điểm\s+(?:rèn luyện|công tác xã hội|đrl|ctxh)|\b(?:đrl|ctxh)\b)"
    benefit = None
    for line in text.splitlines():
        if "?" in line or re.search(r"\b(?:không|chưa|có thể|dự kiến|tùy|hoặc)\b", line, re.I):
            continue
        match = re.search(
            rf"(?:được\s+(?:(?:cộng|tính|ghi nhận)\s+)?(?:\d+\s*)?|"
            rf"(?:cộng|tính|ghi nhận)\s+(?:\d+\s*)?)(?P<points>{points})"
            rf"|(?:quyền lợi|quyền lợi tham gia)\s*:\s*(?:\+?\d+\s*)?(?P<label>{points})",
            line, re.I,
        )
        if match:
            value = (match["points"] or match["label"]).casefold()
            if "ctxh" in value or "công tác xã hội" in value:
                return "Điểm CTXH"
            benefit = "Điểm rèn luyện"
    return benefit


def cutoff_at(value):
    day, timestamp = event_date(value)
    if timestamp:
        return datetime.fromisoformat(timestamp)
    if day:
        return datetime.fromisoformat(day).replace(tzinfo=VIETNAM) + timedelta(days=1)
    return None


TIME_RANGE = re.compile(r"\s+(?:[-–—]|đến|tới)\s*|[–—]", re.I)
DEADLINE_LABEL = re.compile(
    r"^[^\w]*(?:(?:thời\s+)?hạn\s+(?:chót|đăng ký|nộp bài|tham gia)"
    r"|thời\s+gian\s+(?:đăng ký|nộp bài))\s*:", re.I,
)


def registration_cutoffs(lines):
    for line in lines:
        label = DEADLINE_LABEL.match(line)
        if not label:
            continue
        value = line[label.end():].strip()
        periods = TIME_RANGE.split(value)
        # A single date in "registration period" could be its opening date.
        if len(periods) == 1 and not re.search(
            r"\bhạn\b|\b(?:đến|tới)\b", line, re.I
        ):
            continue
        last = periods[-1]
        cutoff = cutoff_at(last)
        if cutoff:
            day, clock = event_date(last)
            yield cutoff, day if clock is None else None


def event_expiry(post):
    event = post["event"]
    title = event["title_candidate"] or ""
    timing = event["timing_text"] or ""
    minigame = re.search(r"\bmini[ -]?game\b", title, re.I)
    if not minigame and not re.search(
        r"\b(?:workshop|webinar|talk\s*show|hội (?:thảo|nghị|thi)|cuộc thi|"
        r"tập huấn|tọa đàm|chuyên đề|sự kiện|chương trình|hoạt động|"
        r"ngày hội|hiến máu|thi đấu|lễ khai mạc)\b", title, re.I
    ):
        return None
    deadline = min((cutoff for cutoff, _ in registration_cutoffs(post["text"].splitlines())), default=None)
    periods = TIME_RANGE.split(timing)
    if minigame and not deadline and len(periods) < 2 and not re.match(r"^(?:đến|tới)\s", timing, re.I):
        return None
    cutoff = periods[-1]
    if not DATE.search(cutoff) and len(periods) > 1 and CLOCK.search(cutoff):
        previous = list(DATE.finditer(timing))
        if previous:
            cutoff = previous[-1].group() + " " + cutoff
    event_cutoff = cutoff_at(cutoff)
    return min((value for value in (deadline, event_cutoff) if value), default=None)


def retain_post(connection, post, expires_at):
    payload = {key: post[key] for key in ("source", "post_url", "published_at", "published_on", "event", "form_urls")}
    payload["expires_at"] = expires_at.isoformat()
    payload["benefit"] = post["benefit"]
    deadline, deadline_day = min(registration_cutoffs(post["text"].splitlines()),
                                 key=lambda pair: pair[0], default=(None, None))
    payload["registration_ends_at"] = deadline.isoformat() if deadline else None
    if deadline_day:
        payload["registration_time_text"] = date.fromisoformat(deadline_day).strftime("%d/%m/%Y")
    connection.execute(
        "INSERT OR REPLACE INTO scraper_events VALUES (?, ?, ?)",
        (post["post_url"], payload["expires_at"], json.dumps(payload, ensure_ascii=False)),
    )
    return payload


def prune_state(connection, now):
    events = connection.execute(
        "DELETE FROM scraper_events WHERE expires_on <= ?", (now.isoformat(),)
    ).rowcount
    seen = connection.execute(
        "DELETE FROM scraper_seen WHERE last_seen_on < ?", (now.date().isoformat(),)
    ).rowcount
    return {"expired_events": events, "old_post_ids": seen}


def collect_posts(urls, errors, *, state, now, submitted=(), review=None):
    today = now.date().isoformat()
    results = {}
    for url in dict.fromkeys(urls):
        try:
            canonical = post_url(url)
            if not canonical:
                raise ValueError("Expected a Facebook public post or share link.")
            is_submitted = url in submitted
            seen_key = f"submission:{canonical}" if is_submitted else canonical
            if state.execute(
                "SELECT 1 FROM scraper_seen WHERE post_url = ? AND last_seen_on = ?",
                (seen_key, today),
            ).fetchone():
                continue
            source_url = resolve_post_url(canonical) if is_submitted else canonical
            post = read_post(source_url)
            state.executemany(
                "INSERT OR REPLACE INTO scraper_seen VALUES (?, ?)",
                ((key, today) for key in {seen_key, canonical, post["post_url"]}),
            )
            if is_submitted and not matches_submitted_source(source_url, post["post_url"]):
                if review is not None:
                    review.append({"url": canonical, "reason": "source_unconfirmed"})
                continue
            if is_submitted and not post["published_on"]:
                if review is not None:
                    review.append({"url": canonical, "reason": "publication_date_unknown"})
                continue
            if not is_submitted and post["published_on"] != today:
                continue
            expires_at = event_expiry(post)
            post["benefit"] = confirmed_benefits(post["text"])
            if post["benefit"] and expires_at and expires_at > now:
                results[post["post_url"]] = retain_post(state, post, expires_at)
            elif is_submitted and review is not None and (expires_at is None or not post["benefit"]):
                review.append({"url": canonical, "reason": "event_details_unconfirmed"})
        except (ValueError, URLError, TimeoutError) as error:
            errors.append({"url": url, "error": str(error)})
    return list(results.values())


def inspect_post(url):
    post = read_post(url)
    return {field: post[field] for field in ("post_url", "published_at", "published_on")}


def inspect_oembed(url):
    permalink = post_url(url)
    if not permalink:
        raise ValueError("Expected the URL of a Facebook post for oEmbed.")
    endpoint = "https://graph.facebook.com/v27.0/oembed_post"
    query = urlencode({"url": permalink, "omitscript": "true"})
    request = Request(f"{endpoint}?{query}", headers={"Accept": "application/json"})
    with urlopen(request, timeout=10) as response:
        raw = response.read(65_537)
    if len(raw) > 65_536:
        raise ValueError("oEmbed response exceeded the size limit.")
    data = json.loads(raw)
    html = data.get("html") if isinstance(data, dict) else None
    if not isinstance(html, str) or not html.strip():
        raise ValueError("oEmbed did not return embeddable HTML.")
    return {"post_url": permalink, "provider": data.get("provider_name"),
            "fields": sorted(data), "embed_html_bytes": len(html.encode("utf-8"))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--page", action="append", default=[], help="Public Facebook Page URL")
    parser.add_argument("--post", action="append", default=[], help="Known public Facebook post URL")
    parser.add_argument("--inspect-post", help="Print the publication timestamp of one public post")
    parser.add_argument("--limit", type=int, default=5, choices=range(1, 21), metavar="1–20")
    parser.add_argument("--output", type=Path, help="Write JSON to a file instead of stdout")
    parser.add_argument("--state", type=Path, default=Path(__file__).with_name("scraper.sqlite3"),
                        help="Local SQLite file for deduplication and retention")
    parser.add_argument("--inspect-oembed", help="Test metadata for one public post without a token")
    parser.add_argument("--submissions", type=Path, help="JSON list of approved-source submission URLs")
    args = parser.parse_args()
    if args.inspect_oembed is not None:
        if args.inspect_post is not None or args.post or args.page:
            parser.error("--inspect-oembed runs separately from collection.")
        try:
            print(json.dumps(inspect_oembed(args.inspect_oembed), ensure_ascii=False, indent=2))
        except (OSError, ValueError) as error:
            print(str(error), file=sys.stderr)
            return 2
        return 0

    if args.inspect_post is not None:
        if args.page or args.post or args.output:
            parser.error("--inspect-post runs separately from collection.")
        try:
            inspected = inspect_post(args.inspect_post)
        except (ValueError, URLError, TimeoutError) as error:
            print(str(error), file=sys.stderr)
            return 2
        print(json.dumps(inspected, ensure_ascii=False, indent=2))
        return 0 if inspected["published_at"] else 2

    pages = args.page
    if not (pages or args.post):
        try:
            pages = inventory_pages()
        except OSError as error:
            parser.error(f"Could not read the source inventory: {error}")
        if not pages:
            parser.error("No Facebook Pages found in the source inventory.")
    today = datetime.now(VIETNAM).date()
    submitted = set()
    if args.submissions is not None:
        try:
            values = json.loads(args.submissions.read_text(encoding="utf-8"))
            if not isinstance(values, list) or any(
                not isinstance(url, str) or post_url(url) != url
                or not any(pattern.fullmatch(urlsplit(url).path) for pattern in (
                    SUBMISSION_PATH, SHARED_POST_PATH, REEL_PATH
                ))
                for url in values
            ):
                raise ValueError("Expected canonical Facebook post or share URLs.")
            submitted = set(values)
        except (OSError, ValueError) as error:
            parser.error(str(error))
    posts = sorted(submitted) + list(args.post)
    sources, errors = [], []
    for url in dict.fromkeys(pages):
        try:
            found, status = discover_posts(url, args.limit, today)
            discovery = "embed"
            if status == "timeline_unavailable":
                discovery = "browser"
                found, status = discover_browser_posts(url, args.limit, today)
            sources.append({"page_url": url, "discovered_posts": len(found),
                            "status": status, "discovery": discovery})
            posts.extend(found)
        except (ValueError, URLError, TimeoutError) as error:
            errors.append({"url": url, "error": str(error)})
    now = datetime.now(VIETNAM)
    data = {"sources": sources, "errors": errors, "submissions": len(submitted), "needs_review": []}
    with closing(open_state(args.state)) as state, state:
        data["cleanup"] = prune_state(state, now)
        data["posts"] = collect_posts(posts, errors, state=state, now=now, submitted=submitted, review=data["needs_review"])
        cleanup = prune_state(state, datetime.now(VIETNAM))
        for key, count in cleanup.items():
            data["cleanup"][key] += count
        data["retained_events"] = [
            json.loads(row[0]) for row in state.execute(
                "SELECT payload FROM scraper_events ORDER BY expires_on, post_url"
            )
        ]

    output = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.write_text(output, encoding="utf-8")
    else:
        sys.stdout.write(output)
    return 0 if data["retained_events"] or (not errors and (args.post or any(
        source["status"] == "ok" for source in sources
    ))) else 2


if __name__ == "__main__":
    sys.exit(main())
