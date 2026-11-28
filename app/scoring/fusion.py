"""Signal fusion for clip scoring."""


def fuse(
    lz: float,
    cz: float,
    has_speech: bool = False,
    laughter: bool = False,
) -> float:
    """Fuse a loudness z-score and a content/chat z-score into a single clip score.

    ``lz`` and ``cz`` are z-scores (can be negative). Only positive excursions
    are rewarded. ``has_speech`` gates the loudness term; ``laughter`` adds a
    small bonus. Returns a float score (higher = more clip-worthy).
    """
    score = 0.0
    if has_speech:
        score += max(0.0, float(lz))
    score += max(0.0, float(cz))
    if laughter:
        score += 0.5
    return float(score)
