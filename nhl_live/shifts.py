"""Complete shift charts and finished play-by-play for the game cards, as the nightly pipeline reads them (nhl/run.py).

The notebook's fetch functions cache whatever the NHL returns, and two things can be cached too early:
  * the shift chart, when the NHL's shift API has only part of a finished game: a period missing (WSH @ VAN, 7 Dec
    2026: periods 1-2 only), or shifts missing within a period (WSH @ TOR, 21 Dec 2026: a third of the ice time).
    A partial chart leaves every player short of ice time, so a chart has to cover every period and match the box
    score's ice time. A cached chart that doesn't is dropped and asked for again; then the NHL's printed TOI shift
    reports are tried (nhl/shift_reports.py, the pipeline's own fallback). When neither is complete, nothing is
    cached and the game is tried again later. A game still not matching after a week takes the closest chart that
    covers every period, so a box score the NHL never fixes can't keep a game out for good.
  * the play-by-play of a game that hadn't finished (a pre-game copy would stop a season build from ever scoring it).
Shifts are merged as the pipeline merges them (nhl/run.py merge_shifts: the NHL sometimes lists a shift twice).
"""
import json
from collections import defaultdict
from datetime import date, timedelta

from nhl import shift_reports
from nhl.run import merge_shifts

FINAL = ("OFF", "FINAL")
MAX_GAP = 60            # skater-seconds a complete chart may differ from the box score, both teams together
GIVE_UP_DAYS = 7        # after this, the closest chart is used (nhl_live.publish retries a day for as long)


def periods_played(pbp):
    """The periods a finished game's shift chart has to cover (a regular-season shootout has no shifts)."""
    n = int((pbp.get("periodDescriptor") or {}).get("number") or 3)
    if str(pbp["id"])[4:6] != "03":
        n = min(n, 4)
    return set(range(1, max(n, 3) + 1))


def covers(rows, pbp):
    return bool(rows) and periods_played(pbp) <= {int(r[2]) for r in rows}


def _seconds(mmss):
    m, s = str(mmss).split(":")
    return int(m) * 60 + int(s)


def box_toi(ns, game_id):
    """{player_id: seconds} for the game's skaters from the NHL's box score; None when it can't be read. Read from
    the cache once a chart has matched it (complete_shifts saves it then)."""
    path = ns["CACHE_DIR"] / f"boxtoi_{game_id}.json"
    if path.exists():
        return {int(p): t for p, t in json.loads(path.read_text()).items()}
    try:
        box = ns["get_json"](f"{ns['BASE']}/gamecenter/{game_id}/boxscore")
        teams = box["playerByGameStats"]
        return {int(p["playerId"]): _seconds(p["toi"]) for side in ("homeTeam", "awayTeam")
                for group in ("forwards", "defense") for p in teams[side][group]} or None
    except Exception:
        return None


def toi_gap(rows, toi):
    """Skater-seconds by which a (merged) shift chart differs from the box score, summed over the skaters."""
    have = defaultdict(int)
    for pid, _, _, st, en in rows:
        have[pid] += en - st
    return sum(abs(have[p] - t) for p, t in toi.items())


def _old(pbp):
    try:
        return date.today() - date.fromisoformat(pbp["gameDate"]) > timedelta(days=GIVE_UP_DAYS)
    except (KeyError, TypeError, ValueError):
        return False


def complete_shifts(ns, game_id, pbp, log=None):
    """The game's shifts, merged, once they cover every period and match the box score's ice time (API, else the
    printed reports); None until then. Without a readable box score, covering every period is enough."""
    path = ns["CACHE_DIR"] / f"shifts_{game_id}.json"
    toi = box_toi(ns, game_id)
    best = None                                                 # (gap, rows, merged) of the closest chart so far

    def matches(rows):
        nonlocal best
        if not covers(rows, pbp):
            return False
        merged = merge_shifts(rows)
        gap = toi_gap(merged, toi) if toi else 0
        if best is None or gap < best[0]:
            best = (gap, rows, merged)
        return gap <= MAX_GAP

    def keep():
        path.write_text(json.dumps(best[1]))                    # where the notebook's cache reads from
        if toi and best[0] <= MAX_GAP:
            (ns["CACHE_DIR"] / f"boxtoi_{game_id}.json").write_text(json.dumps(toi))
        return best[2]

    had = path.exists()
    if matches(ns["fetch_shifts"](game_id)):
        return keep()
    if had:                                                     # cached too early: ask the API again
        path.unlink(missing_ok=True)
        if matches(ns["fetch_shifts"](game_id)):
            return keep()
    if matches(shift_reports.fetch(game_id, pbp, ns["session"], log)):
        return keep()
    if best and _old(pbp):
        return keep()
    path.unlink(missing_ok=True)                                # partial: try again next time
    return None


def final_pbp(ns, game_id):
    """The play-by-play of a finished game (cached), or None; an unfinished copy is never kept in the cache."""
    path = ns["CACHE_DIR"] / f"pbp_{game_id}.json"
    had = path.exists()
    for attempt in range(2 if had else 1):                      # a stale cached copy: drop it and ask the NHL once
        pbp = ns["fetch_pbp"](game_id)
        if pbp and pbp.get("gameState") in FINAL:
            return pbp
        path.unlink(missing_ok=True)
    return None
