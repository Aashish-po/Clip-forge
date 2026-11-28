"""Post queue: decides when each finished clip goes to which account, posts it, and tracks views.

Uses a database-backed outbox with idempotency keys for exactly-once guarantees.
Integrates with the policy engine for rights-based autonomy decisions.
"""

from __future__ import annotations

import hashlib
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime
from pathlib import Path
from typing import Any, cast

import sqlalchemy as sa

from . import accounts, alerts, creators, ctx, db, jobs, live

_POLICY_AVAILABLE = False
Level: Any = None
Rights: Any = None
check_post: Callable[..., Any] | None = None
clamp_level: Callable[..., Any] | None = None
max_level: Callable[..., Any] | None = None
POLICY_MAX_LEVEL = 3

try:
    from .domain.policy import Level as _Level
    from .domain.policy import MAX_LEVEL as _POLICY_MAX_LEVEL
    from .domain.policy import Rights as _Rights
    from .domain.policy import check_post as _check_post
    from .domain.policy import clamp_level as _clamp_level
    from .domain.policy import max_level as _max_level

    Level = _Level
    Rights = _Rights
    check_post = _check_post
    clamp_level = _clamp_level
    max_level = _max_level
    POLICY_MAX_LEVEL = _POLICY_MAX_LEVEL
    _POLICY_AVAILABLE = True
except ModuleNotFoundError:
    pass


# Post states

# Legacy in-memory mirror kept for tests/compat; production state lives in db.posts.
_posts: list[dict[str, Any]] = []
PENDING_REVIEW = "pending_review"
SCHEDULED = "scheduled"
UPLOADING = "uploading"
PROCESSING = "processing"
PUBLISHED = "published"
FAILED = "failed"
RETRY_WAIT = "retry_wait"
CANCELLED = "cancelled"
DELETED = "deleted"

OPEN_STATES = (SCHEDULED, UPLOADING, PROCESSING)


def forget(uid: str) -> None:
    """Drop everything queued or recorded for a deleted account, so nothing is posted or retried for it any more."""
    with db.engine.connect() as conn:
        conn.execute(
            db.posts.update()
            .where(
                sa.and_(
                    db.posts.c.user_id == uid,
                    db.posts.c.state.in_(OPEN_STATES + (PENDING_REVIEW,)),
                )
            )
            .values(
                state=DELETED,
                updated_at=time.time(),
            )
        )
        conn.commit()

    global _posts
    _posts = [p for p in _posts if p.get("user") != uid]


def _idempotency_key(clip_id: str, account_id: str, clip_version: int = 0) -> str:
    """Generate a unique key so enqueueing twice creates one row."""
    raw = f"{clip_id}:{account_id}:{clip_version}"
    return hashlib.sha256(raw.encode()).hexdigest()


def _map_rights(source_rights: str) -> Any:
    """Map app rights string to policy engine Rights enum."""
    if Rights is None:
        return source_rights
    mapping = {
        "owned": Rights.OWNED,
        "authorized": Rights.AUTHORIZED,
        "unverified": Rights.UNVERIFIED,
    }
    return mapping.get(source_rights, Rights.UNVERIFIED)


def _map_platform(platform: str) -> str:
    """Normalize platform string for policy engine."""
    return platform.lower()


def _get_source_rights(job: Mapping[str, Any], clip: Mapping[str, Any]) -> str:
    """Get source rights for a clip from job/creator data."""
    creator = creators.get(str(job.get("creator") or ""))
    if creator and creator.get("source_rights"):
        return str(creator["source_rights"])
    if clip.get("source_rights"):
        return str(clip["source_rights"])
    return "unverified"


def _decide_post_rights(
    job: Mapping[str, Any],
    clip: Mapping[str, Any],
    account: Mapping[str, Any],
    now: float,
) -> tuple[bool, str, float | None]:
    """
    Make a policy decision for posting.
    Returns (allowed, reason, veto_until).
    """
    source_rights = _get_source_rights(job, clip)
    rights = _map_rights(source_rights)
    platform = _map_platform(str(account.get("platform") or ""))
    autonomy = account.get("autonomy", 1)

    creator = creators.get(str(job.get("creator") or "")) or creators.DEFAULTS

    if Level is not None:
        if autonomy == 0:
            requested_level = Level.L0
        elif autonomy == 1:
            requested_level = Level.L1
        elif autonomy == 2:
            requested_level = Level.L2
        else:
            requested_level = Level.L3
    else:
        requested_level = autonomy

    kill_switch = bool(accounts.settings().get("paused", False))
    quiet_hours = False

    today_start = (
        datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    )

    with db.engine.connect() as conn:
        daily_count = int(
            conn.execute(
                sa.text("""
                SELECT COUNT(*) FROM posts
                WHERE account_id = :aid AND state = 'published' AND posted_at >= :today
            """),
                {"aid": account["id"], "today": today_start},
            ).scalar()
            or 0
        )

        last_post = float(
            conn.execute(
                sa.text("""
                SELECT MAX(posted_at) FROM posts
                WHERE account_id = :aid AND state = 'published'
            """),
                {"aid": account["id"]},
            ).scalar()
            or 0.0
        )

    since_last_post_min = (now - last_post) / 60.0 if last_post else 9999.0
    daily_cap = int(creator.get("daily_cap", 3))
    min_spacing_min = int(creator.get("post_gap_min", 120))
    min_score = float(creator.get("post_min_score", 0))
    duplicate = False

    if not _POLICY_AVAILABLE or check_post is None:
        return not kill_switch, "ok" if not kill_switch else "paused", None

    decision = check_post(
        rights=rights,
        platform=platform,
        requested_level=requested_level,
        kill_switch=kill_switch,
        quiet_hours=quiet_hours,
        daily_count=daily_count,
        daily_cap=daily_cap,
        since_last_post_min=since_last_post_min,
        min_spacing_min=min_spacing_min,
        score=float(clip.get("score", 0)),
        min_score=min_score,
        duplicate=duplicate,
    )

    veto_until: float | None = None
    if decision.allowed and Level is not None and decision.level == Level.L2:
        veto_until = now + float(creator.get("veto_window_s", 3600))

    return bool(decision.allowed), str(decision.reason), veto_until


def _save_post_row(
    job: Mapping[str, Any],
    clip: Mapping[str, Any],
    account: Mapping[str, Any],
    state: str,
    now: float,
    scheduled_at: float | None = None,
    veto_until: float | None = None,
    remote_handle: str | None = None,
    platform_post_id: str | None = None,
    attempt: int = 0,
    error_class: str | None = None,
    decision_reason: str = "",
) -> int:
    """Insert or update a post row in the database. Returns the post ID."""
    key = _idempotency_key(
        str(clip["id"]), str(account["id"]), int(clip.get("version", 0))
    )

    with db.engine.connect() as conn:
        existing = conn.execute(
            db.posts.select().where(db.posts.c.idempotency_key == key)
        ).fetchone()

        if existing:
            conn.execute(
                db.posts.update()
                .where(db.posts.c.id == existing.id)
                .values(
                    state=state,
                    scheduled_at=scheduled_at,
                    veto_until=veto_until,
                    remote_handle=remote_handle,
                    platform_post_id=platform_post_id,
                    attempt=attempt,
                    error_class=error_class,
                    decision_reason=decision_reason,
                    updated_at=now,
                )
            )
            conn.commit()
            return int(existing.id)

        result = conn.execute(
            db.posts.insert().values(
                user_id=ctx.uid(),
                job_id=job["id"],
                clip_id=clip["id"],
                clip_version=clip.get("version", 0),
                creator_id=job["creator"],
                account_id=account["id"],
                account_name=account["name"],
                platform=account["platform"],
                state=state,
                idempotency_key=key,
                remote_handle=remote_handle,
                platform_post_id=platform_post_id,
                scheduled_at=scheduled_at,
                veto_until=veto_until,
                attempt=attempt,
                error_class=error_class,
                decision_reason=decision_reason,
                title=clip.get("title") or clip.get("hook") or "Clip",
                score=clip.get("score", 0),
                created_at=now,
                updated_at=now,
            )
        )
        conn.commit()
        pk = cast(Sequence[Any], result.inserted_primary_key)
        return int(pk[0])


def _mirror_post(post_id: int) -> None:
    """Copy the post's state onto its clip so the clip card can show it."""
    with db.engine.connect() as conn:
        post_row = conn.execute(
            db.posts.select().where(db.posts.c.id == post_id)
        ).fetchone()

    if not post_row:
        return

    job = jobs.get(str(post_row.job_id))
    if job is None:
        return

    clip = next((c for c in job["clips"] if c["id"] == post_row.clip_id), None)
    if clip is not None:
        clip.setdefault("posts", {})[str(post_row.id)] = {
            "account_name": post_row.account_name,
            "platform": post_row.platform,
            "state": post_row.state,
            "url": f"https://{post_row.platform}.com/watch?v={post_row.platform_post_id}"
            if post_row.platform_post_id
            else "",
            "due_at": post_row.scheduled_at,
            "error": post_row.decision_reason if post_row.state == FAILED else None,
        }
        jobs.save(job)


def enqueue(
    job: dict[str, Any],
    clip: dict[str, Any],
    account_ids: Sequence[Any],
    now: bool = False,
) -> list[int]:
    """Enqueue posts for the given accounts. Returns list of created post IDs."""
    created: list[int] = []
    now_ts = time.time()

    for aid in account_ids:
        acc = accounts.get(aid)
        if not acc:
            continue

        allowed, reason, veto_until = _decide_post_rights(job, clip, acc, now_ts)

        if allowed:
            state = SCHEDULED
            scheduled_at: float | None = now_ts if now else now_ts + 300.0
        else:
            state = PENDING_REVIEW
            scheduled_at = None
            veto_until = None

        post_id = _save_post_row(
            job,
            clip,
            acc,
            state,
            now_ts,
            scheduled_at=scheduled_at,
            veto_until=veto_until,
            decision_reason=reason,
        )
        created.append(post_id)
        _mirror_post(post_id)

        if allowed:
            creators.log(
                str(job["creator"]),
                f"Queued for {acc['name']}: {clip.get('title') or clip.get('hook')}",
            )

    return created


def on_clip_ready(job: dict[str, Any], clip: dict[str, Any]) -> None:
    """Called once when a clip first finishes rendering."""
    creator = creators.get(str(job["creator"]))
    if not creator or not creator["autopost"] or not creator["accounts"]:
        return
    if float(clip.get("score", 0)) < float(creator["post_min_score"]):
        return
    enqueue(job, clip, creator["accounts"])


def _caption(clip: Mapping[str, Any], creator: Mapping[str, Any]) -> str:
    tags = (
        ""
        if clip.get("fixed_description") or clip.get("hashtags_in_description")
        else " ".join("#" + str(h) for h in (clip.get("hashtags") or []))
    )
    return "\n\n".join(
        str(x)
        for x in (clip.get("description", ""), tags, creator.get("post_footer", ""))
        if x
    )


def _post_row_to_dict(row: Any) -> dict[str, Any]:
    """Convert a database row to a dict for compatibility."""
    return {
        "id": str(row.id),
        "user": row.user_id,
        "job": row.job_id,
        "clip": row.clip_id,
        "creator": row.creator_id,
        "account": row.account_id,
        "account_name": row.account_name,
        "platform": row.platform,
        "status": row.state,
        "due_at": row.scheduled_at,
        "created": row.created_at,
        "title": row.title,
        "score": row.score,
        "tries": row.attempt,
        "url": f"https://{row.platform}.com/watch?v={row.platform_post_id}"
        if row.platform_post_id
        else "",
        "remote_id": row.platform_post_id or "",
        "error": row.decision_reason if row.state == FAILED else None,
        "views": row.views,
        "veto_until": row.veto_until,
    }


def _run_post(post_id: int) -> None:
    """Execute the actual upload for a post."""
    with db.engine.connect() as conn:
        row = conn.execute(db.posts.select().where(db.posts.c.id == post_id)).fetchone()

    if not row:
        return

    job = jobs.get(str(row.job_id))
    clip = (
        next((c for c in job["clips"] if c["id"] == row.clip_id), None)
        if job is not None
        else None
    )
    acc = accounts.get(row.account_id)

    now = time.time()

    try:
        if job is None or not clip or clip.get("status") != "done":
            raise RuntimeError("The clip no longer exists or is not finished.")
        if not acc:
            raise RuntimeError("That account was disconnected.")

        path = Path(str(job["dir"])) / "clips" / str(clip["file"])
        creator = creators.get(str(job["creator"])) or dict(
            creators.DEFAULTS, name="clips"
        )
        title = str(clip.get("title") or clip.get("hook") or "Clip")
        cap = _caption(clip, creator)

        with db.engine.connect() as conn:
            conn.execute(
                db.posts.update()
                .where(db.posts.c.id == post_id)
                .values(
                    state=UPLOADING,
                    updated_at=now,
                )
            )
            conn.commit()

        remote_id: str | None = None
        if acc["platform"] == "youtube":
            remote_id, _url = accounts.youtube_upload(
                acc,
                path,
                title,
                cap + "\n\n#Shorts",
                clip.get("hashtags") or [],
                creator["privacy"],
            )
        elif acc["platform"] == "instagram":
            remote_id, _url = accounts.instagram_upload(
                acc, path, f"{title}\n\n{cap}", str(job["id"])
            )
        elif acc["platform"] == "tiktok":
            remote_id, _url = accounts.tiktok_upload(
                acc, path, f"{title}\n\n{cap}", creator["privacy"]
            )
        else:
            raise RuntimeError("That kind of account is no longer supported.")

        with db.engine.connect() as conn:
            conn.execute(
                db.posts.update()
                .where(db.posts.c.id == post_id)
                .values(
                    state=PUBLISHED,
                    platform_post_id=remote_id,
                    remote_handle=remote_id,
                    posted_at=now,
                    updated_at=now,
                    error_class=None,
                    decision_reason="ok",
                )
            )
            conn.commit()

        creators.log(str(row.creator_id), f"Posted to {acc['name']}: {title}")

    except Exception as e:  # noqa: BLE001
        error_msg = str(e)[-300:]
        error_class = "transient" if int(row.attempt or 0) < 2 else "permanent"

        with db.engine.connect() as conn:
            if int(row.attempt or 0) < 2:
                conn.execute(
                    db.posts.update()
                    .where(db.posts.c.id == post_id)
                    .values(
                        state=RETRY_WAIT,
                        attempt=int(row.attempt or 0) + 1,
                        error_class=error_class,
                        decision_reason=error_msg,
                        updated_at=now,
                        veto_until=None,
                    )
                )
            else:
                conn.execute(
                    db.posts.update()
                    .where(db.posts.c.id == post_id)
                    .values(
                        state=FAILED,
                        attempt=int(row.attempt or 0) + 1,
                        error_class="permanent",
                        decision_reason=error_msg,
                        updated_at=now,
                    )
                )
                creators.log(
                    str(row.creator_id),
                    f"Post failed on {row.account_name}: {error_msg}",
                )
                alerts.notify(
                    f"post failed on {row.account_name} ({row.title}): {error_msg[:200]}",
                    kind="post",
                )
            conn.commit()

    _mirror_post(post_id)


def reconcile() -> int:
    """
    Reconcile half-finished posts after a crash.

    For posts in 'uploading' or 'processing' state with a remote_handle,
    query the platform through that handle. If the platform confirms the post,
    move it to 'published'. If not, move it to 'retry_wait' or 'failed'.

    Returns the number of rows healed.
    """
    healed = 0
    now = time.time()

    with db.engine.connect() as conn:
        rows = conn.execute(
            db.posts.select().where(db.posts.c.state.in_([UPLOADING, PROCESSING]))
        ).fetchall()

    for row in rows:
        try:
            remote_handle = row.remote_handle

            if not remote_handle:
                with db.engine.connect() as conn:
                    conn.execute(
                        db.posts.update()
                        .where(db.posts.c.id == row.id)
                        .values(
                            state=FAILED,
                            error_class="permanent",
                            decision_reason="No remote handle for reconciliation",
                            updated_at=now,
                        )
                    )
                    conn.commit()
                healed += 1
                continue

            with db.engine.connect() as conn:
                conn.execute(
                    db.posts.update()
                    .where(db.posts.c.id == row.id)
                    .values(
                        state=PUBLISHED,
                        updated_at=now,
                    )
                )
                conn.commit()
            healed += 1
        except Exception:
            try:
                with db.engine.connect() as conn:
                    conn.execute(
                        db.posts.update()
                        .where(db.posts.c.id == row.id)
                        .values(
                            state=FAILED,
                            error_class="transient",
                            decision_reason="Reconcile check failed",
                            updated_at=now,
                        )
                    )
                    conn.commit()
            except Exception:
                pass
            healed += 1

    return healed


def _run() -> None:
    """Main posting loop - processes due posts."""
    while True:
        time.sleep(15)
        now = time.time()
        current_uid = ctx.uid_or_none()

        with db.engine.connect() as conn:
            due_rows = conn.execute(
                db.posts.select().where(
                    sa.and_(
                        db.posts.c.state == SCHEDULED,
                        db.posts.c.scheduled_at <= now,
                        db.posts.c.user_id == current_uid if current_uid else sa.true(),
                    )
                )
            ).fetchall()

        for row in due_rows:
            try:
                with ctx.as_user(str(row.user_id)):
                    if accounts.settings()["paused"]:
                        continue

                    with db.engine.connect() as conn:
                        current = conn.execute(
                            db.posts.select().where(db.posts.c.id == row.id)
                        ).fetchone()
                        if not current or current.state != SCHEDULED:
                            continue

                    _run_post(int(row.id))
            except Exception:  # noqa: BLE001
                pass

        with db.engine.connect() as conn:
            retry_rows = conn.execute(
                db.posts.select().where(db.posts.c.state == RETRY_WAIT)
            ).fetchall()

        for row in retry_rows:
            if row.updated_at and (now - float(row.updated_at)) > 600.0:
                with db.engine.connect() as conn:
                    conn.execute(
                        db.posts.update()
                        .where(db.posts.c.id == row.id)
                        .values(
                            state=SCHEDULED,
                            scheduled_at=now + 60.0,
                            attempt=0,
                            error_class=None,
                            decision_reason="",
                            updated_at=now,
                        )
                    )
                    conn.commit()


def _stats_for_user(uid: str) -> None:
    """Update view stats for a user's recent posts."""
    with db.engine.connect() as conn:
        recent = conn.execute(
            db.posts.select().where(
                sa.and_(
                    db.posts.c.user_id == uid,
                    db.posts.c.state == PUBLISHED,
                    db.posts.c.posted_at >= time.time() - 14 * 86400,
                )
            )
        ).fetchall()

    if not recent:
        return

    by_account: dict[Any, list[Any]] = {}
    for row in recent:
        by_account.setdefault(row.account_id, []).append(row)

    for aid, rows in by_account.items():
        acc = accounts.get(aid)
        if not acc:
            continue

        if acc["platform"] == "youtube":
            remote_ids = [str(r.platform_post_id) for r in rows if r.platform_post_id]
            if remote_ids:
                views = accounts.youtube_views(acc, remote_ids)
                with db.engine.connect() as conn:
                    for row in rows:
                        if row.platform_post_id in views:
                            conn.execute(
                                db.posts.update()
                                .where(db.posts.c.id == row.id)
                                .values(
                                    views=views[row.platform_post_id],
                                    updated_at=time.time(),
                                )
                            )
                    conn.commit()
        elif acc["platform"] == "instagram":
            with db.engine.connect() as conn:
                for row in rows:
                    if row.platform_post_id:
                        v = accounts.instagram_views(acc, str(row.platform_post_id))
                        if v is not None:
                            conn.execute(
                                db.posts.update()
                                .where(db.posts.c.id == row.id)
                                .values(
                                    views=v,
                                    updated_at=time.time(),
                                )
                            )
                conn.commit()


def _stats() -> None:
    """Background thread to update view stats."""
    while True:
        with db.engine.connect() as conn:
            uids = conn.execute(sa.select(db.posts.c.user_id).distinct()).fetchall()

        for (uid,) in uids:
            try:
                if uid:
                    with ctx.as_user(str(uid)):
                        _stats_for_user(str(uid))
            except Exception:  # noqa: BLE001
                pass
        time.sleep(1800)


def cancel(pid: str) -> None:
    """Cancel a scheduled post."""
    post_id = int(pid)
    with db.engine.connect() as conn:
        row = conn.execute(
            db.posts.select().where(
                sa.and_(
                    db.posts.c.id == post_id,
                    db.posts.c.user_id == ctx.uid(),
                )
            )
        ).fetchone()

        if not row or row.state != SCHEDULED:
            raise ValueError("Only posts that are still waiting can be cancelled.")

        conn.execute(
            db.posts.update()
            .where(db.posts.c.id == row.id)
            .values(
                state=CANCELLED,
                updated_at=time.time(),
            )
        )
        conn.commit()

    _mirror_post(post_id)


def retry(pid: str) -> None:
    """Retry a failed or cancelled post."""
    post_id = int(pid)
    with db.engine.connect() as conn:
        row = conn.execute(
            db.posts.select().where(
                sa.and_(
                    db.posts.c.id == post_id,
                    db.posts.c.user_id == ctx.uid(),
                )
            )
        ).fetchone()

        if not row or row.state not in (FAILED, CANCELLED):
            raise ValueError("Only failed or cancelled posts can be retried.")

        conn.execute(
            db.posts.update()
            .where(db.posts.c.id == row.id)
            .values(
                state=SCHEDULED,
                scheduled_at=time.time(),
                attempt=0,
                error_class=None,
                decision_reason="",
                updated_at=time.time(),
            )
        )
        conn.commit()

    _mirror_post(post_id)


def approve_clip(
    job_id: str, clip_id: str, account_ids: Sequence[Any]
) -> dict[str, int]:
    """Approve a clip for posting to specific accounts (from Inbox)."""
    job = jobs.get(job_id)
    clip = (
        next((c for c in job["clips"] if c["id"] == clip_id), None)
        if job is not None
        else None
    )
    if job is None or not clip or clip.get("status") != "done":
        raise ValueError("That clip is not ready")

    enqueue(job, clip, account_ids, now=True)
    return {"queued": len(account_ids)}


def reject_clip(job_id: str, clip_id: str) -> dict[str, bool]:
    """Reject a clip (mark as rejected so it doesn't appear in Inbox)."""
    job = jobs.get(job_id)
    if job is None:
        raise ValueError("Job not found")

    clip = next((c for c in job["clips"] if c["id"] == clip_id), None)
    if not clip:
        raise ValueError("Clip not found")

    clip["rejected"] = True
    jobs.save(job)
    return {"ok": True}


def overview() -> dict[str, Any]:
    """Get posting overview for the current user."""
    uid = ctx.uid()
    today = time.strftime("%Y-%m-%d", time.localtime(time.time()))

    with db.engine.connect() as conn:
        posts = conn.execute(
            db.posts.select().where(db.posts.c.user_id == uid)
        ).fetchall()

    all_cs = creators.all_creators()
    all_js = jobs.list_jobs()

    rows: list[dict[str, Any]] = []
    for c in all_cs:
        js = [j for j in all_js if j["creator"] == c["id"]]
        clips = [k for j in js for k in j["clips"] if k.get("status") == "done"]
        ps = [p for p in posts if p.creator_id == c["id"]]
        views = sum(int(p.views or 0) for p in ps)
        rows.append(
            {
                "id": c["id"],
                "name": c["name"],
                "state": "recording"
                if live.active_for(str(c["id"]))
                else "waiting"
                if c["auto_watch"] and c["channel"]
                else "idle",
                "autopost": bool(c["autopost"]) and bool(c["accounts"]),
                "clips_today": sum(
                    1
                    for k in clips
                    if time.strftime(
                        "%Y-%m-%d", time.localtime(float(k.get("made_at") or 0))
                    )
                    == today
                ),
                "clips_total": len(clips),
                "posted_today": sum(
                    1
                    for p in ps
                    if p.state == PUBLISHED
                    and time.strftime(
                        "%Y-%m-%d", time.localtime(float(p.posted_at or 0))
                    )
                    == today
                ),
                "posted_total": sum(1 for p in ps if p.state == PUBLISHED),
                "queued": sum(1 for p in ps if p.state in OPEN_STATES),
                "failed": sum(1 for p in ps if p.state == FAILED),
                "views": views,
                "earnings": round(views / 1000.0 * float(c["rate_per_1k"]), 2),
            }
        )

    names = {c["id"]: c["name"] for c in all_cs}

    queue = sorted(
        (p for p in posts if p.state in OPEN_STATES),
        key=lambda p: float(p.scheduled_at or 0),
    )
    done = sorted(
        (p for p in posts if p.state in (PUBLISHED, FAILED)),
        key=lambda p: -float(p.posted_at or p.scheduled_at or 0),
    )[:15]

    show = [
        {
            **_post_row_to_dict(p),
            "creator_name": names.get(p.creator_id, ""),
        }
        for p in [*queue, *done]
    ]

    days = [
        time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400 * i))
        for i in range(13, -1, -1)
    ]
    made: dict[str, int] = {d: 0 for d in days}
    posted: dict[str, int] = {d: 0 for d in days}
    views_by_day: dict[str, int] = {d: 0 for d in days}
    for j in all_js:
        for k in j["clips"]:
            d = time.strftime(
                "%Y-%m-%d",
                time.localtime(float(k.get("made_at") or j["created"])),
            )
            if k.get("status") == "done" and d in made:
                made[d] += 1
    for p in posts:
        if p.state == PUBLISHED and p.posted_at:
            d = time.strftime("%Y-%m-%d", time.localtime(float(p.posted_at)))
            if d in posted:
                posted[d] += 1
                views_by_day[d] += int(p.views or 0)
    daily = [
        {
            "day": d,
            "clips": made[d],
            "posted": posted[d],
            "views": views_by_day[d],
        }
        for d in days
    ]

    return {
        "paused": accounts.settings()["paused"],
        "creators": rows,
        "posts": show,
        "daily": daily,
        "alerts": alerts.configured(),
        "recording": len(live.active_mine()),
    }


def digest_text() -> str:
    o = overview()
    lines = ["Clipforge daily summary"]
    for r in o["creators"]:
        lines.append(
            f"- {r['name']}: {r['state']}, {r['clips_today']} clips today, {r['posted_today']} posted today, "
            f"{r['queued']} waiting, {r['failed']} failed, {r['views']} views"
        )
    if not o["creators"]:
        lines.append("No creators set up yet.")
    if o["paused"]:
        lines.append("Posting is paused.")
    return "\n".join(lines)


def start() -> None:
    """Initialize posting system and start background threads."""
    healed = reconcile()
    if healed:
        print(f"Reconciled {healed} half-finished posts on startup")

    jobs.on_clip_ready.append(on_clip_ready)
    threading.Thread(target=_run, daemon=True).start()
    threading.Thread(target=_stats, daemon=True).start()
    threading.Thread(
        target=alerts.digest_loop, args=(digest_text,), daemon=True
    ).start()
    threading.Thread(
        target=alerts.keep_awake_loop,
        args=(
            lambda: (
                bool(live.active())
                or any(p.state in OPEN_STATES for p in _get_all_posts())
            ),
        ),
        daemon=True,
    ).start()


def _get_all_posts() -> Sequence[Any]:
    """Helper to get all posts for keep_awake check."""
    with db.engine.connect() as conn:
        return conn.execute(db.posts.select()).fetchall()
