"""Campaign safety regressions. Standalone, temporary data only, no outbound requests."""

from __future__ import annotations

import asyncio
import json
import math
import os
import shutil
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(tempfile.mkdtemp(prefix="clipgrid-campaign-safety-"))
os.environ.update(
    CLIPGRID_DATA=str(DATA),
    CLIPGRID_ACCOUNTS="0",
    CLIPGRID_CAMPAIGNS="1",
    CLIPGRID_FIXTURES=str(DATA / "fixtures"),
    CLIPGRID_FETCH_MODEL="0",
    CLIPGRID_UPDATE_CHECK="0",
    DATABASE_URL="",
)
sys.path.insert(0, str(ROOT))

from fastapi import HTTPException

from app import auth, campaigns, config, creators, ctx, db, jobs, server

PNG = b"\x89PNG\r\n\x1a\nfixture"
GIF = b"GIF89afixture"


class CampaignSafety(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        db.init()
        cls.network = patch(
            "urllib.request.urlopen",
            side_effect=AssertionError("outbound request forbidden"),
        )
        cls.network.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.network.stop()

    def setUp(self) -> None:
        token = uuid.uuid4().hex
        self.owner, _ = auth._create(
            f"owner-{token}@example.test", "Owner", password_hash="x"
        )
        self.other, _ = auth._create(
            f"other-{token}@example.test", "Other", password_hash="x"
        )
        self.context = ctx.as_user(self.owner.id)
        self.context.__enter__()

    def tearDown(self) -> None:
        self.context.__exit__(None, None, None)

    def create(self, **extra):
        return campaigns.own_create({"name": "Saved campaign", **extra})

    def test_owner_scoping_and_partial_update(self) -> None:
        original = self.create(
            brand="Brand",
            brief="Keep this brief",
            hashtags=["#one", "#two"],
            rate=2.5,
            budget=800,
        )
        key = original["key"]
        creators.create({"name": "Same streamer"})
        with ctx.as_user(self.other.id):
            self.assertIsNone(campaigns.get_own(key))
            self.assertEqual(campaigns.own_list(), [])
            self.assertFalse(campaigns.own_delete(key))
            for operation in (
                lambda: campaigns.own_update(key, {"name": "No"}),
                lambda: campaigns.set_logo(key, PNG),
                lambda: campaigns.logo_file(key),
                lambda: campaigns.use(key, "same-streamer"),
                lambda: campaigns.usage(key),
            ):
                with self.assertRaises(campaigns.NotFound):
                    operation()
            with (
                patch.object(campaigns, "listing", return_value=[]),
                patch.object(
                    campaigns,
                    "detail",
                    side_effect=AssertionError("foreign own key fetched"),
                ),
                self.assertRaises(campaigns.NotFound),
            ):
                campaigns.detail_for_user(key)
        saved = campaigns.own_update(
            key,
            {
                "ready": True,
                "user_id": self.other.id,
                "key": "deadbeef",
                "logo": "../../unsafe",
            },
        )
        for field in ("title", "brand", "brief", "hashtags", "rate", "budget", "key"):
            self.assertEqual(saved[field], original[field])
        self.assertTrue(saved["ready"])
        self.assertEqual(saved["logo"], "")
        self.assertIsNone(campaigns.get_own("../deadbeef"))

    def test_finite_numbers_booleans_and_urls(self) -> None:
        for field in ("rate", "budget", "color"):
            for value in (
                True,
                False,
                "NaN",
                "Infinity",
                "-Infinity",
                float("nan"),
                float("inf"),
                "bad",
            ):
                with (
                    self.subTest(field=field, value=value),
                    self.assertRaises(ValueError),
                ):
                    self.create(**{field: value})
        for value in ("false", 1, [], None):
            with self.subTest(ready=value), self.assertRaises(ValueError):
                self.create(ready=value)
        for url in (
            "https://",
            "https:///path",
            "javascript:alert(1)",
            "https://a:b@example.test/",
            "https://example.test:bad/",
            "https://example.test:99999/",
            "https://exa mple.test/",
            "https://example.test/\nnext",
            "https://example.test\\@evil.test/",
            "https://example.test/" + "a" * 500,
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                self.create(url=url)
        self.assertEqual(
            self.create(url="https://example.test/campaign?x=1#brief")["url"],
            "https://example.test/campaign?x=1#brief",
        )
        self.assertEqual(
            self.create(rate=-3, budget=2e20, color=12)["budget"], 1_000_000_000
        )
        public = campaigns.normalise_public(
            {
                "id": "f1234567",
                "payoutSortRaw": "NaN",
                "budgetTotalRaw": "Infinity",
                "creatorCountRaw": "Infinity",
                "launchedAtMs": float("nan"),
            }
        )
        self.assertIsNotNone(public)
        json.dumps(public, allow_nan=False)
        for field in ("rate", "budget", "left", "spent"):
            self.assertTrue(math.isfinite(public[field]))

    def test_import_uses_full_brief_and_only_allowed_overrides(self) -> None:
        detail = {
            "id": "f1234567",
            "title": "Public title",
            "brand": "Public brand",
            "url": "https://example.test/campaign",
            "rate": 2.5,
            "budget": 1000,
            "about": "Short",
            "brief": "Full brief\nSecond line",
        }
        with patch.object(campaigns, "detail", return_value=detail) as read_detail:
            saved = server.create_campaign(
                {
                    "imported_id": "f1234567",
                    "brand": "Override",
                    "user_id": self.other.id,
                }
            )
        read_detail.assert_called_once_with("f1234567")
        self.assertEqual(saved["brief"], "Full brief\nSecond line")
        self.assertEqual(saved["brand"], "Override")
        self.assertEqual(saved["imported_id"], "f1234567")
        with ctx.as_user(self.other.id):
            self.assertIsNone(campaigns.get_own(saved["key"]))
        edited = campaigns.own_update(
            saved["key"], {"name": "New name", "imported_id": "deadbeef"}
        )
        self.assertEqual(edited["imported_id"], "f1234567")
        self.assertEqual(edited["brief"], detail["brief"])

    def test_detail_payload_order_spacing_null_and_split_chunks(self) -> None:
        record = {
            "id": "f1234567",
            "name": "Target",
            "description": "Full fixture campaign brief.",
            "configuration": {
                "budget": 100000,
                "payoutModel": [{"platform": "tiktok", "rate": 250}],
            },
        }
        queries = [
            {
                "state": {"data": {"id": "deadbeef", "name": "Wrong"}},
                "queryKey": ["campaigns", "detail", "deadbeef"],
            },
            {"queryKey": ["campaigns", "detail", "gone"], "state": {"data": None}},
            {
                "queryKey": ["campaigns", "detail", "f1234567"],
                "state": {"data": record},
            },
        ]
        payload = json.dumps({"queries": queries}, indent=2)
        fixtures = [
            payload,
            "<script>self.__next_f.push([1, " + json.dumps(payload) + "])</script>",
        ]
        cut = len(payload) // 2
        fixtures.append(
            "".join(
                "<script>self.__next_f.push([1, " + json.dumps(piece) + "])</script>"
                for piece in (payload[:cut], payload[cut:])
            )
        )
        fixtures.append(
            json.dumps({"queryKey": ["campaigns", "detail"], "data": record})
        )
        for html in fixtures:
            self.assertEqual(campaigns._detail_data(html, "f1234567"), record)
            with patch.object(campaigns, "_page", return_value=html):
                parsed = campaigns._public_detail("f1234567")
            self.assertEqual(
                (parsed["brief"], parsed["pay"][0]["rate"]),
                (record["description"], 2.5),
            )
        missing = json.dumps({"queries": queries[:2]})
        self.assertIsNone(campaigns._detail_data(missing, "f1234567"))
        with (
            patch.object(campaigns, "_page", return_value=missing),
            self.assertRaises(campaigns.NotFound),
        ):
            campaigns._public_detail("f1234567")

    def test_logo_validation_cap_quota_and_safe_path(self) -> None:
        key = self.create()["key"]
        for blob in (b"", b"<svg/>", b"not a png", b"RIFFxxxxBAD!"):
            with self.assertRaises(ValueError):
                campaigns.set_logo(key, blob)
        with patch.object(config, "MAX_LOGO_MB", 0), self.assertRaises(ValueError):
            campaigns.set_logo(key, PNG)
        with (
            patch.object(config, "MAX_USER_GB", 0),
            self.assertRaises(campaigns.StorageFull),
        ):
            campaigns.set_logo(key, PNG)
        self.assertEqual(campaigns.get_own(key)["logo"], "")
        saved = campaigns.set_logo(key, PNG)
        path, mime = campaigns.logo_file(key)
        self.assertEqual(
            (path.name, mime, path.read_bytes()), (key + ".png", "image/png", PNG)
        )
        self.assertTrue(saved["logo"].startswith("/api/campaigns/"))
        with db.engine.begin() as connection:
            connection.execute(
                db.campaigns.update()
                .where(db.campaigns.c.user_id == ctx.uid(), db.campaigns.c.key == key)
                .values(logo="deadbeef.png")
            )
        self.assertIsNone(campaigns.logo_file(key))

    def test_logo_database_and_replace_failures_preserve_old_bytes(self) -> None:
        key = self.create()["key"]
        campaigns.set_logo(key, PNG)
        path, _ = campaigns.logo_file(key)
        for blob in (PNG + b"new", GIF):
            with (
                patch.object(
                    db.engine, "begin", side_effect=RuntimeError("database unavailable")
                ),
                self.assertRaisesRegex(RuntimeError, "database unavailable"),
            ):
                campaigns.set_logo(key, blob)
            self.assertEqual(campaigns.logo_file(key)[0], path)
            self.assertEqual(path.read_bytes(), PNG)
            self.assertFalse(path.with_suffix(".gif").exists())
        with (
            patch.object(
                campaigns.os, "replace", side_effect=OSError("replace failed")
            ),
            self.assertRaises(OSError),
        ):
            campaigns.set_logo(key, PNG + b"replacement")
        self.assertEqual(path.read_bytes(), PNG)
        folder = path.parent
        self.assertFalse(
            any(name.suffix in (".tmp", ".bak") for name in folder.iterdir())
        )
        campaigns.set_logo(key, GIF)
        self.assertFalse(path.exists())
        self.assertEqual(campaigns.logo_file(key)[0].read_bytes(), GIF)
        unrelated = folder / f"{key}.notes"
        unrelated.write_text("keep", encoding="utf-8")
        campaigns.own_delete(key)
        self.assertTrue(unrelated.exists())
        self.assertFalse((folder / f"{key}.gif").exists())

    def test_upload_is_bounded_closed_and_maps_quota(self) -> None:
        key = self.create()["key"]

        class Upload:
            def __init__(self, content=b"", error=None):
                self.content, self.error, self.closed, self.limit = (
                    content,
                    error,
                    False,
                    None,
                )

            async def read(self, size):
                self.limit = size
                if self.error:
                    raise self.error
                return self.content

            async def close(self):
                self.closed = True

        for file, expected in (
            (Upload(b"x" * (config.MAX_LOGO_MB * 1024 * 1024 + 1)), 413),
            (Upload(b"bad"), 400),
        ):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(server.upload_campaign_logo(key, file))
            self.assertEqual(caught.exception.status_code, expected)
            self.assertEqual(file.limit, config.MAX_LOGO_MB * 1024 * 1024 + 1)
            self.assertTrue(file.closed)
        file = Upload(PNG)
        with (
            patch.object(config, "MAX_USER_GB", 0),
            self.assertRaises(HTTPException) as caught,
        ):
            asyncio.run(server.upload_campaign_logo(key, file))
        self.assertEqual(caught.exception.status_code, 507)
        self.assertTrue(file.closed)
        file = Upload(error=OSError("read failed"))
        with self.assertRaises(OSError):
            asyncio.run(server.upload_campaign_logo(key, file))
        self.assertTrue(file.closed)
        file = Upload(PNG)
        with ctx.as_user(self.other.id), self.assertRaises(HTTPException) as caught:
            asyncio.run(server.upload_campaign_logo(key, file))
        self.assertEqual(caught.exception.status_code, 404)
        self.assertIsNone(file.limit)
        self.assertTrue(file.closed)

    def test_creator_links_snapshots_usage_and_deletion_are_scoped(self) -> None:
        key = self.create(hashtags=["brand"])["key"]
        creator = creators.create({"name": "Same streamer"})
        with ctx.as_user(self.other.id):
            other_creator = creators.create({"name": "Same streamer"})
            foreign = self.create()["key"]
        with self.assertRaises(ValueError):
            creators.update(creator["id"], {"campaign_keys": [foreign]})
        linked = campaigns.use(key, creator["id"])["creator"]
        self.assertEqual(linked["campaign_keys"], [key])
        for kind in ("video", "live"):
            job = jobs.create(
                {"name": kind},
                {"campaign": {"key": foreign}},
                enqueue=False,
                creator=creator["id"],
                kind=kind,
            )
            self.assertEqual(
                job["options"]["campaign"],
                {
                    "key": key,
                    "title": "Saved campaign",
                    "brand": "",
                    "hashtags": ["#brand"],
                },
            )
        usage = campaigns.usage(key)
        self.assertEqual(
            (
                len(usage["videos"]),
                len(usage["recordings"]),
                usage["creators"][0]["current"],
            ),
            (1, 1, True),
        )
        campaigns.own_update(key, {"name": "Changed"})
        self.assertEqual(job["options"]["campaign"]["title"], "Saved campaign")
        campaigns.own_delete(key)
        self.assertEqual(creators.get(creator["id"])["campaign_keys"], [])
        self.assertEqual(creators.get(creator["id"])["campaign_use"], "")
        creators.delete(creator["id"])
        with ctx.as_user(self.other.id):
            self.assertIsNotNone(creators.get(other_creator["id"]))
            self.assertEqual(campaigns.usage(foreign)["videos"], [])
        self.assertEqual(job["options"]["campaign"]["key"], key)

    def test_creator_and_job_numbers_are_finite(self) -> None:
        for value in (True, "NaN", "Infinity", float("inf")):
            for field in ("min_len", "rate_per_1k"):
                with (
                    self.subTest(field=field, value=value),
                    self.assertRaises(ValueError),
                ):
                    creators.create({"name": "Invalid", field: value})
            for field in ("max_clips", "range_start"):
                with (
                    self.subTest(field=field, value=value),
                    self.assertRaises(ValueError),
                ):
                    jobs.clean_options({field: value})


if __name__ == "__main__":
    try:
        result = unittest.main(exit=False)
    finally:
        db.engine.dispose()
        shutil.rmtree(DATA, ignore_errors=True)
    sys.exit(0 if result.result.wasSuccessful() else 1)
