"""Bounded server-wide cache with one in-flight fetch per key and stale-on-error values."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from typing import Any, TypeVar, cast

T = TypeVar("T")
_lock = threading.Lock()
_locks: dict[str, threading.Lock] = {}
_users: dict[str, int] = {}  # includes callers waiting on a key's lock
_values: dict[str, tuple[float, Any]] = {}
KEEP_KEYS = 512
STALE_GRACE = 30


def shared(key: str, ttl: float, make: Callable[[], T], stale_ok: bool = True) -> T:
    """Fetch once per TTL. On error, optionally serve the last value for a short retry pause.

    Lock references include waiting callers so eviction cannot create a second in-flight fetch for a key.
    Failed cold lookups release their locks too; arbitrary searches cannot grow the lock store forever.
    """
    key = str(key)[:200]
    with _lock:
        hit = _fresh(key)
        if hit is not None:
            return cast(T, hit[1])
        lock = _locks.setdefault(key, threading.Lock())
        _users[key] = _users.get(key, 0) + 1
    try:
        with lock:
            with _lock:
                hit = _fresh(key)
                previous = _values.get(key)
            if hit is not None:
                return cast(T, hit[1])
            try:
                value = make()
            except Exception:
                if not stale_ok or previous is None:
                    raise
                with _lock:
                    _values[key] = (time.time() + min(ttl, STALE_GRACE), previous[1])
                return cast(T, previous[1])
            with _lock:
                _values[key] = (time.time() + ttl, value)
                _trim()
            return value
    finally:
        with _lock:
            _users[key] -= 1
            if not _users[key]:
                _users.pop(key)
                if key not in _values:
                    _locks.pop(key, None)


def _fresh(key: str) -> tuple[float, Any] | None:
    got = _values.get(key)
    return got if got is not None and got[0] > time.time() else None


def _trim() -> None:
    """Called under the global lock. Keep stale entries until capacity requires eviction."""
    while len(_values) > KEEP_KEYS:
        key = next(iter(_values))
        _values.pop(key, None)
        if not _users.get(key):
            _locks.pop(key, None)


def forget(key: str | None = None) -> None:
    """Invalidate one cached value or all values without removing locks held by active callers."""
    with _lock:
        keys = list(_values) if key is None else [str(key)[:200]]
        for current in keys:
            _values.pop(current, None)
            if not _users.get(current):
                _locks.pop(current, None)
