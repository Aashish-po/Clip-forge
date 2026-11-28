"""Stage records with cache keys: a crash must not repeat paid LLM/GPU work.

Each heavy step of a job (transcript, clips found, renders) writes a small record
keyed by a hash of its inputs. On resume, a stage whose key still matches is
skipped and its saved result is reused. This is the "lite" version of WP5: the
in-memory queue still runs, but completed stages are not recomputed.
"""

import hashlib
import json
import time
from pathlib import Path
from typing import Any, cast

_FILE = "stages.json"


def key_for(stage: str, **inputs: Any) -> str:
    """Deterministic cache key for a stage given its inputs."""
    blob = stage + "|" + json.dumps(inputs, sort_keys=True, default=str)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]


def _path(job_dir: Any) -> Path:
    return Path(job_dir) / _FILE


def load(job_dir: Any) -> dict[str, Any]:
    p = _path(job_dir)
    if not p.is_file():
        return {}
    try:
        return cast("dict[str, Any]", json.loads(p.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return {}


def save(job_dir: Any, records: dict[str, Any]) -> None:
    p = _path(job_dir)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(records, indent=1), encoding="utf-8")
    tmp.replace(p)


def is_done(job_dir: Any, stage: str, key: str) -> bool:
    rec = load(job_dir).get(stage)
    return bool(rec and rec.get("key") == key)


def record(job_dir: Any, stage: str, key: str, artifact: Any = None) -> None:
    recs = load(job_dir)
    recs[stage] = {"key": key, "artifact": artifact, "done_at": time.time()}
    save(job_dir, recs)


def artifact(job_dir: Any, stage: str) -> Any:
    rec = load(job_dir).get(stage)
    return rec.get("artifact") if rec else None


def forget(job_dir: Any, stage: str | None = None) -> None:
    if stage is None:
        p = _path(job_dir)
        if p.is_file():
            p.unlink()
        return
    recs = load(job_dir)
    recs.pop(stage, None)
    save(job_dir, recs)
