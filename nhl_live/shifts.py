"""Complete shift charts and finished play-by-play for the game cards, as the nightly pipeline reads them (nhl/run.py).

The notebook's fetch functions cache whatever the NHL returns, and two things can be cached too early:
  * the shift chart, when the NHL's shift API has only part of a finished game (WSH @ VAN, 7 Dec 2026: periods 1-2
    only). A partial chart leaves every player short of ice time. When the API is missing a period the game had, the
    NHL's printed TOI shift reports are used instead (nhl/shift_reports.py, the pipeline's own fallback); when neither
    is complete, nothing is cached and the game is tried again later.
  * the play-by-play of a game that hadn't finished (a pre-game copy would stop a season build from ever scoring it).
Shifts are merged as the pipeline merges them (nhl/run.py merge_shifts: the NHL sometimes lists a shift twice).
"""
import json

from nhl import shift_reports
from nhl.run import merge_shifts

FINAL = ("OFF", "FINAL")


def periods_played(pbp):
    """The periods a finished game's shift chart has to cover (a regular-season shootout has no shifts)."""
    n = int((pbp.get("periodDescriptor") or {}).get("number") or 3)
    if str(pbp["id"])[4:6] != "03":
        n = min(n, 4)
    return set(range(1, max(n, 3) + 1))


def covers(rows, pbp):
    return bool(rows) and periods_played(pbp) <= {int(r[2]) for r in rows}


def complete_shifts(ns, game_id, pbp, log=None):
    """The game's shifts covering every period it had (API, else the printed reports), merged; None until complete."""
    path = ns["CACHE_DIR"] / f"shifts_{game_id}.json"
    rows = ns["fetch_shifts"](game_id)
    if covers(rows, pbp):
        return merge_shifts(rows)
    report = shift_reports.fetch(game_id, pbp, ns["session"], log)
    if covers(report, pbp):
        path.write_text(json.dumps(report))                     # where the notebook's cache reads from
        return merge_shifts(report)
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
