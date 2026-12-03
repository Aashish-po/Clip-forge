"""Run the test suite against a throwaway copy of the app.

    python tests/run.py

Starts ClipGrid on a spare port with an empty, temporary data folder, runs the tests against it, then stops it and
deletes the folder. Your real data and your running server are never touched. No AI key is needed: the tests cover accounts, permissions, limits and the queue, not clip quality."""

import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = int(os.environ.get("CLIPGRID_TEST_PORT", "8799"))
BASE = f"http://127.0.0.1:{PORT}"


def main() -> int:
    os.environ.setdefault("NO_PROXY", "127.0.0.1,localhost")
    os.environ.setdefault("no_proxy", "127.0.0.1,localhost")
    data = Path(tempfile.mkdtemp(prefix="clipgrid-test-"))
    env = {
        **os.environ,
        "CLIPGRID_DATA": str(data),
        "CLIPGRID_PORT": str(PORT),
        "CLIPGRID_PUBLIC_URL": BASE,
        "CLIPGRID_HOST": "127.0.0.1",
        "CLIPGRID_AUTO_RELOAD": "0",
        "DATABASE_URL": "",
        "CLIPGRID_ACCOUNTS": "1",
        "CLIPGRID_FETCH_MODEL": "0",
        "CLIPGRID_UPDATE_CHECK": "0",  # these tests are about people signing in; tests/test_local.py covers the default
        # nothing outside this machine is contacted: no AI, no email, no Google sign-in
        "CLIPGRID_SMTP_HOST": "",
        "CLIPGRID_VERIFY_EMAIL": "1",  # the tests cover the confirm-your-email rule
        "GOOGLE_CLIENT_ID": "",
        "GOOGLE_CLIENT_SECRET": "",
        "GOOGLE_CLIENT_FILE": "",
        "PYTHONUNBUFFERED": "1",
        "PYTHONIOENCODING": "utf-8",
        "NO_PROXY": "127.0.0.1,localhost",
        "no_proxy": "127.0.0.1,localhost",
        "CLIPGRID_AI_KEY": "",
        "CLIPGRID_AI_KEY_FILE": "",
        "CLIPGRID_AI_MODELS": "",
        "CLIPGRID_UPLOAD_PART_MB": "5",
        "CLIPGRID_MAX_UPLOAD_MB": "64",
    }
    log = data / "server.log"
    failed = []
    with log.open("w", encoding="utf-8") as out:
        server = subprocess.Popen(
            [sys.executable, "-m", "app.server"],
            cwd=ROOT,
            env=env,
            stdout=out,
            stderr=subprocess.STDOUT,
        )
    try:
        for _ in range(90):
            text = log.read_text(encoding="utf-8", errors="replace")
            if "ClipGrid is running:" in text:
                break
            if server.poll() is not None:
                print(text[-2000:])
                return 1
            time.sleep(1)
        else:
            print("The test server did not start.")
            print(log.read_text(encoding="utf-8", errors="replace")[-4000:])
            return 1
        runs = [
            ("named clip styles", ["tests/test_templates.py"]),
            ("caption and heading style parts", ["tests/test_style_parts.py"]),
            (
                "AI endpoint and provider checks",
                ["-m", "pytest", "-q", "tests/test_ai_endpoints.py"],
            ),
            ("caption rendering", ["tests/test_captions.py"]),
            ("campaign safety", ["tests/test_campaign_safety.py"]),
            ("nested clip looks and legacy settings", ["tests/test_clip_look.py"]),
            (
                "permissions",
                ["tests/test_permissions.py", BASE, str(ROOT), sys.executable],
            ),
            ("a day-long video in little memory", ["tests/test_longvideo.py"]),
            ("abuse and limits", ["tests/test_abuse.py", BASE, str(ROOT)]),
            ("AI services", ["tests/test_ai.py"]),
            ("Hindi and Urdu captions in Roman letters", ["tests/test_roman.py"]),
            ("big uploads in pieces", ["tests/test_upload_parts.py", BASE]),
            ("connecting YouTube, Instagram and TikTok", ["tests/test_connect.py"]),
            ("deleting and bulk actions", ["tests/test_delete.py"]),
            ("finding the facecam in a gaming stream", ["tests/test_facecam.py"]),
            (
                "fresh installs: ffmpeg, the speech model, AI errors",
                ["tests/test_tools.py"],
            ),
            ("hashtags made without an AI", ["tests/test_hashtags.py"]),
            ("live recording stops and empty stream URLs", ["tests/test_live.py"]),
            (
                "live manual request persistence",
                ["-m", "pytest", "-q", "tests/test_live_request_persistence.py"],
            ),
            (
                "long logs, the machine monitor, failed recordings, admin day totals",
                ["tests/test_robustness.py"],
            ),
            ("no limits by default", ["tests/test_limits.py"]),
            ("no sign-in, and the AI key from the dashboard", ["tests/test_local.py"]),
            ("the new-version notice", ["tests/test_updates.py"]),
            (
                "post text: write again with AI, edit, post without re-making",
                ["tests/test_post_text.py"],
            ),
            (
                "captions never overlap, stuck clips, sentence endings",
                ["tests/test_stuck.py"],
            ),
            ("ad breaks and frozen screens", ["tests/test_static.py"]),
            ("answers that are not quite right", ["tests/test_answer.py"]),
            ("waiting out AI rate limits", ["tests/test_retry.py"]),
            ("knowing which game a stream is", ["tests/test_games.py"]),
            ("queue under load", ["tests/test_load_queue.py", str(ROOT)]),
            (
                "recording time: the buffer knows where each piece sits",
                ["tests/test_live_times.py"],
            ),
            ("saving a video when Windows says busy", ["tests/test_jobsave.py"]),
            (
                "security: visitor address, email addresses, Google sign-in, prompts",
                ["tests/test_hardening.py"],
            ),
            (
                "speech models for other languages: Arabic, downloads, the second machine",
                ["tests/test_speech.py"],
            ),
            ("the storage folder: full drive, open, move", ["tests/test_storage.py"]),
            ("your own big text on the clips", ["tests/test_bigtext.py"]),
            ("live discovery and campaigns", ["tests/test_discover_campaigns.py"]),
            (
                "posting policy decisions",
                ["-m", "pytest", "-q", "tests/test_policy.py"],
            ),
            (
                "delivery approval, rescheduling, and worker races",
                ["-m", "pytest", "-q", "tests/test_posting_transitions.py"],
            ),
            (
                "real UI workflow API acceptance",
                ["-m", "pytest", "-q", "tests/test_ui_workflow_api.py"],
            ),
            (
                "server security",
                ["-m", "pytest", "-q", "tests/test_server_security.py"],
            ),
            ("clip stages", ["-m", "pytest", "-q", "tests/test_stages.py"]),
            ("desktop shortcut", ["tests/test_shortcut.py"]),
        ]
        listed = {
            arg
            for _name, args in runs
            for arg in args
            if arg.replace("\\", "/").startswith("tests/test_")
            and arg.replace("\\", "/").endswith(".py")
        }
        missing = sorted(
            str(path.relative_to(ROOT)).replace("\\", "/")
            for path in (ROOT / "tests").glob("test_*.py")
            if str(path.relative_to(ROOT)).replace("\\", "/") not in listed
        )
        if missing:
            print("Tests missing from the runner: " + ", ".join(missing))
            return 1
        for name, args in runs:
            print(f"\n=== {name} ===", flush=True)
            r = subprocess.run(
                [sys.executable, *args],
                check=False,
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            lines = (r.stdout + r.stderr).splitlines()
            passed = sum(1 for x in lines if x.startswith("PASS"))
            for x in lines:
                if not x.startswith("PASS") and x.strip():
                    try:
                        print("  " + x)
                    except UnicodeEncodeError:
                        print("  " + x.encode("ascii", "replace").decode("ascii"))
            print(f"  {passed} checks passed")
            if r.returncode != 0 or any(x.startswith("FAIL") for x in lines):
                failed.append(name)
    finally:
        server.terminate()
        try:
            server.wait(timeout=15)
        except subprocess.TimeoutExpired:
            server.kill()
        shutil.rmtree(data, ignore_errors=True)
    print("\nFAILED: " + ", ".join(failed) if failed else "\nAll tests passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
