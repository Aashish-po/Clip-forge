"""Loudness normalization and sentence-boundary helpers for clip scoring."""

from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np
import numpy.typing as npt


def loud_zscore(loud: npt.ArrayLike) -> npt.NDArray[np.float64]:
    """Z-score-normalize a per-second loudness array.

    Returns an array of the same shape where each value is
    ``(x - mean) / std``. A flat signal (zero std) maps to zeros.
    """
    arr: npt.NDArray[np.float64] = np.asarray(loud, dtype=np.float64)
    if arr.size == 0:
        return arr
    mu = float(np.mean(arr))
    sd = float(np.std(arr))
    if sd < 1e-9:
        return np.zeros_like(arr, dtype=np.float64)
    return (arr - mu) / sd


def self_contained(
    s: float,
    e: float,
    words: Sequence[Mapping[str, Any]],
) -> bool:
    """True if clip window ``[s, e]`` starts at a word start and ends at a word end.

    ``words`` is a list of dicts with ``"s"`` (start) and ``"e"`` (end) keys.
    A clip that starts or ends mid-word / mid-sentence is not self-contained.
    """
    if not words:
        return True
    tol = 0.5  # seconds: tolerance for aligning to a word boundary
    starts_at_word = any(abs(float(w.get("s", 0.0)) - float(s)) < tol for w in words)
    ends_at_word = any(abs(float(w.get("e", 0.0)) - float(e)) < tol for w in words)
    return starts_at_word and ends_at_word
