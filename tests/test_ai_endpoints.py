"""Tests for AI admin endpoints: ensure correct guards, validation, and data isolation."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient

import app.server as srv
from app import ai, auth, config, db, jobs, live, posting, render, skip_ad, updates


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """Set up a test client with a temporary data directory and mocked dependencies."""
    # Create minimal UI dist structure
    ui_dist = tmp_path / "ui" / "dist"
    (ui_dist / "brand").mkdir(parents=True)
    (ui_dist / "assets").mkdir(parents=True)
    (ui_dist / "index.html").write_text("<html>ok</html>", encoding="utf-8")
    (ui_dist / "brand" / "favicon.svg").write_text("<svg></svg>", encoding="utf-8")
    (ui_dist / "assets" / "ascii.js").write_text("console.log('ok');", encoding="utf-8")

    # Set up temporary data directory
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True)

    monkeypatch.setattr(srv, "ui", ui_dist)
    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(config, "TMP_DIR", tmp_path / "tmp")
    monkeypatch.setattr(config, "ACCOUNTS", True)
    monkeypatch.setattr(config, "PUBLIC_URL", "http://testserver")
    monkeypatch.setattr(config, "AI_PROVIDER", "")
    monkeypatch.setattr(config, "AI_MODELS", [])
    monkeypatch.setattr(config, "ai_key", lambda: "")
    monkeypatch.setattr(config, "AI_BASE_URL", "")

    # Mock auth to return an admin user
    admin_user = type(
        "User",
        (),
        {
            "id": "usr_admin_1",
            "email": "admin@example.com",
            "is_admin": True,
            "disabled": False,
        },
    )()
    monkeypatch.setattr(auth, "local_user", lambda: admin_user)
    monkeypatch.setattr(auth, "is_verified", lambda _uid: True)
    monkeypatch.setattr(auth, "throttle", lambda *a, **kw: None)
    # Gate resolves the signed-in user from the session cookie via auth.user_for,
    # not from auth.local_user. Mock it so Gate sees an authenticated admin user.
    monkeypatch.setattr(auth, "user_for", lambda token, fresh=False: admin_user)

    # Prevent background threads/DB init during lifespan
    monkeypatch.setattr(db, "init", lambda: None)
    monkeypatch.setattr(jobs, "start", lambda: None)
    monkeypatch.setattr(live, "start", lambda: None)
    monkeypatch.setattr(posting, "start", lambda: None)
    monkeypatch.setattr(render, "install_fonts", lambda: None)
    monkeypatch.setattr(skip_ad, "ensure", lambda: False)
    monkeypatch.setattr(updates, "start", lambda: None)

    # Initialize ai module with clean state
    ai._saved = {"at": None, "data": {}}

    with TestClient(srv.app, base_url="http://testserver") as c:
        # Give the client a session cookie so Gate's auth.user_for path is taken
        # (Gate short-circuits to None when there is no cookie).
        c.cookies.set(auth.COOKIE, "fake-session-token")
        yield c


ORIGIN = {"Origin": "http://testserver"}


def test_ai_test_does_not_modify_ai_json(client: TestClient) -> None:
    """POST /api/ai/test should not modify data/ai.json."""
    ai_file = config.DATA_DIR / "ai.json"

    # First, save a provider config
    client.put(
        "/api/ai",
        json={
            "provider": "gemini",
            "models": "model-a",
            "key": "test-key-123456789012",
        },
        headers=ORIGIN,
    )

    # Read the saved ai.json
    original_content = ai_file.read_text()
    original_key = json.loads(original_content)["key"]

    # Mock the AI call to avoid network
    class Reply:
        def __init__(self, status, data):
            self.status_code = status
            self._data = data
            self.text = json.dumps(data)

        def json(self):
            return self._data

    def fake_post(url, json=None, headers=None, timeout=None):
        return Reply(
            200,
            {
                "candidates": [{"content": {"parts": [{"text": '["ok"]'}]}}],
                "usageMetadata": {"promptTokenCount": 9, "totalTokenCount": 12},
            },
        )

    import app.ai as ai_module

    original_post = ai_module.httpx.post
    ai_module.httpx.post = fake_post

    try:
        # Call the test endpoint
        r = client.post("/api/ai/test", json={}, headers=ORIGIN)
        assert r.status_code == 200

        # Verify ai.json was not modified
        new_content = ai_file.read_text()
        new_key = json.loads(new_content)["key"]
        assert new_key == original_key, "ai.json was modified by /api/ai/test"
        assert new_content == original_content, "ai.json content changed unexpectedly"
    finally:
        ai_module.httpx.post = original_post


def test_get_ai_returns_stored_base_url_for_custom_provider(client: TestClient) -> None:
    """GET /api/ai should return the stored base_url after a custom provider is saved."""
    custom_base_url = "https://custom.example.com/v1"

    # Save a custom provider with base_url
    r = client.put(
        "/api/ai",
        json={
            "provider": "custom",
            "models": "my-model",
            "key": "custom-key-123456789012",
            "base_url": custom_base_url,
        },
        headers=ORIGIN,
    )
    assert r.status_code == 200

    # GET /api/ai should return the stored base_url
    r = client.get("/api/ai", headers=ORIGIN)
    assert r.status_code == 200
    data = r.json()
    assert data["base_url"] == custom_base_url
    assert data["provider"] == "custom"
    assert data["models"] == ["my-model"]


def test_ai_models_invalid_base_url_returns_400(client: TestClient) -> None:
    """POST /api/ai/models with an invalid base_url should return HTTP 400."""
    # Test with invalid URL (not http/https)
    r = client.post(
        "/api/ai/models",
        json={
            "provider": "custom",
            "key": "test-key",
            "base_url": "file:///etc/passwd",
        },
        headers=ORIGIN,
    )
    assert r.status_code == 400
    assert "base_url must be an http or https URL" in r.json().get("detail", "")

    # Test with malformed URL
    r = client.post(
        "/api/ai/models",
        json={"provider": "custom", "key": "test-key", "base_url": "not-a-url"},
        headers=ORIGIN,
    )
    assert r.status_code == 400
    assert "base_url must be an http or https URL" in r.json().get("detail", "")

    # Test with empty base_url for custom provider
    r = client.post(
        "/api/ai/models",
        json={"provider": "custom", "key": "test-key", "base_url": ""},
        headers=ORIGIN,
    )
    assert r.status_code == 400
    # The error message might be about missing base_url or invalid URL
    detail = r.json().get("detail", "")
    assert "base_url" in detail.lower() or "address" in detail.lower()


if __name__ == "__main__":
    # Allow running standalone for quick debugging
    import pytest

    sys.exit(pytest.main([__file__, "-v"]))
