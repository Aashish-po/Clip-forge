"""One shared cache, with single-flight fetches.

Live discovery and the campaign list are the same for everybody, and the services behind them rate-limit.
Ten people opening the page at the same moment must cause one request upstream, not ten. And a short outage
must not empty the page: what was fetched before keeps being served while the upstream is asked again only
after a pause.

Nothing is written to disk. The cache lives as long as the server does.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from typing import Any, TypeVar, cast

T = TypeVar("T")

_lock = threading.Lock()
_locks: dict[
    str, threading.Lock
] = {}  # one lock per key: only one caller fetches a key at a time
_values: dict[
    str, tuple[float, Any]
] = {}  # key -> (fresh until, value), in the order they were added

KEEP_KEYS = 512  # more than the live lists, famous lists and campaign pages of any real deployment
STALE_GRACE = (
    30  # seconds a served stale value is reused before the upstream is asked once more
)


def shared(key: str, ttl: float, make: Callable[[], T], stale_ok: bool = True) -> T:
    """The value for `key`. It is fetched at most once per `ttl`, and only one caller fetches it at a time.

    With `stale_ok`, an upstream error returns the last value instead of raising, so a page keeps working
    through a short outage. Without a previous value the error is raised unchanged.
    """
    key = str(key)[:200]
    hit = _fresh(key)
    if hit is not None:
        return cast(T, hit[1])

    with _lock:
        lock = _locks.setdefault(key, threading.Lock())

    with lock:
        hit = _fresh(key)  # someone else fetched it while we waited
        if hit is not None:
            return cast(T, hit[1])

        previous = _values.get(key)
        try:
            value = make()
        except Exception:
            if stale_ok and previous is not None:
                # Keep serving what we had, but do not ask the upstream again on every single page view
                # during an outage: wait one graceful pause, then try once.
                with _lock:
                    _values[key] = (time.time() + min(ttl, STALE_GRACE), previous[1])
                return cast(T, previous[1])
            raise

        with _lock:
            _values[key] = (time.time() + ttl, value)
        _trim()
        return value


def _fresh(key: str) -> tuple[float, Any] | None:
    got = _values.get(key)
    return got if got is not None and got[0] > time.time() else None


def _trim() -> None:
    """Bound memory: expired entries first, then the oldest ones."""
    if len(_values) <= KEEP_KEYS:
        return
    now = time.time()
    with _lock:
        for k in [k for k, (until, _) in _values.items() if until <= now]:
            _values.pop(k, None)
            _locks.pop(k, None)
        while len(_values) > KEEP_KEYS:
            k = next(iter(_values))
            _values.pop(k, None)
            _locks.pop(k, None)


def forget(key: str | None = None) -> None:
    """Drop one key, or everything (used when a deployment switches a feature off and on again)."""
    with _lock:
        if key is None:
            _values.clear()
        else:
            _values.pop(str(key)[:200], None)
