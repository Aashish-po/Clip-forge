import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from src.clipforge.domain.policy import (  # type: ignore[import-not-found]
    Rights,
    Level,
    check_post,
    clamp_level,
    max_level,
)


def test_rights_cap_tiktok_owned():
    assert max_level(Rights.OWNED, "tiktok") == Level.L1


def test_authorized_tiktok_l0():
    assert max_level(Rights.AUTHORIZED, "tiktok") == Level.L0


def test_unverified_l0_everywhere():
    for p in ("youtube", "instagram", "tiktok", "facebook"):
        assert max_level(Rights.UNVERIFIED, p) == Level.L0


def test_clamp_never_exceeds_rights():
    for r in Rights:
        for p in ("youtube", "instagram", "tiktok", "facebook"):
            for req in Level:
                cl = clamp_level(req, r, p)
                assert cl <= max_level(r, p)


def test_property_no_post_exceeds_allowed():
    # brute force all combos
    for r in Rights:
        for p in ("youtube", "instagram", "tiktok", "facebook"):
            for req in Level:
                d = check_post(rights=r, platform=p, requested_level=req)
                if d.allowed:
                    assert d.level <= max_level(r, p)


def test_kill_switch_blocks():
    d = check_post(
        rights=Rights.OWNED,
        platform="youtube",
        requested_level=Level.L3,
        kill_switch=True,
    )
    assert not d.allowed and "kill" in d.reason


def test_daily_cap_blocks():
    d = check_post(
        rights=Rights.OWNED,
        platform="youtube",
        requested_level=Level.L3,
        daily_count=3,
        daily_cap=3,
    )
    assert not d.allowed and "cap" in d.reason


def test_spacing_blocks():
    d = check_post(
        rights=Rights.OWNED,
        platform="youtube",
        requested_level=Level.L3,
        since_last_post_min=10,
        min_spacing_min=120,
    )
    assert not d.allowed and "soon" in d.reason


def test_authorized_youtube_l1_ok():
    d = check_post(
        rights=Rights.OWNED if False else Rights.AUTHORIZED,
        platform="youtube",
        requested_level=Level.L1,
    )
    assert d.allowed
