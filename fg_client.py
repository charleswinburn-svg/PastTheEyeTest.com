"""
FanGraphs leaders API: one fetcher for every pipeline.

Since 2026-12-15 FanGraphs answers at most 200 rows per request, whatever `pageitems` asks for, so a single
request silently loses everyone below the top 200. fetch_rows() pages through the whole leaderboard and returns
either every row or None: a cut-off leaderboard is never handed back as if it were complete.

guard_records() / guard_count() are the second line of defence: they compare what is about to be written with the
file already there, and keep the old data when a section or a stat has collapsed.
"""

import json
import os
import re
import time

import requests

ROOT = os.path.dirname(os.path.abspath(__file__))
COOKIE_PATHS = [
    "fangraphs_cookies.txt",
    os.path.join(ROOT, "fangraphs_cookies.txt"),
    os.path.expanduser("~/project/fangraphs_cookies.txt"),
    "www.fangraphs.com_cookies.txt",
]
KNOWN_CAP = 200        # rows per response as of 2026-12-15
PAGE_DELAY = 1.0       # seconds between pages
MAX_PAGES = 60
COMPLETE_FRAC = 0.98   # unique rows / totalCount that counts as the whole leaderboard
KEEP_FRAC = 0.6        # new count below this share of the old one = a broken pull, not a real change


class IncompleteLeaderboard(Exception):
    """FanGraphs answered, but with only part of the leaderboard."""


def _with_params(url, **params):
    for k, v in params.items():
        url, n = re.subn(rf"([?&]{k}=)[^&]*", rf"\g<1>{v}", url)
        if not n:
            url += f"&{k}={v}"
    return url


def _get_page(session, url):
    r = session.get(url, timeout=30)
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}")
    body = r.json()
    total = body.get("totalCount")
    try:
        total = int(total) if total is not None else None
    except (TypeError, ValueError):
        total = None
    return body.get("data") or [], total


def fetch_all_pages(session, url, delay=PAGE_DELAY):
    """Every row of the leaderboard at `url`. Raises IncompleteLeaderboard when they can't all be had."""
    rows, total = _get_page(session, url)
    seen, out = set(), []

    def add(page):
        n = 0
        for row in page:
            sig = json.dumps(row, sort_keys=True, default=str)
            if sig not in seen:
                seen.add(sig)
                out.append(row)
                n += 1
        return n

    add(rows)
    size = len(rows)
    if not size:
        return []
    # No totalCount in the answer: only a full page can be hiding more rows.
    more = len(out) < total if total is not None else size == KNOWN_CAP
    if not more:
        return out

    # The page number has gone by both names; use whichever one actually moves to new rows. If neither does, a
    # full first page is treated as cut off (exactly KNOWN_CAP real rows is far less likely than a refused page 2).
    for name in ("pagenum", "page"):
        ended = False
        for page in range(2, MAX_PAGES + 1):
            time.sleep(delay)
            got, _ = _get_page(session, _with_params(url, pageitems=size, **{name: page}))
            new = add(got)
            if total is not None and len(out) >= total:
                return out
            if not got or (new and len(got) < size):
                ended = True       # past the end, or the short last page
                break
            if not new:            # same rows again: this parameter is ignored (or we ran off the end)
                ended = page > 2
                break
        if len(out) > size:
            if ended and total is None:
                return out
            break

    if total is not None and len(out) >= COMPLETE_FRAC * total:
        return out
    raise IncompleteLeaderboard(f"got {len(out)} of {total if total is not None else 'an unknown number of'} rows")


def cookie_session(headers):
    """Sessions for each saved FanGraphs login found: yields (session, file name)."""
    from http.cookiejar import MozillaCookieJar
    done = set()
    for cp in COOKIE_PATHS:
        real = os.path.realpath(cp)
        if real in done or not os.path.exists(cp):
            continue
        done.add(real)
        try:
            jar = MozillaCookieJar(cp)
            jar.load(ignore_discard=True, ignore_expires=True)
        except Exception as e:
            print(f"    Cookies failed ({os.path.basename(cp)}): {e}")
            continue
        s = requests.Session()
        s.cookies = jar
        s.headers.update(headers)
        yield s, os.path.basename(cp)


def _sessions(headers):
    for s, name in cookie_session(headers):
        yield s, f"cookies ({name})"
    try:
        import cloudscraper
        yield cloudscraper.create_scraper(), "cloudscraper"
    except Exception as e:
        print(f"    cloudscraper failed: {e}")
    s = requests.Session()
    s.headers.update(headers)
    yield s, "direct API"


def fetch_rows(url, label, headers):
    """All rows of a FanGraphs leaderboard, trying the saved login, cloudscraper, then a plain request.
    None when none of them gives the complete leaderboard."""
    for session, how in _sessions(headers):
        try:
            rows = fetch_all_pages(session, url)
            if rows:
                print(f"    ✓ {len(rows)} {label} via {how}")
                return rows
            print(f"    {how}: 0 rows")
        except IncompleteLeaderboard as e:
            print(f"    ⚠ {how}: incomplete leaderboard, not used ({e})")
        except Exception as e:
            print(f"    {how} failed: {e}")
    return None


# ── Guards against writing a broken pull over good data ─────────────────────────────────────────────────────

WARNINGS = []


def _warn(msg):
    WARNINGS.append(msg)
    print(f"  ⚠⚠ {msg}")


def load_existing(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _collapsed(new, old):
    return old >= 50 and new < KEEP_FRAC * old


def guard_count(new, old, what):
    """`new`, or `old` when new has far fewer entries (dicts or lists)."""
    n_new, n_old = len(new or ()), len(old or ())
    if _collapsed(n_new, n_old):
        _warn(f"{what}: only {n_new} entries, the existing file has {n_old}; kept the existing ones")
        return old
    return new


def guard_records(new, old, what, need=()):
    """Player records ({player_id, categories, …}): keep `old` when players have vanished or a `need` field is
    blank across the board; when just one stat has gone blank, keep that stat's previous numbers."""
    if not old or guard_count(new, old, what) is old:
        return old or new
    for key in need:
        if _collapsed(sum(p.get(key) is not None for p in new), sum(p.get(key) is not None for p in old)):
            _warn(f"{what}: '{key}' is missing for most players; kept the existing ones")
            return old

    def has(p, cat):
        return ((p.get("categories") or {}).get(cat) or {}).get("value") is not None

    prev = {p.get("player_id"): p for p in old if p.get("player_id") is not None}
    for cat in {c for p in old for c in (p.get("categories") or {})}:
        if not _collapsed(sum(has(p, cat) for p in new), sum(has(p, cat) for p in old)):
            continue
        _warn(f"{what}: '{cat}' is missing for most players; kept its previous values")
        # The whole column, so that every percentile in it comes from the same pool.
        for p in new:
            before = prev.get(p.get("player_id"))
            if before and has(before, cat):
                p["categories"][cat] = before["categories"][cat]
    return new
