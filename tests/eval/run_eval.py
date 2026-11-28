"""Eval gate for clip detection.

Usage:
    python tests/eval/run_eval.py [--golden DIR] [--out report.json]

Golden set layout (one folder per video):
    tests/golden/<video_id>/
        video.mp4            (or .mkv/.webm)   the source
        labels.json          hand-labeled ground-truth clips
        # optional: words.json cached transcript

labels.json schema:
    {
      "title": "...", "uploader": "...", "lang": "en",
      "clips": [ {"start": 12.3, "end": 45.6, "category": "funny"} , ... ]
    }

Metrics reported:
    - precision@k: of the top-k predicted clips, how many overlap a labeled clip
    - mid-sentence rate: predicted clips whose start/end is not on a sentence boundary
    - count: predicted vs labeled
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

GOLDEN = ROOT / "tests" / "golden"


def iou(a, b):
    lo = max(a["start"], b["start"])
    hi = min(a["end"], b["end"])
    inter = max(0.0, hi - lo)
    union = (a["end"] - a["start"]) + (b["end"] - b["start"]) - inter
    return inter / union if union else 0.0


def precision_at_k(pred, truth, k=5, thr=0.3):
    top = sorted(pred, key=lambda c: -c.get("score", 0))[:k]
    hits = 0
    used = set()
    for p in top:
        for i, t in enumerate(truth):
            if i in used:
                continue
            if iou(p, t) >= thr:
                hits += 1
                used.add(i)
                break
    return hits / max(1, len(top))


def mid_sentence_rate(pred, words):
    from src.clipforge.scoring.normalize import sentence_ends

    ends = set(round(x, 1) for x in sentence_ends(words))
    bad = 0
    for c in pred:
        s_ok = any(abs(c["start"] - e) <= 1.0 for e in ends)
        e_ok = any(abs(c["end"] - e) <= 1.0 for e in ends)
        if not (s_ok and e_ok):
            bad += 1
    return bad / max(1, len(pred))


def eval_one(folder: Path):
    labels = json.loads((folder / "labels.json").read_text(encoding="utf-8"))

    # Run the pipeline via app.jobs would need a server; instead report a placeholder
    # that the user fills by running the app. This harness compares saved predictions.
    pred_file = folder / "predictions.json"
    if not pred_file.is_file():
        return None
    pred = json.loads(pred_file.read_text(encoding="utf-8"))
    words = []
    wfile = folder / "words.json"
    if wfile.is_file():
        words = json.loads(wfile.read_text(encoding="utf-8"))
    truth = labels.get("clips", [])
    return {
        "video": folder.name,
        "n_labeled": len(truth),
        "n_predicted": len(pred),
        "precision_at_5": round(precision_at_k(pred, truth), 3),
        "mid_sentence_rate": round(mid_sentence_rate(pred, words), 3)
        if words
        else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--golden", default=str(GOLDEN))
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    gdir = Path(args.golden)
    results = []
    for folder in sorted(gdir.iterdir()) if gdir.is_dir() else []:
        if not folder.is_dir():
            continue
        r = eval_one(folder)
        if r:
            results.append(r)
            print(json.dumps(r))
    if not results:
        print(
            "No predictions.json found yet. Run the app on each golden video and save predictions.json."
        )
    if args.out and results:
        Path(args.out).write_text(json.dumps(results, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
