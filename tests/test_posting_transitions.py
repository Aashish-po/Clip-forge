from __future__ import annotations

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
import sqlalchemy as sa
from sqlalchemy.engine import Engine

from app import ctx, db, posting


@pytest.fixture()
def posting_database(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[Engine, int]]:
    engine = sa.create_engine(
        sa.URL.create("sqlite", database=str(tmp_path / "posting-transitions.db")),
        connect_args={"check_same_thread": False},
        future=True,
    )
    db.meta.create_all(engine)
    with engine.begin() as conn:
        conn.execute(
            db.users.insert(),
            [
                {"id": "owner", "email": "owner@example.test", "created_at": 1},
                {"id": "other", "email": "other@example.test", "created_at": 1},
            ],
        )
        post_id = conn.execute(
            db.posts.insert().values(
                user_id="owner",
                job_id="job-one",
                clip_id="clip-one",
                clip_version=1,
                creator_id="creator-one",
                account_id="account-one",
                account_name="Test account",
                platform="youtube",
                state=posting.PENDING_REVIEW,
                idempotency_key="transition-test-key",
                created_at=1,
                updated_at=1,
            )
        ).inserted_primary_key[0]

    monkeypatch.setattr(db, "engine", engine)
    monkeypatch.setattr(posting, "_mirror_post", lambda _post_id: None)
    yield engine, int(post_id)
    engine.dispose()


def _read_post(engine: Engine, post_id: int):
    with engine.connect() as conn:
        return conn.execute(
            db.posts.select().where(db.posts.c.id == post_id)
        ).fetchone()


def test_approval_and_reschedule_update_only_owned_waiting_delivery(
    posting_database: tuple[Engine, int],
) -> None:
    engine, post_id = posting_database

    with ctx.as_user("owner"):
        posting.approve(str(post_id), 1200, 1300, "approved")
    approved = _read_post(engine, post_id)
    assert approved.state == posting.SCHEDULED
    assert approved.scheduled_at == 1200
    assert approved.veto_until == 1300
    assert approved.decision_reason == "approved"

    with ctx.as_user("other"), pytest.raises(ValueError):
        posting.reschedule(str(post_id), 1800, None, "rescheduled")
    assert _read_post(engine, post_id).scheduled_at == 1200

    with ctx.as_user("owner"):
        posting.reschedule(str(post_id), 1800, None, "rescheduled")
    rescheduled = _read_post(engine, post_id)
    assert rescheduled.scheduled_at == 1800
    assert rescheduled.decision_reason == "rescheduled"


def test_worker_claim_and_cancellation_cannot_both_win(
    posting_database: tuple[Engine, int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine, post_id = posting_database
    with engine.begin() as conn:
        conn.execute(
            db.posts.update()
            .where(db.posts.c.id == post_id)
            .values(state=posting.SCHEDULED, scheduled_at=1)
        )
    monkeypatch.setattr(posting.jobs, "get", lambda _job_id: None)
    monkeypatch.setattr(posting.accounts, "get", lambda _account_id: None)

    start = Barrier(3)

    def cancel() -> None:
        start.wait()
        with ctx.as_user("owner"):
            try:
                posting.cancel(str(post_id))
            except ValueError:
                pass

    def claim() -> None:
        start.wait()
        posting._run_post(post_id)

    with ThreadPoolExecutor(max_workers=2) as pool:
        cancel_future = pool.submit(cancel)
        claim_future = pool.submit(claim)
        start.wait()
        cancel_future.result()
        claim_future.result()

    assert _read_post(engine, post_id).state in {
        posting.CANCELLED,
        posting.RETRY_WAIT,
    }
