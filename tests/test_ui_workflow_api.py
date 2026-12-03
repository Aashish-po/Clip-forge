from __future__ import annotations

from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine

import app.server as srv
from app import (
    accounts,
    auth,
    config,
    creators,
    ctx,
    db,
    jobs,
    live,
    posting,
    render,
    skip_ad,
    updates,
)


@pytest.fixture()
def workflow_client(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[TestClient, Engine, dict[str, object]]]:
    database_path = tmp_path / "workflow.db"
    database_url = sa.URL.create("sqlite", database=str(database_path))
    engine = sa.create_engine(database_url, future=True)
    db.meta.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            db.users.insert().values(
                id="usr_workflow_owner",
                email="workflow-owner@example.test",
                created_at=1,
            )
        )
        conn.execute(
            db.users.insert().values(
                id="usr_workflow_other",
                email="workflow-other@example.test",
                created_at=1,
            )
        )

    job: dict[str, object] = {
        "id": "job_workflow_1",
        "user": "usr_workflow_owner",
        "creator": "creator_workflow",
        "title": "Workflow test",
        "uploader": "Workflow test streamer",
        "dir": str(tmp_path),
        "source": {"rights": "owned"},
        "ai": {},
        "options": {},
        "clips": [
            {
                "id": "clip_workflow_1",
                "title": "Ready clip",
                "file": "clip.mp4",
                "status": "done",
                "version": 4,
                "score": 80,
                "start": 10,
                "end": 30,
            }
        ],
    }
    account = {
        "id": "account_workflow_1",
        "name": "Test channel",
        "platform": "youtube",
        "token": "test-token",
        "autonomy": 1,
    }
    decision: dict[str, object] = {"allowed": True, "reason": "Ready to post."}

    monkeypatch.setattr(db, "engine", engine)
    monkeypatch.setattr(config, "ACCOUNTS", False)
    monkeypatch.setattr(config, "PUBLIC_URL", "http://testserver")
    monkeypatch.setattr(srv, "ui", tmp_path)
    monkeypatch.setattr(srv, "db", db)
    monkeypatch.setattr(
        auth,
        "local_user",
        lambda: SimpleNamespace(
            id="usr_workflow_owner",
            email="workflow-owner@example.test",
            is_admin=True,
            disabled=False,
        ),
    )
    monkeypatch.setattr(auth, "is_verified", lambda _uid: True)
    monkeypatch.setattr(auth, "throttle", lambda *args, **kwargs: None)
    monkeypatch.setattr(
        jobs,
        "get",
        lambda jid: job if jid == job["id"] and job["user"] == ctx.uid() else None,
    )
    monkeypatch.setattr(
        accounts, "get", lambda aid: account if aid == account["id"] else None
    )
    monkeypatch.setattr(accounts, "list_accounts", lambda: [account])
    monkeypatch.setattr(
        posting,
        "_decide_post_rights",
        lambda *_args: (
            bool(decision["allowed"]),
            str(decision["reason"]),
            None,
        ),
    )
    monkeypatch.setattr(posting, "_mirror_post", lambda _post_id: None)
    monkeypatch.setattr(creators, "log", lambda *_args: None)
    monkeypatch.setattr(db, "init", lambda: None)
    monkeypatch.setattr(render, "install_fonts", lambda: None)
    monkeypatch.setattr(jobs, "start", lambda: None)
    monkeypatch.setattr(live, "start", lambda: None)
    monkeypatch.setattr(posting, "start", lambda: None)
    monkeypatch.setattr(skip_ad, "ensure", lambda: False)
    monkeypatch.setattr(updates, "start", lambda: None)

    with TestClient(srv.app, base_url="http://testserver") as client:
        yield client, engine, decision
    engine.dispose()


def _use_account_mode(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, user_id: str
) -> None:
    user = SimpleNamespace(
        id=user_id,
        email=f"{user_id}@example.test",
        is_admin=False,
        disabled=False,
    )
    monkeypatch.setattr(config, "ACCOUNTS", True)
    monkeypatch.setattr(auth, "user_for", lambda _token, fresh=False: user)
    client.cookies.set(auth.COOKIE, f"session-{user_id}")


@pytest.mark.parametrize("account_mode", [False, True], ids=["local", "accounts"])
def test_posting_uses_persisted_outbox_and_rejects_partial_accounts(
    workflow_client: tuple[TestClient, Engine, dict[str, object]],
    account_mode: bool,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, engine, decision = workflow_client
    if account_mode:
        _use_account_mode(client, monkeypatch, "usr_workflow_owner")
    url = "/api/jobs/job_workflow_1/clips/clip_workflow_1/post"
    body = {
        "accountIds": ["account_workflow_1"],
        "expectedClipVersion": 4,
    }
    headers = {"Origin": "http://testserver"}

    first = client.post(url, json=body, headers=headers)
    assert first.status_code == 202
    assert first.json()["createdCount"] == 1
    delivery_id = first.json()["deliveries"][0]["id"]

    replay = client.post(url, json=body, headers=headers)
    assert replay.status_code == 200
    assert replay.json()["replayedCount"] == 1
    assert replay.json()["deliveries"][0]["id"] == delivery_id

    partial = client.post(
        url,
        json={
            "accountIds": ["account_workflow_1", "foreign-account"],
            "expectedClipVersion": 4,
        },
        headers=headers,
    )
    assert partial.status_code == 409
    assert partial.json()["code"] == "ACCOUNT_UNAVAILABLE"

    with ctx.as_user("usr_workflow_owner"):
        job = jobs.get("job_workflow_1")
        assert job is not None
        job["clips"].append(
            {
                "id": "clip_workflow_2",
                "title": "Needs review",
                "status": "done",
                "version": 1,
                "score": 20,
            }
        )
    decision["allowed"] = False
    review = client.post(
        "/api/jobs/job_workflow_1/clips/clip_workflow_2/post",
        json={
            "accountIds": ["account_workflow_1"],
            "expectedClipVersion": 1,
        },
        headers=headers,
    )
    assert review.status_code == 202
    assert review.json()["queuedCount"] == 0
    assert review.json()["pendingReviewCount"] == 1
    decision["allowed"] = True

    with engine.connect() as conn:
        rows = conn.execute(
            sa.select(sa.func.count()).select_from(db.posts)
        ).scalar_one()
    assert rows == 2

    rejected = client.post(
        "/api/jobs/job_workflow_1/clips/clip_workflow_1/reject",
        json={},
        headers=headers,
    )
    assert rejected.status_code == 409
    assert rejected.json()["code"] == "DELIVERY_ALREADY_QUEUED"


@pytest.mark.parametrize("account_mode", [False, True], ids=["local", "accounts"])
def test_schedule_survives_engine_restart_and_hides_foreign_deliveries(
    workflow_client: tuple[TestClient, Engine, dict[str, object]],
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    request: pytest.FixtureRequest,
    account_mode: bool,
) -> None:
    client, engine, decision = workflow_client
    if account_mode:
        _use_account_mode(client, monkeypatch, "usr_workflow_owner")
    scheduled_for = datetime.now(UTC) + timedelta(days=1)
    offset_time = scheduled_for.astimezone(timezone(timedelta(hours=5, minutes=45)))
    wire_time = offset_time.isoformat()
    response = client.post(
        "/api/schedule",
        json={
            "jobId": "job_workflow_1",
            "clipId": "clip_workflow_1",
            "expectedClipVersion": 4,
            "accountIds": ["account_workflow_1"],
            "scheduledFor": wire_time,
        },
        headers={"Origin": "http://testserver"},
    )
    assert response.status_code == 201
    delivery = response.json()["items"][0]
    assert delivery["scheduledFor"].endswith("Z")
    persisted_time = datetime.fromisoformat(delivery["scheduledFor"])
    assert abs((persisted_time - scheduled_for).total_seconds()) < 1
    delivery_id = int(delivery["id"])

    decision["allowed"] = False
    blocked = client.post(
        "/api/schedule",
        json={
            "jobId": "job_workflow_1",
            "clipId": "clip_workflow_1",
            "expectedClipVersion": 4,
            "accountIds": ["account_workflow_1"],
            "scheduledFor": wire_time,
        },
        headers={"Origin": "http://testserver"},
    )
    assert blocked.status_code == 409
    assert blocked.json()["code"] == "POLICY_BLOCKED"
    decision["allowed"] = True

    with engine.begin() as conn:
        conn.execute(
            db.posts.insert().values(
                user_id="usr_workflow_other",
                job_id="job_foreign",
                clip_id="clip_foreign",
                clip_version=1,
                creator_id="creator_foreign",
                account_id="account_foreign",
                account_name="Foreign channel",
                platform="youtube",
                state=posting.SCHEDULED,
                idempotency_key="foreign-workflow-key",
                scheduled_at=scheduled_for.timestamp(),
                created_at=1,
                updated_at=1,
            )
        )
        foreign_id: str = conn.execute(
            sa.select(db.posts.c.id).where(db.posts.c.job_id == "job_foreign")
        ).scalar_one()

    reopened = sa.create_engine(
        sa.URL.create("sqlite", database=str(tmp_path / "workflow.db")),
        future=True,
    )
    request.addfinalizer(reopened.dispose)
    monkeypatch.setattr(db, "engine", reopened)
    listing = client.get("/api/schedule")
    assert listing.status_code == 200
    assert [item["id"] for item in listing.json()["items"]] == [str(delivery_id)]

    foreign_cancel = client.delete(
        f"/api/schedule/{foreign_id}",
        headers={"Origin": "http://testserver"},
    )
    assert foreign_cancel.status_code == 404

    cancellation = client.delete(
        f"/api/schedule/{delivery_id}",
        headers={"Origin": "http://testserver"},
    )
    assert cancellation.status_code == 204
    with reopened.connect() as conn:
        state: str = conn.execute(
            sa.select(db.posts.c.state).where(db.posts.c.id == delivery_id)
        ).scalar_one()
    assert state == posting.CANCELLED


@pytest.mark.parametrize("account_mode", [False, True], ids=["local", "accounts"])
def test_live_clip_requests_are_bounded_idempotent_and_owner_scoped(
    workflow_client: tuple[TestClient, Engine, dict[str, object]],
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    account_mode: bool,
) -> None:
    client, _engine, _decision = workflow_client
    if account_mode:
        _use_account_mode(client, monkeypatch, "usr_workflow_owner")
    with ctx.as_user("usr_workflow_owner"):
        job = jobs.get("job_workflow_1")
    assert job is not None
    session = live.Session(
        job,
        {"max_len": 60, "ai_every_min": 3, "style": "bounce", "layout": "blur"},
    )
    session.samples = 20 * live.SR
    session.seg_clock = 20
    session.segments = [(tmp_path / "segment.ts", 0, 20)]
    monkeypatch.setitem(live.SESSIONS, "job_workflow_1", session)
    monkeypatch.setattr(jobs, "save", lambda _job: None)
    setting_updates: list[dict[str, object]] = []
    monkeypatch.setattr(
        creators,
        "update",
        lambda _creator_id, values: setting_updates.append(values),
    )
    headers = {"Origin": "http://testserver"}
    request = {
        "seconds": 10,
        "requestId": "manual-request-one",
    }

    created = client.post(
        "/api/live/job_workflow_1/clip",
        json=request,
        headers=headers,
    )
    assert created.status_code == 202
    replay = client.post(
        "/api/live/job_workflow_1/clip",
        json=request,
        headers=headers,
    )
    assert replay.status_code == 200
    assert replay.json()["replayed"] is True
    mismatch = client.post(
        "/api/live/job_workflow_1/clip",
        json={**request, "seconds": 9},
        headers=headers,
    )
    assert mismatch.status_code == 409
    assert mismatch.json()["code"] == "REQUEST_ID_CONFLICT"

    submitted: list[Callable[[], object]] = []
    monkeypatch.setattr(
        live.brain,  # type: ignore[attr-defined]
        "describe",
        lambda *_args, **_kwargs: {
            "score": 0,
            "category": "other",
            "hook": "",
            "title": "Workflow test",
            "description": "",
            "hashtags": [],
            "highlight_words": [],
        },
    )
    monkeypatch.setattr(live.hashtags, "apply", lambda *_args: None)  # type: ignore[attr-defined]
    monkeypatch.setattr(live.jobs, "submit_live", submitted.append)  # type: ignore[attr-defined]
    monkeypatch.setattr(session, "_game", lambda: "")
    monkeypatch.setattr(
        session,
        "_render_clip",
        lambda clip: clip.update(status="done", file="manual-clip.mp4"),
    )
    session.t_done = 20
    assert session.manual and session.manual[0]["end"] <= session.t_done
    session._manual_step()
    assert session.manual_requests["manual-request-one"]["state"] == "processing", (
        session.manual_requests["manual-request-one"].get("error")
    )
    assert len(submitted) == 1
    submitted[0]()

    status = client.get("/api/live/job_workflow_1/status")
    assert status.status_code == 200
    manual_request = status.json()["manualRequests"][0]
    assert manual_request["requestId"] == "manual-request-one"
    assert manual_request["state"] == "completed"
    assert manual_request["clipId"] == "clip001"
    assert job["clips"][-1]["file"] == "manual-clip.mp4"

    settings = client.patch(
        "/api/live/job_workflow_1/settings",
        json={"analysisEveryMin": 5},
        headers=headers,
    )
    assert settings.status_code == 200
    assert session.settings["ai_every_min"] == 5
    assert setting_updates == [{"ai_every_min": 5}]

    _use_account_mode(client, monkeypatch, "usr_workflow_other")
    foreign = client.get("/api/live/job_workflow_1/status")
    assert foreign.status_code == 404
