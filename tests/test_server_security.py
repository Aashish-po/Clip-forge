from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Self

import pytest
from fastapi.testclient import TestClient

import app.server as srv
from app import (
    auth,
    config,
    creators,
    db,
    jobs,
    live,
    media,
    posting,
    render,
    skip_ad,
    updates,
)


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    ui_dist = tmp_path / "ui" / "dist"
    (ui_dist / "brand").mkdir(parents=True)
    (ui_dist / "assets").mkdir(parents=True)
    (ui_dist / "index.html").write_text("<html>ok</html>", encoding="utf-8")
    (ui_dist / "brand" / "logo.svg").write_text("<svg></svg>", encoding="utf-8")
    (ui_dist / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")

    job_dir = tmp_path / "jobs" / "job_12345678"
    (job_dir / "clips").mkdir(parents=True)
    clip_file = job_dir / "clips" / "clip1.mp4"
    clip_file.write_bytes(b"fake-mp4-data")

    monkeypatch.setattr(srv, "ui", ui_dist)
    monkeypatch.setattr(config, "TMP_DIR", tmp_path / "tmp")
    monkeypatch.setattr(config, "YT_COOKIES", tmp_path / "cookies.txt")
    monkeypatch.setattr(config, "ACCOUNTS", False)
    monkeypatch.setattr(config, "MAX_UPLOAD_MB", 1)
    monkeypatch.setattr(config, "MAX_ACTIVE_JOBS_PER_USER", 4)
    monkeypatch.setattr(config, "PUBLIC_URL", "http://testserver")

    admin_user = SimpleNamespace(
        id="usr_admin_1", email="admin@example.com", is_admin=True, disabled=False
    )
    monkeypatch.setattr(auth, "local_user", lambda: admin_user)
    monkeypatch.setattr(auth, "is_verified", lambda _uid: True)
    monkeypatch.setattr(auth, "throttle", lambda *a, **kw: None)

    fake_job = {
        "id": "job_12345678",
        "dir": str(job_dir),
        "clips": [{"id": "c1", "file": "clip1.mp4", "title": "Sample Clip"}],
        "source": {},
    }
    monkeypatch.setattr(
        jobs, "get", lambda jid: fake_job if jid == "job_12345678" else None
    )
    monkeypatch.setattr(jobs, "job_dir", lambda jid: job_dir)
    monkeypatch.setattr(jobs, "busy_count", lambda: 0)
    monkeypatch.setattr(
        jobs,
        "create",
        lambda src, opts, enqueue=True, creator=None: {
            "id": "job_12345678",
            "dir": str(job_dir),
            "clips": [],
            "source": dict(src),
        },
    )
    monkeypatch.setattr(jobs, "enqueue", lambda job: job)
    monkeypatch.setattr(jobs, "public", lambda job: {"id": job["id"]})
    monkeypatch.setattr(
        creators, "get", lambda cid: {"id": cid} if cid == "cr_1" else None
    )
    monkeypatch.setattr(media, "_yt_refused_until", 0.0)

    # Prevent background threads/DB init during lifespan in unit tests
    monkeypatch.setattr(db, "init", lambda: None)
    monkeypatch.setattr(render, "install_fonts", lambda: None)
    monkeypatch.setattr(jobs, "start", lambda: None)
    monkeypatch.setattr(live, "start", lambda: None)
    monkeypatch.setattr(posting, "start", lambda: None)
    monkeypatch.setattr(skip_ad, "ensure", lambda: False)
    monkeypatch.setattr(updates, "start", lambda: None)

    with TestClient(srv.app, base_url="http://testserver") as c:
        yield c


# ------------------------------------------------------------------ path traversal


def test_brand_serves_valid_asset_and_blocks_traversal(client: TestClient) -> None:
    ok = client.get("/brand/logo.svg")
    assert ok.status_code == 200

    blocked = client.get("/brand/..%2Fassets%2Fapp.js")
    assert blocked.status_code in (400, 404)


def test_media_blocks_dot_dot_and_serves_valid_clip(client: TestClient) -> None:
    ok = client.get("/media/job_12345678/clip1.mp4")
    assert ok.status_code == 200

    bad = client.get("/media/job_12345678/..%2F..%2Fetc%2Fpasswd")
    assert bad.status_code in (400, 404)


def test_chunked_upload_rejects_invalid_upid(client: TestClient) -> None:
    bad_upid = "../../etc"
    res = client.put(f"/api/upload/{bad_upid}/0", content=b"abc")
    assert res.status_code in (400, 404)


def test_post_clip_requires_explicit_accounts_and_version(client: TestClient) -> None:
    response = client.post(
        "/api/jobs/job_12345678/clips/c1/post",
        json={},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_REQUEST"


def test_post_clip_rejects_stale_version_before_account_lookup(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    stale_job = {
        "id": "job_12345678",
        "clips": [{"id": "c1", "status": "done", "version": 2}],
    }
    monkeypatch.setattr(jobs, "get", lambda _jid: stale_job)
    response = client.post(
        "/api/jobs/job_12345678/clips/c1/post",
        json={"accountIds": ["account-1"], "expectedClipVersion": 1},
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "CLIP_VERSION_CONFLICT"
    assert response.json()["meta"]["currentVersion"] == 2


def test_schedule_rejects_invalid_limit_before_database_access(
    client: TestClient,
) -> None:
    response = client.get("/api/schedule?limit=201")
    assert response.status_code == 422
    assert response.json()["code"] == "INVALID_LIMIT"


def test_live_status_does_not_claim_missing_recording_is_active(
    client: TestClient,
) -> None:
    response = client.get("/api/live/job_12345678/status")
    assert response.status_code == 404
    assert response.json()["code"] == "RESOURCE_NOT_FOUND"


def test_inbox_reads_delivery_state_from_outbox_mirror(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    job = {
        "id": "job_12345678",
        "creator": "cr_1",
        "clips": [
            {
                "id": "clip-1",
                "version": 4,
                "status": "done",
                "start": 2,
                "end": 8,
                "posts": {"delivery-1": {"state": posting.SCHEDULED}},
            },
            {
                "id": "clip-2",
                "version": 3,
                "status": "done",
                "start": 2,
                "end": 8,
                "posts": {},
            },
        ],
    }
    monkeypatch.setattr(jobs, "list_jobs", lambda: [job])
    response = srv.list_inbox()
    assert [item["clipId"] for item in response["clips"]] == ["clip-2"]
    assert response["clips"][0]["clipVersion"] == 3


def test_schedule_review_actions_apply_policy_time_and_state_guards(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    delivery = SimpleNamespace(state=posting.PENDING_REVIEW)
    approved_calls: list[tuple[str, float, float | None, str]] = []
    rescheduled_calls: list[tuple[str, float, float | None, str]] = []

    class Result:
        def fetchone(self) -> SimpleNamespace:
            return delivery

    class Connection:
        def __enter__(self) -> Self:
            return self

        def __exit__(self, *_args: object) -> bool | None:
            return None

        def execute(self, *_args: object) -> Result:
            return Result()

    class Engine:
        def connect(self) -> Connection:
            return Connection()

    def approve(
        pid: str, scheduled_at: float, veto_until: float | None, reason: str
    ) -> None:
        approved_calls.append((pid, scheduled_at, veto_until, reason))
        delivery.state = posting.SCHEDULED

    monkeypatch.setattr(srv, "_owned_delivery_or_404", lambda _pid: delivery)
    monkeypatch.setattr(
        srv,
        "_delivery_policy_target",
        lambda _row: (None, None, None, "policy review", 3000),
    )
    monkeypatch.setattr(
        srv, "_delivery_dto", lambda _row: {"id": "12", "state": delivery.state}
    )
    monkeypatch.setattr(srv, "time", SimpleNamespace(time=lambda: 1000))
    monkeypatch.setattr(srv, "db", SimpleNamespace(engine=Engine(), posts=db.posts))
    monkeypatch.setattr(posting, "approve", approve)
    monkeypatch.setattr(
        posting,
        "reschedule",
        lambda pid, scheduled_at, veto_until, reason: rescheduled_calls.append(
            (pid, scheduled_at, veto_until, reason)
        ),
    )

    headers = {"Origin": "http://testserver"}
    approved = client.post("/api/schedule/12/approve", headers=headers)
    assert approved.status_code == 200
    assert approved_calls == [("12", 3000, 3000, "policy review")]

    rescheduled = client.patch(
        "/api/schedule/12",
        json={"scheduledFor": "1970-01-01T00:33:20Z"},
        headers=headers,
    )
    assert rescheduled.status_code == 200
    assert rescheduled_calls == [("12", 3000, 3000, "policy review")]

    delivery.state = posting.UPLOADING
    rejected = client.patch(
        "/api/schedule/12",
        json={"scheduledFor": "1970-01-01T00:33:20Z"},
        headers=headers,
    )
    assert rejected.status_code == 409
    assert rejected.json()["code"] == "POST_NOT_RESCHEDULABLE"


# ------------------------------------------------------------------ upload limits & extensions


def test_upload_rejects_disallowed_extension(client: TestClient) -> None:
    res = client.post(
        "/api/upload",
        files={"file": ("payload.exe", b"MZ\x90\x00", "application/octet-stream")},
        headers={"Origin": "http://testserver"},
    )
    assert res.status_code == 400


def test_upload_rejects_oversized_file(client: TestClient) -> None:
    oversized = b"x" * (2 * 1024 * 1024)  # Exceeds MAX_UPLOAD_MB = 1
    res = client.post(
        "/api/upload",
        files={"file": ("clip.mp4", oversized, "video/mp4")},
        headers={"Origin": "http://testserver"},
    )
    assert res.status_code in (400, 413)


def test_upload_accepts_valid_mp4(client: TestClient) -> None:
    res = client.post(
        "/api/upload",
        files={"file": ("my video.mp4", b"0000ftypmp42", "video/mp4")},
        headers={"Origin": "http://testserver"},
    )
    assert res.status_code == 200
    assert res.json()["id"] == "job_12345678"


# ------------------------------------------------------------------ cookie domain checks


def test_youtube_cookie_domain_validation() -> None:
    assert srv._is_youtube_cookie_domain(".youtube.com") is True
    assert srv._is_youtube_cookie_domain("www.youtube.com") is True
    assert srv._is_youtube_cookie_domain("notyoutube.com") is False
    assert srv._is_youtube_cookie_domain("youtube.com.evil.example") is False


def test_yt_cookies_put_rejects_lookalike_domain(client: TestClient) -> None:
    bad_cookie = (
        "# Netscape HTTP Cookie File\n.notyoutube.com\tTRUE\t/\tFALSE\t0\tSID\tval\n"
    )
    res = client.put(
        "/api/youtube-cookies",
        json={"text": bad_cookie},
        headers={"Origin": "http://testserver"},
    )
    assert res.status_code == 400


# ------------------------------------------------------------------ Gate middleware


def test_gate_blocks_cross_origin_post_and_bad_host(client: TestClient) -> None:
    cross_site = client.post(
        "/api/creators",
        json={"name": "Creator A"},
        headers={"Origin": "http://evil.example"},
    )
    assert cross_site.status_code == 403

    bad_host = client.get("/healthz", headers={"Host": "evil.example"})
    assert bad_host.status_code == 403


def test_gate_enforces_auth_when_accounts_enabled(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "ACCOUNTS", True)
    monkeypatch.setattr(auth, "user_for", lambda cookie, fresh=False: None)

    unauth_api = client.get("/api/jobs")
    assert unauth_api.status_code == 401

    unauth_app = client.get("/app", follow_redirects=False)
    assert unauth_app.status_code == 303
    assert unauth_app.headers["location"] == "/login"
