"""Changing how one clip looks, from the editor: its caption style, video layout, captions on or off, the big
text and the trim. The clip is made again when the look changes; the post text saves on its own. The editor's
preview also needs the clip's own still picture, so that is served too."""

import json
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

sys.path.insert(0, ".")


def check(name, condition):
    if not condition:
        raise AssertionError(name)
    print(f"PASS {name}")


def fails_with(call, status, word=""):
    try:
        call()
    except HTTPException as e:
        return e.status_code == status and word.lower() in str(e.detail).lower()
    return False


def main(data):
    os.environ.update(CLIPGRID_DATA=data, DATABASE_URL="", CLIPGRID_ACCOUNTS="0")
    from app import auth, ctx, db, jobs, render, server

    db.init()
    try:
        user = auth.local_user().id
        clip = {
            "id": "clip1",
            "start": 2.0,
            "end": 12.0,
            "status": "done",
            "hook": "NO WAY",
            "title": "The shot",
            "description": "words",
            "hashtags": ["old"],
            "score": 80,
            "version": 1,
            "file": "clip1.mp4",
            "cover": "clip1.jpg",
            "style": "bounce",
            "layout": "blur",
        }
        with ctx.as_user(user):
            job = jobs.create(
                {"type": "file", "name": "Look test"}, {}, enqueue=False
            )
            job.update(
                status="done",
                title="My stream",
                duration=60.0,
                width=1920,
                height=1080,
                clips=[clip],
            )
            jobs.save(job)
        d = Path(job["dir"])
        (d / "clips").mkdir(exist_ok=True)
        for name in ("clip1.mp4", "clip1.jpg"):
            (d / "clips" / name).write_bytes(b"x")

        # ---- the styles and layouts the editor offers are the ones the server can render
        with ctx.as_user(user):
            status = json.loads(bytes(server.status(_request()).body).decode("utf-8"))
        check(
            "the editor is offered every caption style the renderer has",
            set(status["styles"]) == set(render.STYLES),
        )
        check(
            "the editor is offered every video layout the renderer has",
            set(status["layouts"]) == set(render.LAYOUTS),
        )

        # ---- changing the look makes the clip again
        with ctx.as_user(user), patch.object(jobs._q, "put") as queue:
            out = server.patch_clip(
                job["id"],
                "clip1",
                {"style": "hype", "layout": "crop", "captions": False, "hook": "LOOK"},
            )
            check("the new look is saved on the clip", clip["style"] == "hype")
            check("the new layout is saved on the clip", clip["layout"] == "crop")
            check("captions can be turned off", clip["captions"] is False)
            check("the big text is saved", clip["hook"] == "LOOK")
            check("the clip is lined up to be made again", queue.called)
            check("the clip waits its turn", clip["status"] == "queued")
            check(
                "the page gets the whole video back, with no server paths",
                out["id"] == job["id"] and "dir" not in out,
            )

        # ---- a style or layout the renderer does not have falls back instead of breaking
        with ctx.as_user(user), patch.object(jobs._q, "put"):
            server.patch_clip(
                job["id"], "clip1", {"style": "nonsense", "layout": "nonsense"}
            )
            check(
                "an unknown caption style falls back to a real one",
                clip["style"] in render.STYLES,
            )
            check(
                "an unknown layout falls back to a real one",
                clip["layout"] in render.LAYOUTS,
            )

        # ---- the trim is checked the same way as everywhere else
        with ctx.as_user(user), patch.object(jobs._q, "put") as queue:
            check(
                "a clip cannot be trimmed shorter than three seconds",
                fails_with(
                    lambda: server.patch_clip(
                        job["id"], "clip1", {"start": 5.0, "end": 6.0}
                    ),
                    400,
                    "3 to 180",
                ),
            )
            check("a clip with a bad trim is not made again", not queue.called)

        with ctx.as_user(user), patch.object(jobs._q, "put"):
            server.patch_clip(job["id"], "clip1", {"start": 4.0, "end": 20.0})
            check(
                "a good trim is saved",
                clip["start"] == 4.0 and clip["end"] == 20.0,
            )

        # ---- the post text still saves without making the clip again
        with ctx.as_user(user), patch.object(jobs._q, "put") as queue:
            server.patch_clip(job["id"], "clip1", {"title": "A better title"})
            check("the title is saved", clip["title"] == "A better title")
            check(
                "changing only the text does not make the clip again", not queue.called
            )

        # ---- the preview picture
        with ctx.as_user(user):
            r = server.serve_media(job["id"], "clip1.jpg")
            check("the editor can show the clip's own picture", r.status_code == 200)
            check("the picture is sent as a picture", r.media_type == "image/jpeg")
            check(
                "a file that belongs to no clip is still refused",
                fails_with(
                    lambda: server.serve_media(job["id"], "words.json"), 404
                ),
            )

        # ---- somebody else's clip
        with ctx.as_user("someone-else"):
            check(
                "someone else cannot change how this clip looks",
                fails_with(
                    lambda: server.patch_clip(job["id"], "clip1", {"style": "hype"}),
                    404,
                ),
            )
            check(
                "someone else cannot read this clip's picture",
                fails_with(
                    lambda: server.serve_media(job["id"], "clip1.jpg"), 404
                ),
            )
        with ctx.as_user(user):
            check(
                "a clip that is not there is refused",
                fails_with(
                    lambda: server.patch_clip(job["id"], "nope", {"style": "hype"}), 404
                ),
            )
    finally:
        db.engine.dispose()


def _request() -> Request:
    """A real request for /api/status: nobody is signed in."""
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/status",
            "headers": [],
            "client": ("127.0.0.1", 12345),
        }
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="cg-look-") as data:
        main(data)
