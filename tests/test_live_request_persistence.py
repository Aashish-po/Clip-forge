from __future__ import annotations

from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest

from app import live


def test_manual_request_and_terminal_result_survive_session_recreation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live.jobs, "save", lambda _job: None)
    job: dict[str, Any] = {
        "id": "live-job",
        "dir": str(tmp_path),
        "clips": [],
        "options": {},
        "live": {},
    }
    session = live.Session(job, {})
    session.samples = 20 * live.SR
    session.seg_clock = 20

    queued = session.clip_last(10, "manual-request")
    assert queued["state"] == "queued"
    assert job["live"]["manual_requests"][0]["requestId"] == "manual-request"

    session.manual_clip_requests["clip-one"] = "manual-request"
    session._finish_manual_request({"id": "clip-one"})
    stored = job["live"]["manual_requests"][0]
    assert stored["state"] == "completed"
    assert stored["clipId"] == "clip-one"
    assert job["live"]["manual_clip_requests"] == {}

    restarted = live.Session(deepcopy(job), {})
    assert restarted.manual_requests["manual-request"]["state"] == "completed"


def test_recovery_marks_unstarted_manual_requests_failed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live.creators, "get", lambda _creator_id: None)
    monkeypatch.setattr(live.jobs, "save", lambda _job: None)
    monkeypatch.setattr(live.jobs, "submit_live", lambda callback: callback())
    monkeypatch.setattr(live.creators, "log", lambda *_args: None)
    job: dict[str, Any] = {
        "id": "live-job",
        "creator": "creator-one",
        "dir": str(tmp_path),
        "clips": [],
        "options": {},
        "live": {
            "manual_requests": [
                {
                    "requestId": "manual-request",
                    "seconds": 10,
                    "state": "queued",
                    "clipId": None,
                }
            ]
        },
    }

    live.recover(job)

    request = job["live"]["manual_requests"][0]
    assert request["state"] == "failed"
    assert "restarted" in request["error"]


def test_recovery_keeps_linked_queued_clip_request_processing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live.creators, "get", lambda _creator_id: None)
    monkeypatch.setattr(live.jobs, "save", lambda _job: None)
    submitted: list[Any] = []
    monkeypatch.setattr(live.jobs, "submit_live", submitted.append)
    job: dict[str, Any] = {
        "id": "live-job",
        "creator": "creator-one",
        "dir": str(tmp_path),
        "clips": [{"id": "clip-one", "status": "queued"}],
        "options": {},
        "live": {
            "manual_requests": [
                {
                    "requestId": "manual-request",
                    "seconds": 10,
                    "state": "processing",
                    "clipId": None,
                }
            ],
            "manual_clip_requests": {"clip-one": "manual-request"},
        },
    }

    live.recover(job)

    request = job["live"]["manual_requests"][0]
    assert request["state"] == "processing"
    assert job["live"]["manual_clip_requests"] == {"clip-one": "manual-request"}
    assert len(submitted) == 2
