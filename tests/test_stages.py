import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import stages


def test_roundtrip():
    d = Path(tempfile.mkdtemp())
    k = stages.key_for("transcript", lang="en", n=5)
    assert not stages.is_done(d, "transcript", k)
    stages.record(d, "transcript", k, artifact="words.json")
    assert stages.is_done(d, "transcript", k)
    assert stages.artifact(d, "transcript") == "words.json"
    k2 = stages.key_for("transcript", lang="en", n=6)
    assert not stages.is_done(d, "transcript", k2)
    stages.forget(d, "transcript")
    assert not stages.is_done(d, "transcript", k)


def test_key_deterministic():
    a = stages.key_for("x", a=1, b=2)
    b = stages.key_for("x", b=2, a=1)
    assert a == b
