import os
import sys

sys.path.insert(0, ".")

from app import config, server, shortcut


def test_shortcut_arguments_include_run_specific_folders(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "ROOT", tmp_path)
    (tmp_path / ".env").write_text(
        "# CLIPGRID_DATA=ignored\nCLIPGRID_MODELS=configured-models\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("CLIPGRID_DATA", str(tmp_path / "custom-data"))
    monkeypatch.setenv("CLIPGRID_MODELS", str(tmp_path / "custom-models"))

    args = shortcut._arguments(8765)

    assert args[:5] == ["-m", "app.server", "--port", "8765", "--data"]
    assert args[5:7] == [str((tmp_path / "custom-data").resolve()), "--models"]
    assert args[7] == str((tmp_path / "custom-models").resolve())


def test_server_accepts_launcher_arguments(monkeypatch):
    monkeypatch.setattr(
        server.sys,
        "argv",
        [
            "app.server",
            "--port",
            "8765",
            "--data",
            "custom-data",
            "--models",
            "custom-models",
        ],
    )

    server._apply_launch_arguments()

    assert os.environ["CLIPGRID_PORT"] == "8765"
    assert os.environ["CLIPGRID_DATA"] == "custom-data"
    assert os.environ["CLIPGRID_MODELS"] == "custom-models"
