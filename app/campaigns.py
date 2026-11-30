"""Campaigns: brand briefs a creator can clip for, and the person's own campaigns.

Two halves that share one shape (see `_shape` below), so a page can show both with one list and one card:

* The public catalogue is a read-only adapter over Content Rewards' public campaign page. It is fetched at
  most once every half hour for the whole server, never logged in, and it identifies itself as a normal
  browser. If they publish an API, or ask us to stop, only this module changes.
* Own campaigns live in the `campaigns` table (`app/db.py`) and belong to one user. Their logo is a file
  under `users/<uid>/campaigns/`.

A public campaign's `key` is its Content Rewards id (a UUID). An own campaign's key is eight hex characters.
Both are looked up through `ctx.uid()`, never from a request body, so one person's key is another person's 404.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import time
import urllib.error
import urllib.request
from collections.abc import Mapping
from datetime import datetime
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError

from . import cache, config, creators, ctx, db, jobs, profiles

SOURCE = "Content Rewards"
SOURCE_KEY = "contentrewards"
PAGE = "https://contentrewards.com/c/campaigns/"
DETAIL = "https://contentrewards.com/c/campaigns/{id}"
KEEP_FOR = 1800  # one request upstream per half hour, for the whole server
CAMPAIGNS_DOWN = "Couldn't load the campaigns just now. Try again in a few minutes."

OWN_KEY_RE = re.compile(r"^[0-9a-f]{8}$")
PUBLIC_KEY_RE = re.compile(r"^[0-9a-f][0-9a-f\-]{6,63}$")
PLATFORMS = {
    "tiktok": "TikTok",
    "instagram": "Instagram",
    "x": "X",
    "twitter": "X",
    "youtube": "YouTube",
    "twitch": "Twitch",
    "kick": "Kick",
    "facebook": "Facebook",
    "snapchat": "Snapchat",
}
LOGOS = {
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
}
_BIDI = dict.fromkeys(
    map(ord, "\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"),
    None,
)


class Unavailable(RuntimeError):
    """The campaign service is not answering. `str(error)` is safe to show to a person."""


class NotFound(KeyError):
    """There is no campaign with that key (or it is somebody else's)."""


# ------------------------------------------------------------------ reading the public page


def _fixture_text(name: str) -> str | None:
    folder = config.FIXTURES
    if folder is None:
        return None
    try:
        return (Path(folder) / name).read_text(encoding="utf-8")
    except OSError as e:
        raise Unavailable(CAMPAIGNS_DOWN) from e


def _page(url: str, fixture_name: str) -> str:
    fixture = _fixture_text(fixture_name)
    if fixture is not None:
        return fixture
    request = urllib.request.Request(
        url, headers={**profiles.UA, "Accept": "text/html"}
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            body = response.read(6_000_000)
            if not isinstance(body, bytes):
                raise ValueError("Expected a byte response")
            return body.decode("utf-8", "replace")
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise Unavailable(CAMPAIGNS_DOWN) from e


# The page is a Next.js app: the data sits in `self.__next_f.push([1, "…"])` chunks, where each chunk is a
# JSON string holding React's payload. Decoding the string literal first turns the escaped quotes back
# into normal JSON, which is why the marker search below can simply decode an array.
_PUSH = re.compile(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', re.S)


def _texts(html: str) -> list[str]:
    out: list[str] = []
    for match in _PUSH.finditer(html):
        try:
            piece = json.loads(match.group(1))
        except ValueError:
            continue
        if isinstance(piece, str):
            out.append(piece)
    out.append(html)  # some pages embed the JSON directly
    # …and some escape the whole payload one more time.
    out.extend(text.replace('\\"', '"') for text in tuple(out) if '\\"' in text)
    return out


def _campaign_array(html: str) -> list[Mapping[str, Any]]:
    """The first `"campaigns": [ … ]` that decodes to a list of campaign objects."""
    for text in _texts(html):
        start = 0
        while True:
            marker = text.find('"campaigns"', start)
            if marker < 0:
                break
            start = marker + 12
            opening = text.find("[", marker)
            if opening < 0 or opening - marker > 40:
                continue
            try:
                value, _end = json.JSONDecoder().raw_decode(text, opening)
            except ValueError:
                continue
            if isinstance(value, list) and any(isinstance(x, Mapping) for x in value):
                return [x for x in value if isinstance(x, Mapping)]
    return []


def _detail_data(html: str) -> Mapping[str, Any] | None:
    """The campaign's own record from its detail page (`campaigns/detail` query in the payload)."""
    for text in _texts(html):
        marker = text.find('"queryKey":["campaigns","detail"')
        if marker < 0:
            marker = text.find('"queryKey": ["campaigns", "detail"')
        if marker < 0:
            continue
        data = text.rfind('"data":', 0, marker)
        if data < 0:
            continue
        opening = text.find("{", data)
        if opening < 0 or opening - data > 20:  # "data":null means the campaign is gone
            continue
        try:
            value, _end = json.JSONDecoder().raw_decode(text, opening)
        except ValueError:
            continue
        if isinstance(value, Mapping) and value.get("id") and value.get("name"):
            return value
    return None


# ------------------------------------------------------------------ normalising


def _text(value: Any, limit: int = 400) -> str:
    text = " ".join(str(value or "").translate(_BIDI).replace("$$", "$").split())
    return text[:limit]


def _multiline(value: Any, limit: int = 5000) -> str:
    text = (
        str(value or "")
        .translate(_BIDI)
        .replace("$$", "$")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
    )
    return text.strip()[:limit]


def _num(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return default


_MONEY = re.compile(r"\d+(?:\.\d+)?")


def _money(value: Any) -> float:
    match = _MONEY.search(str(value or "").replace(",", ""))
    return float(match.group(0)) if match else 0.0


def _platforms(names: Any) -> list[str]:
    out: list[str] = []
    for name in names if isinstance(names, (list, tuple)) else []:
        key = str(name).strip().lower()
        if not key:
            continue
        label = PLATFORMS.get(key) or (key[:1].upper() + key[1:])
        if label not in out:
            out.append(label)
    return out[:6]


def _epoch(value: Any) -> int:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return int(value / 1000) if value > 10**11 else int(value)
    try:
        return int(
            datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
        )
    except (TypeError, ValueError):
        return 0


def public_key(value: Any) -> str:
    text = str(value or "").strip().lower()
    return text if PUBLIC_KEY_RE.fullmatch(text) else ""


def normalise_public(raw: Mapping[str, Any]) -> dict[str, Any] | None:
    """One campaign from the public page, in the shared shape."""
    cid = public_key(raw.get("id"))
    if not cid:
        return None
    group_value = raw.get("group")
    group: Mapping[str, Any] = group_value if isinstance(group_value, Mapping) else {}
    kind = str(raw.get("type") or "").lower()
    rate = _num(raw.get("payoutSortRaw")) or _money(raw.get("ratePer1kLabel"))
    pool_cents = _num(raw.get("poolCents"))
    pool = kind == "pool" or (rate <= 0 and pool_cents > 0)
    budget = _num(raw.get("budgetTotalRaw")) or round(pool_cents / 100, 2)
    spent = _num(raw.get("budgetSpentRaw"))
    left = _num(raw.get("availableBudgetRaw")) or max(0.0, round(budget - spent, 2))
    thumb = str(raw.get("thumbnail") or group.get("cover") or "")
    logo = str(raw.get("avatar") or "")
    return {
        "key": cid,
        "source": SOURCE_KEY,
        "id": cid,
        "title": _text(raw.get("title") or group.get("name"), 160)
        or "Untitled campaign",
        "brand": _text(
            group.get("name") if not raw.get("brand") else raw.get("brand"), 80
        ),
        "category": _text(raw.get("category"), 40),
        "about": _text(raw.get("description"), 600),
        "brief": "",
        "rate": round(rate, 2),
        "pool": pool,
        "budget": round(budget, 2),
        "spent": round(spent, 2),
        "left": round(left, 2),
        "creators": int(_num(raw.get("creatorCountRaw"))),
        "platforms": _platforms(raw.get("platforms")),
        "verified": bool(raw.get("isVerified")),
        "apply": bool(raw.get("requiresApplication")),
        "launched": _epoch(raw.get("launchedAtMs")),
        "thumb": _image(thumb, 640),
        "logo": _image(logo, 160),
        "url": f"https://contentrewards.com/c/campaigns/{cid}",
        "mine": False,
        "ready": True,
        "hashtags": [],
        "color": 0,
        "imported_id": "",
    }


def _image(url: str, width: int) -> str:
    from . import discover

    return discover.image_url(url, width)


def _public_list() -> list[dict[str, Any]]:
    rows = [
        row
        for row in (
            normalise_public(raw)
            for raw in _campaign_array(_page(PAGE, "campaigns.html"))
        )
        if row is not None
    ]
    if not rows:
        raise Unavailable(CAMPAIGNS_DOWN)
    return rows


def listing() -> list[dict[str, Any]]:
    """The public catalogue, cached half an hour for the whole server (stale served through an outage)."""
    return cache.shared("campaigns:v1", KEEP_FOR, _public_list)


def _public_detail(cid: str) -> dict[str, Any]:
    data = _detail_data(_page(DETAIL.format(id=cid), "campaign.html"))
    if data is None or str(data.get("id") or "").lower() != cid:
        raise NotFound(cid)
    configuration = data.get("configuration")
    cfg: Mapping[str, Any] = configuration if isinstance(configuration, Mapping) else {}
    metrics = data.get("metrics")
    stats: Mapping[str, Any] = metrics if isinstance(metrics, Mapping) else {}
    organization = data.get("organization")
    org: Mapping[str, Any] = organization if isinstance(organization, Mapping) else {}

    base = normalise_public(
        {
            "id": data.get("id"),
            "title": data.get("name") or data.get("title"),
            "brand": org.get("name"),
            "description": data.get("description"),
            "avatar": org.get("logoUrl"),
            "thumbnail": data.get("banner") or data.get("bannerUrl"),
            "type": data.get("type") or cfg.get("type"),
            "platforms": data.get("platforms"),
            "isVerified": org.get("verified"),
            "requiresApplication": data.get("requiresApplication"),
            "launchedAtMs": _epoch(data.get("launchDate") or data.get("createdAt"))
            * 1000,
        }
    )
    if base is None:
        raise NotFound(cid)

    budget = round(_num(cfg.get("budget")) / 100, 2) or round(
        _num(data.get("budgetCents")) / 100, 2
    )
    spent = round(_num(stats.get("budgetSpentCents")) / 100, 2)
    model = cfg.get("payoutModel")
    pay: list[dict[str, Any]] = []
    for item in model if isinstance(model, list) else []:
        if not isinstance(item, Mapping):
            continue
        platform = _platforms([item.get("platform")])
        pay.append(
            {
                "platform": platform[0] if platform else "Any",
                "rate": round(_num(item.get("rate")) / 100, 2),
                "min_payout": round(_num(item.get("minPayout")) / 100, 2),
                "max_payout": round(_num(item.get("maxPayout")) / 100, 2),
            }
        )
    base.update(
        rate=round(max([p["rate"] for p in pay], default=base["rate"]), 2),
        budget=budget or base["budget"],
        spent=spent,
        left=max(0.0, round((budget or base["budget"]) - spent, 2)),
        creators=int(_num(stats.get("creatorCount"))),
        platforms=base["platforms"] or [p["platform"] for p in pay],
        brief=_multiline(data.get("description"), 5000),
        about=_text(data.get("description"), 600),
        pay=pay,
        launched=_epoch(data.get("launchDate") or data.get("createdAt")),
        url=f"https://contentrewards.com/c/campaigns/{base['id']}",
    )
    return base


def detail(cid: str) -> dict[str, Any]:
    """One public campaign with its full brief and per-platform pay."""
    key = public_key(cid)
    if not key:
        raise NotFound(cid)
    return cache.shared(f"campaign:{key}", KEEP_FOR, lambda: _public_detail(key))


# ------------------------------------------------------------------ own campaigns


def _own_row(key: str) -> Any:
    if not OWN_KEY_RE.fullmatch(str(key or "")):
        return None
    t = db.campaigns
    with db.engine.connect() as c:
        return c.execute(
            sa.select(t).where(t.c.user_id == ctx.uid(), t.c.key == str(key))
        ).first()


def _row_to_campaign(row: Any) -> dict[str, Any]:
    key = str(row.key)
    logo = f"/api/campaigns/{key}/logo" if str(row.logo or "") else ""
    rate = round(float(row.rate or 0), 2)
    budget = round(float(row.budget or 0), 2)
    hashtags = [f"#{tag}" for tag in str(row.hashtags or "").split()][:10]
    return {
        "key": key,
        "source": "own",
        "id": key,
        "title": str(row.name or ""),
        "brand": str(row.brand or ""),
        "category": "",
        "about": _text(row.brief, 600),
        "brief": _multiline(row.brief, 5000),
        "rate": rate,
        "pool": False,
        "budget": budget,
        "spent": 0.0,
        "left": budget,
        "creators": 0,
        "platforms": [],
        "verified": False,
        "apply": False,
        "launched": int(float(row.created_at or 0)),
        "thumb": logo,
        "logo": logo,
        "url": str(row.url or ""),
        "mine": True,
        "ready": bool(row.ready),
        "hashtags": hashtags,
        "color": int(row.color or 0),
        "imported_id": str(row.imported_id or ""),
    }


def own_list() -> list[dict[str, Any]]:
    t = db.campaigns
    with db.engine.connect() as c:
        rows = c.execute(
            sa.select(t).where(t.c.user_id == ctx.uid()).order_by(t.c.created_at.desc())
        ).all()
    return [_row_to_campaign(row) for row in rows]


def get_own(key: str) -> dict[str, Any] | None:
    row = _own_row(key)
    return _row_to_campaign(row) if row is not None else None


def _hashtags(value: Any) -> str:
    items = (
        value
        if isinstance(value, (list, tuple))
        else str(value or "").replace(",", " ").split()
    )
    out: list[str] = []
    for item in items:
        tag = re.sub(r"[^\w\-]", "", str(item).strip().lstrip("#"))[:40]
        if tag and tag not in out:
            out.append(tag)
    return " ".join(out[:10])


def _fields(
    data: Mapping[str, Any],
    imported: Mapping[str, Any] | None = None,
    defaults: bool = False,
) -> dict[str, Any]:
    """Only the campaign fields a person may set, each cleaned. Raises ValueError on nonsense.

    With `defaults`, every column a new row needs is present; without it (an edit), only the fields the
    person actually sent are returned, so an edit never blanks something it did not mention.
    """
    values: dict[str, Any] = {}
    if imported is not None:
        values.update(
            name=str(imported.get("title") or "Campaign")[:120],
            brand=str(imported.get("brand") or "")[:120],
            url=str(imported.get("url") or "")[:500],
            rate=max(0.0, float(imported.get("rate") or 0)),
            budget=max(0.0, float(imported.get("budget") or 0)),
            brief=str(imported.get("about") or "")[:5000],
            imported_id=str(imported.get("id") or "")[:64],
        )

    if "name" in data:
        name = _text(data.get("name"), 120)
        if not name:
            raise ValueError("Give the campaign a name.")
        values["name"] = name
    elif imported is None and defaults:
        raise ValueError("Give the campaign a name.")
    if "brand" in data:
        values["brand"] = _text(data.get("brand"), 120)
    if "url" in data:
        url = str(data.get("url") or "").strip()[:500]
        if url and not re.match(r"^https?://", url, re.I):
            raise ValueError("The campaign link must start with http:// or https://.")
        values["url"] = url
    if "rate" in data:
        values["rate"] = max(0.0, min(1_000_000.0, _num(data.get("rate"))))
    if "budget" in data:
        values["budget"] = max(0.0, min(1_000_000_000.0, _num(data.get("budget"))))
    if "brief" in data:
        values["brief"] = _multiline(data.get("brief"), 5000)
    if "hashtags" in data:
        values["hashtags"] = _hashtags(data.get("hashtags"))
    if "color" in data:
        values["color"] = max(0, min(5, int(_num(data.get("color")))))
    if "ready" in data:
        values["ready"] = bool(data.get("ready"))
    if defaults:
        values.setdefault("brand", "")
        values.setdefault("url", "")
        values.setdefault("rate", 0.0)
        values.setdefault("budget", 0.0)
        values.setdefault("brief", "")
        values.setdefault("hashtags", "")
        values.setdefault("color", 0)
        values.setdefault("ready", False)
        values.setdefault("logo", "")
        values.setdefault("imported_id", "")
    return values


def own_create(
    data: Mapping[str, Any], imported: Mapping[str, Any] | None = None
) -> dict[str, Any]:
    """Create one of the person's own campaigns, optionally copying a public one."""
    values = _fields(data, imported, defaults=True)
    now = time.time()
    t = db.campaigns
    key = ""
    for _attempt in range(6):
        candidate = secrets.token_hex(4)
        try:
            with db.engine.begin() as c:
                c.execute(
                    t.insert().values(
                        user_id=ctx.uid(),
                        key=candidate,
                        created_at=now,
                        updated_at=now,
                        **values,
                    )
                )
            key = candidate
            break
        except IntegrityError:
            continue
    if not key:
        raise ValueError("Couldn't save that campaign. Try again.")
    ctx.bump()
    saved = get_own(key)
    if saved is None:
        raise ValueError("Couldn't save that campaign. Try again.")
    return saved


def own_update(key: str, data: Mapping[str, Any]) -> dict[str, Any]:
    if _own_row(key) is None:
        raise NotFound(key)
    values = _fields(data)
    t = db.campaigns
    with db.engine.begin() as c:
        c.execute(
            t.update()
            .where(t.c.user_id == ctx.uid(), t.c.key == str(key))
            .values(**values, updated_at=time.time())
        )
    ctx.bump()
    saved = get_own(key)
    if saved is None:
        raise NotFound(key)
    return saved


def _campaign_files(key: str) -> list[Path]:
    folder = Path(config.user_dir(ctx.uid())) / "campaigns"
    if not OWN_KEY_RE.fullmatch(str(key or "")) or not folder.is_dir():
        return []
    return sorted(folder.glob(f"{key}.*"))


def own_delete(key: str) -> bool:
    if _own_row(key) is None:
        return False
    for creator in creators.all_creators():
        keys = [str(item) for item in creator.get("campaign_keys", [])]
        if str(key) in keys:
            updated = [item for item in keys if item != str(key)]
            current = str(creator.get("campaign_use") or "")
            creators.update(
                str(creator["id"]),
                {
                    "campaign_keys": updated,
                    "campaign_use": "" if current == str(key) else current,
                },
            )
    t = db.campaigns
    with db.engine.begin() as c:
        c.execute(t.delete().where(t.c.user_id == ctx.uid(), t.c.key == str(key)))
    for path in _campaign_files(str(key)):
        path.unlink(missing_ok=True)
    ctx.bump()
    return True


# ------------------------------------------------------------------ logo


def sniff_logo(data: bytes) -> tuple[str, str]:
    """The extension and media type of an uploaded picture, from its first bytes (never its name)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "webp", "image/webp"
    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        return "gif", "image/gif"
    raise ValueError("That picture needs to be a JPG, PNG, WEBP or GIF.")


def _logo_folder() -> Path:
    folder = Path(config.user_dir(ctx.uid())) / "campaigns"
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def set_logo(key: str, data: bytes) -> dict[str, Any]:
    if _own_row(key) is None:
        raise NotFound(key)
    if not data:
        raise ValueError("That file is empty.")
    ext, _mime = sniff_logo(data)
    folder = _logo_folder()
    target = folder / f"{key}.{ext}"
    # Write to the short temporary folder first (the same reason clips are rendered there): a deeply
    # nested data folder can make Windows refuse a long path during the write.
    tmp = Path(config.TMP_DIR) / f"logo-{ctx.uid()}-{key}.{ext}"
    try:
        tmp.write_bytes(data)
        os.replace(tmp, target)
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass
    for other in folder.glob(f"{key}.*"):
        if other.name != target.name:
            other.unlink(missing_ok=True)
    t = db.campaigns
    with db.engine.begin() as c:
        c.execute(
            t.update()
            .where(t.c.user_id == ctx.uid(), t.c.key == str(key))
            .values(logo=target.name, updated_at=time.time())
        )
    ctx.bump()
    saved = get_own(key)
    if saved is None:
        raise NotFound(key)
    return saved


def logo_file(key: str) -> tuple[Path, str] | None:
    """(path, media type) of this campaign's logo, or None. Raises NotFound for another person's key."""
    row = _own_row(key)
    if row is None:
        raise NotFound(key)
    name = str(row.logo or "")
    if not re.fullmatch(r"[0-9a-f]{8}\.(jpg|png|webp|gif)", name):
        return None
    path = Path(config.user_dir(ctx.uid())) / "campaigns" / name
    if not path.is_file():
        return None
    return path, LOGOS[path.suffix.lstrip(".")]


# ------------------------------------------------------------------ using a campaign


def use(key: str, creator_id: str) -> dict[str, Any]:
    """Attach a campaign to a streamer and make it the one new videos and recordings use."""
    row = _own_row(key)
    if row is None:
        raise NotFound(key)
    creator = creators.get(creator_id)
    if not creator:
        raise NotFound(creator_id)
    current = [str(k) for k in (creator.get("campaign_keys") or [])][:8]
    if str(key) not in current:
        current = (current + [str(key)])[-8:]
    updated = creators.update(
        creator_id, {"campaign_keys": current, "campaign_use": str(key)}
    )
    return {"campaign": _row_to_campaign(row), "creator": updated}


def usage(key: str) -> dict[str, Any]:
    """Who and what uses this campaign: streamers it is attached to, and videos/recordings carrying it."""
    if _own_row(key) is None:
        raise NotFound(key)
    key = str(key)
    linked = [
        {
            "id": str(c.get("id") or ""),
            "name": str(c.get("name") or c.get("id") or ""),
            "current": str(c.get("campaign_use") or "") == key,
        }
        for c in creators.all_creators()
        if key in [str(k) for k in (c.get("campaign_keys") or [])]
    ]
    videos: list[dict[str, Any]] = []
    recordings: list[dict[str, Any]] = []
    for job in jobs.list_jobs():
        options_value = job.get("options")
        options: Mapping[str, Any] = (
            options_value if isinstance(options_value, Mapping) else {}
        )
        campaign_value = options.get("campaign")
        campaign: Mapping[str, Any] = (
            campaign_value if isinstance(campaign_value, Mapping) else {}
        )
        if str(campaign.get("key") or "") != key:
            continue
        item = {
            "id": str(job.get("id") or ""),
            "title": str(job.get("title") or "")[:120],
        }
        (recordings if job.get("kind") == "live" else videos).append(item)
    return {
        "campaign": key,
        "creators": linked,
        "videos": videos[:50],
        "recordings": recordings[:50],
    }


# ------------------------------------------------------------------ both together


def merged() -> dict[str, Any]:
    """The person's own campaigns first, then the public catalogue with anything they already copied removed.

    When the public list is unavailable the person's own campaigns are still returned, with
    `"public": false`, so one unreachable website never hides work they saved themselves.
    """
    own = own_list()
    public: list[dict[str, Any]] = []
    public_ok = True
    try:
        public = listing()
    except Unavailable:
        if not own:
            raise
        public_ok = False

    imported = {str(row.get("imported_id") or "") for row in own}
    own_keys = {str(row["key"]) for row in own}
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in own:
        rows.append(row)
        seen.add(str(row["id"]))
    for row in public:
        if (
            str(row["id"]) in seen
            or str(row["id"]) in imported
            or str(row["key"]) in own_keys
        ):
            continue
        rows.append(row)
        seen.add(str(row["id"]))
    return {
        "campaigns": rows,
        "source": SOURCE if public_ok else "",
        "own": len(own),
        "public": public_ok,
    }


def detail_for_user(cid: str) -> dict[str, Any]:
    saved = get_own(str(cid))
    if saved is not None:
        return saved
    return detail(str(cid))
