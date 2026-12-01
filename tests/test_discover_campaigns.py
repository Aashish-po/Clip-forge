"""Live discovery and campaigns use local snapshots here; tests never contact third-party services."""

from __future__ import annotations

import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from email.message import Message
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(tempfile.mkdtemp(prefix="clipgrid-discover-test-"))
os.environ.update(
    CLIPGRID_DATA=str(DATA),
    CLIPGRID_ACCOUNTS="0",
    CLIPGRID_DISCOVER="1",
    CLIPGRID_CAMPAIGNS="1",
    CLIPGRID_FIXTURES=str(ROOT / "tests" / "fixtures" / "discover"),
    DATABASE_URL="",
    CLIPGRID_FETCH_MODEL="0",
    CLIPGRID_UPDATE_CHECK="0",
)
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from app import auth, cache, campaigns, config, ctx, db, discover, jobs, server  # noqa: E402

db.init()
client = TestClient(server.app, base_url="http://127.0.0.1:8090")
origin = {"Origin": "http://127.0.0.1:8090"}
fails: list[str] = []


def check(name: str, got: Any, want: Any = True) -> None:
    ok = want(got) if callable(want) else got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"   got {got!r}"))
    if not ok:
        fails.append(name)


def run() -> None:
    status = client.get("/api/status").json()
    check(
        "feature flags are published",
        status["features"],
        {"discover": True, "campaigns": True},
    )

    live = client.get("/api/discover/live?lang=zz&kind=gaming")
    check("live streams load from the offline fixture", live.status_code, 200)
    if live.status_code == 200:
        row = live.json()["streams"][0]
        check("unsupported language falls back to English", row["lang"], "en")
        check(
            "gaming row contains normalized channel and category",
            (row["key"], row["game"]),
            ("twitch:fixture_channel", "Fixture Game"),
        )
        check(
            "remote image URL is proxied",
            row["thumb"].startswith("/api/discover/img?u="),
        )

    tracked = client.post(
        "/api/creators", json={"name": "Tracked streamer"}, headers=origin
    )
    check("tracked streamer is created for discovery", tracked.status_code, 200)
    if tracked.status_code == 200:
        client.put(
            f"/api/creators/{tracked.json()['id']}",
            json={
                "channel": "https://www.youtube.com/@tracked",
                "channels": {"youtube": "https://www.youtube.com/@tracked"},
            },
            headers=origin,
        )

    famous = client.get("/api/discover/famous")
    check("famous streamers load without external requests", famous.status_code, 200)
    if famous.status_code == 200:
        kai = next(
            row for row in famous.json()["streamers"] if row["name"] == "Kai Cenat"
        )
        check(
            "famous live state is mapped",
            (kai["live"]["platform"], kai["live"]["embed"]),
            ("twitch", "kaicenat"),
        )
        check(
            "Twitch featured streams require a click before playback",
            kai["live"]["gated"],
        )
        tracked_row = next(
            row
            for row in famous.json()["streamers"]
            if row["name"] == "Tracked streamer"
        )
        check(
            "tracked YouTube channels are added per user",
            (tracked_row["group"], tracked_row["live"]["embed"]),
            ("tracked", "fixture-video-id"),
        )
    check(
        "famous list works without a creator context",
        bool(discover.famous()["streamers"]),
    )

    search = client.get("/api/discover/search?q=fixture_channel")
    check(
        "channel search returns the matching stream",
        search.status_code == 200
        and search.json()["streams"][0]["key"] == "twitch:fixture_channel",
    )
    check(
        "HTTP images are rejected without fetching",
        client.get(
            "/api/discover/img", params={"u": "http://static-cdn.jtvnw.net/a.jpg"}
        ).status_code,
        404,
    )
    check(
        "off-list image hosts are rejected",
        client.get(
            "/api/discover/img", params={"u": "https://example.com/a.jpg"}
        ).status_code,
        404,
    )
    check(
        "invalid proxy widths are rejected",
        client.get(
            "/api/discover/img",
            params={"u": "https://static-cdn.jtvnw.net/a.jpg", "w": "999"},
        ).status_code,
        404,
    )

    original_top_live = discover.top_live
    try:
        discover.top_live = lambda *_args: (_ for _ in ()).throw(
            discover.Unavailable(discover.TWITCH_DOWN)
        )
        unavailable = client.get("/api/discover/live?lang=fr&kind=all")
        check(
            "upstream live errors map to a safe 503",
            (unavailable.status_code, unavailable.json().get("detail")),
            (503, discover.TWITCH_DOWN),
        )
    finally:
        discover.top_live = original_top_live

    original_fetch_for_route = discover._fetch_image
    try:
        discover._lru.clear()
        discover._fetch_image = lambda url: (b"fixture image", "image/jpeg")
        preview = client.get(
            "/api/discover/img",
            params={
                "u": "https://static-cdn.jtvnw.net/previews-ttv/live_user_fixture-640x360.jpg",
                "w": "640",
            },
        )
        check(
            "proxy returns images with the short preview cache lifetime",
            (preview.status_code, preview.headers.get("cache-control")),
            (200, "private, max-age=240"),
        )
    finally:
        discover._fetch_image = original_fetch_for_route
        discover._lru.clear()

    listing = client.get("/api/campaigns")
    check("public campaigns parse from the offline fixture", listing.status_code, 200)
    if listing.status_code == 200:
        public = next(
            row for row in listing.json()["campaigns"] if row["id"] == "f1234567"
        )
        check(
            "campaign listing normalizes payout and budget",
            (public["rate"], public["left"], public["platforms"]),
            (2.5, 8000.0, ["TikTok", "YouTube"]),
        )
        check(
            "public campaign images use the proxy",
            public["thumb"].startswith("/api/discover/img?u="),
        )

    original_campaign_list = campaigns.merged
    try:
        campaigns.merged = lambda: (_ for _ in ()).throw(
            campaigns.Unavailable(campaigns.CAMPAIGNS_DOWN)
        )
        unavailable = client.get("/api/campaigns")
        check(
            "campaign upstream errors map to a safe 503",
            (unavailable.status_code, unavailable.json().get("detail")),
            (503, campaigns.CAMPAIGNS_DOWN),
        )
    finally:
        campaigns.merged = original_campaign_list

    detail = client.get("/api/campaigns/f1234567")
    check("public campaign detail is available", detail.status_code, 200)
    if detail.status_code == 200:
        check(
            "detail contains the full brief and platform pay",
            (detail.json()["brief"], detail.json()["pay"][0]["rate"]),
            ("Full fixture campaign brief.", 2.5),
        )

    created = client.post(
        "/api/campaigns",
        json={
            "name": "My test campaign",
            "brand": "My brand",
            "rate": 3.5,
            "budget": 1200,
            "hashtags": "#clip #brand",
        },
        headers=origin,
    )
    check("own campaign can be created", created.status_code, 200)
    if created.status_code == 200:
        own = created.json()
        key = own["key"]
        check(
            "own campaign has a scoped key and cleaned tags",
            (len(key), own["hashtags"]),
            (8, ["#clip", "#brand"]),
        )

        updated = client.put(
            f"/api/campaigns/{key}",
            json={"name": "Updated test campaign", "ready": True},
            headers=origin,
        )
        check(
            "own campaign can be edited",
            updated.status_code == 200 and updated.json()["ready"],
        )

        creator = client.post(
            "/api/creators", json={"name": "Campaign streamer"}, headers=origin
        )
        check("campaign streamer can be created", creator.status_code, 200)
        if creator.status_code == 200:
            creator_id = creator.json()["id"]
            used = client.post(
                f"/api/campaigns/{key}/use",
                json={"creator_id": creator_id},
                headers=origin,
            )
            check(
                "campaign can be linked to a creator",
                used.status_code == 200
                and used.json()["creator"]["campaign_use"] == key,
            )
            usage = client.get(f"/api/campaigns/{key}/usage")
            check(
                "usage lists the linked creator",
                usage.status_code == 200 and usage.json()["creators"][0]["current"],
            )

            creator_data = client.get(f"/api/creators/{creator_id}").json()
            check(
                "creator campaign fields survive normalization",
                creator_data["campaign_keys"],
                [key],
            )
            with ctx.as_user(auth.local_user().id):
                job = jobs.create(
                    {"type": "link", "url": "https://youtube.com/watch?v=fixture"},
                    {},
                    enqueue=False,
                    creator=creator_id,
                )
            check(
                "new jobs retain the selected campaign metadata",
                job["options"]["campaign"]["key"],
                key,
            )

        bad_logo = client.post(
            f"/api/campaigns/{key}/logo",
            files={"file": ("logo.png", b"not an image", "image/png")},
            headers=origin,
        )
        check(
            "logo bytes are validated, not trusted by filename",
            bad_logo.status_code,
            400,
        )
        good_logo = client.post(
            f"/api/campaigns/{key}/logo",
            files={"file": ("logo.png", b"\x89PNG\r\n\x1a\nfixture", "image/png")},
            headers=origin,
        )
        check("valid logo uploads through the Gate cap", good_logo.status_code, 200)
        check(
            "uploaded logo is served privately",
            client.get(f"/api/campaigns/{key}/logo").headers.get("cache-control"),
            "private, max-age=300",
        )
        removed = client.delete(f"/api/campaigns/{key}", headers=origin)
        check("own campaign can be removed", removed.status_code, 200)
        if creator.status_code == 200:
            check(
                "deleting campaign clears creator links",
                client.get(f"/api/creators/{creator.json()['id']}").json()[
                    "campaign_keys"
                ],
                [],
            )
        check(
            "removed campaign key is no longer visible",
            client.get(f"/api/campaigns/{key}").status_code,
            404,
        )

    owner, _ = auth._create("campaign-owner@example.test", "Owner", password_hash="x")
    other, _ = auth._create("campaign-other@example.test", "Other", password_hash="x")
    with ctx.as_user(owner.id):
        private = campaigns.own_create({"name": "Private record"})
    with ctx.as_user(other.id):
        check(
            "another user cannot read a campaign key",
            campaigns.get_own(private["key"]),
            None,
        )
        check(
            "another user cannot delete a campaign key",
            campaigns.own_delete(private["key"]),
            False,
        )
        check(
            "tracked channels are not leaked through the shared famous cache",
            all(
                row["name"] != "Tracked streamer"
                for row in discover.famous()["streamers"]
            ),
        )

    cache.forget("test:single-flight")
    single_flight_calls = 0
    calls_lock = threading.Lock()

    def make_value() -> str:
        nonlocal single_flight_calls
        with calls_lock:
            single_flight_calls += 1
        time.sleep(0.05)
        return "shared result"

    with ThreadPoolExecutor(max_workers=8) as pool:
        values = list(
            pool.map(
                lambda _i: cache.shared("test:single-flight", 60, make_value), range(8)
            )
        )
    check(
        "cold shared cache fetches once for concurrent callers",
        (single_flight_calls, set(values)),
        (1, {"shared result"}),
    )

    try:
        discover.image("https://evil.example/picture.jpg", 640)
        rejected = False
    except discover.BadImage:
        rejected = True
    check("proxy rejects hosts outside the allowlist", rejected)

    class FakeResponse:
        def __init__(self, content_type: str, body: bytes) -> None:
            self.status = 200
            self.headers = {
                "Content-Type": content_type,
                "Content-Length": str(len(body)),
            }
            self.body = body

        def __enter__(self) -> FakeResponse:
            return self

        def __exit__(self, *_args: Any) -> None:
            return None

        def read(self, limit: int) -> bytes:
            return self.body[:limit]

    class FakeOpener(urllib.request.OpenerDirector):
        def __init__(self, result: Any) -> None:
            super().__init__()
            self.result = result

        def open(self, fullurl: Any, data: Any = None, timeout: Any = None) -> Any:
            if isinstance(self.result, BaseException):
                raise self.result
            return self.result

    original_opener = discover._image_opener
    valid_url = "https://static-cdn.jtvnw.net/fixture.jpg"
    try:
        discover._image_opener = lambda: FakeOpener(
            FakeResponse("image/svg+xml", b"<svg/>")
        )
        try:
            discover._fetch_image(valid_url)
            svg_rejected = False
        except discover.BadImage:
            svg_rejected = True
        check("SVG is rejected by the image proxy", svg_rejected)

        discover._image_opener = lambda: FakeOpener(
            FakeResponse("image/jpeg", b"x" * (discover.MAX_IMAGE + 1))
        )
        try:
            discover._fetch_image(valid_url)
            large_rejected = False
        except discover.BadImage:
            large_rejected = True
        check("images over 600 KB are rejected", large_rejected)

        discover._image_opener = lambda: FakeOpener(
            urllib.error.HTTPError(valid_url, 302, "redirect", Message(), None)
        )
        try:
            discover._fetch_image(valid_url)
            redirect_rejected = False
        except discover.BadImage:
            redirect_rejected = True
        check("image redirects are refused", redirect_rejected)
    finally:
        discover._image_opener = original_opener

    original_fetch = discover._fetch_image
    fetches = 0

    def fake_fetch(url: str) -> tuple[bytes, str]:
        nonlocal fetches
        fetches += 1
        return b"fixture image", "image/jpeg"

    try:
        discover._lru.clear()
        discover._fetch_image = fake_fetch
        discover.image(valid_url, 160)
        discover.image(valid_url, 160)
        check("repeat image requests use the in-memory LRU", fetches, 1)
    finally:
        discover._fetch_image = original_fetch
        discover._lru.clear()

    config.DISCOVER = False
    check(
        "disabled discovery routes are hidden",
        client.get("/api/discover/live").status_code,
        404,
    )
    config.DISCOVER = True

    # ---- YouTube live streams join the Twitch list

    cache.forget()
    both = client.get("/api/discover/live?lang=en&kind=gaming")
    check("live list loads with both platforms", both.status_code, 200)
    if both.status_code == 200:
        streams = both.json()["streams"]
        platforms = {row["platform"] for row in streams}
        check(
            "Twitch and YouTube streams are both listed",
            platforms,
            lambda got: {"twitch", "youtube"} <= got,
        )
        yt = next(row for row in streams if row["platform"] == "youtube")
        check(
            "YouTube row carries its video id, channel and viewers",
            (yt["key"], yt["channels"]["youtube"], yt["viewers"]),
            ("youtube:fixtureyt01", "https://www.youtube.com/@fixturetube", 2480),
        )
        check(
            "YouTube thumbnails go through the image proxy",
            yt["thumb"].startswith("/api/discover/img?u=https%3A%2F%2Fi.ytimg.com%2F"),
        )
        check(
            "YouTube streams play without a click-through",
            yt["gated"],
            False,
        )
        check(
            "compact viewer counts are read",
            next(
                row["viewers"] for row in streams if row["key"] == "youtube:fixtureyt03"
            ),
            1200,
        )
        check(
            "recordings without a live badge are left out",
            all(row["key"] != "youtube:fixtureyt02" for row in streams),
        )
        check("every platform answered, so there are no notes", both.json()["notes"], [])

    # ---- a rejected Twitch cursor must not empty the page

    original_post = discover._post_json
    calls: list[Any] = []

    def one_good_page(query: str, variables: dict[str, Any]) -> Any:
        calls.append(variables.get("a"))
        if variables.get("a"):
            # What Twitch actually answers for a cursor it will not serve: HTTP 200 with an error body.
            return {
                "errors": [{"message": "failed integrity check", "path": ["streams"]}],
                "data": {"streams": None},
            }
        return original_post(query, variables)

    try:
        cache.forget()
        discover._post_json = one_good_page
        partial = client.get("/api/discover/live?lang=en&kind=gaming")
        check(
            "a rejected second page keeps the first page of streams",
            partial.status_code == 200
            and any(
                row["platform"] == "twitch" for row in partial.json()["streams"]
            ),
        )
        check("the second page was actually attempted", any(calls), True)
    finally:
        discover._post_json = original_post
        cache.forget()

    # ---- one platform down still leaves the other on the page

    original_youtube = discover._youtube_rows
    try:
        cache.forget()
        discover._youtube_rows = lambda *_args: (_ for _ in ()).throw(
            discover.Unavailable(discover.YOUTUBE_DOWN)
        )
        half = client.get("/api/discover/live?lang=en&kind=gaming")
        check(
            "Twitch streams survive a quiet YouTube",
            half.status_code == 200
            and bool(half.json()["streams"])
            and half.json()["notes"] == [discover.YOUTUBE_DOWN],
        )
    finally:
        discover._youtube_rows = original_youtube
        cache.forget()

    original_twitch = discover._twitch_rows
    try:
        cache.forget()
        discover._twitch_rows = lambda *_args: (_ for _ in ()).throw(
            discover.Unavailable(discover.TWITCH_DOWN)
        )
        half = client.get("/api/discover/live?lang=en&kind=gaming")
        check(
            "YouTube streams survive a quiet Twitch",
            half.status_code == 200
            and all(
                row["platform"] == "youtube" for row in half.json()["streams"]
            )
            and half.json()["notes"] == [discover.TWITCH_DOWN],
        )

        discover._youtube_rows = lambda *_args: (_ for _ in ()).throw(
            discover.Unavailable(discover.YOUTUBE_DOWN)
        )
        cache.forget()
        none = client.get("/api/discover/live?lang=en&kind=gaming")
        check(
            "both platforms down is a safe 503",
            (none.status_code, none.json().get("detail")),
            (503, discover.BOTH_DOWN),
        )
    finally:
        discover._twitch_rows = original_twitch
        discover._youtube_rows = original_youtube
        cache.forget()

    # ---- untrusted rows from YouTube cannot redirect the page

    check(
        "a row without a resolvable channel is dropped",
        discover._youtube_row(
            {
                "videoId": "fixtureyt04",
                "title": {"runs": [{"text": "No owner"}]},
                "badges": [
                    {"metadataBadgeRenderer": {"style": "BADGE_STYLE_TYPE_LIVE_NOW"}}
                ],
            },
            "en",
        ),
        None,
    )
    check(
        "an off-site channel link is refused",
        discover._youtube_channel(
            {
                "ownerText": {
                    "runs": [
                        {
                            "text": "Evil",
                            "navigationEndpoint": {
                                "browseEndpoint": {
                                    "canonicalBaseUrl": "https://evil.example/@evil"
                                }
                            },
                        }
                    ]
                }
            }
        ),
        "",
    )
    check(
        "a malformed video id is refused",
        discover._youtube_row(
            {
                "videoId": "../../etc/passwd",
                "title": {"runs": [{"text": "Bad id"}]},
                "ownerText": {
                    "runs": [
                        {
                            "text": "Someone",
                            "navigationEndpoint": {
                                "browseEndpoint": {"canonicalBaseUrl": "/@someone"}
                            },
                        }
                    ]
                },
                "badges": [
                    {"metadataBadgeRenderer": {"style": "BADGE_STYLE_TYPE_LIVE_NOW"}}
                ],
            },
            "en",
        ),
        None,
    )
    check(
        "YouTube search results join channel search",
        any(
            row["platform"] == "youtube"
            for row in discover.search("fixture")["streams"]
            if "platform" in row
        ),
    )


try:
    run()
finally:
    client.close()
    db.engine.dispose()
    shutil.rmtree(DATA, ignore_errors=True)

print("ALL PASSED" if not fails else f"{len(fails)} failed")
sys.exit(1 if fails else 0)
