"""The site's NHL game cards: public/nhl/game_cards/<date>.json (that day's finished games) and game_cards/index.json,
plus game_cards/logs/ (every player's games, for the player cards' game score chart: nhl_live/game_logs.py) and game_cards/onoff/
(5v5 on/off for the On/Off page: nhl_live/onoff.py).

    NHL_DATA=~/nhl python -m nhl_live.publish                       # recent days, and any day still waiting on a game
    NHL_DATA=~/nhl python -m nhl_live.publish --since 2026-10-07    # a backfill from that date
    NHL_DATA=~/nhl python -m nhl_live.publish --pool                # rebuild the season's "better than" pool first

The nightly pipeline runs this as its `games` stage (nhl/run.py), with NHL_DATA set to $NHL_DATA_DIR/game_cards.
During the evening nhl_live/watch.py (nhl/games_live.sh) adds each game as soon as it is ready.

A day is written once its games are final. It stays "pending" (and is scored again on the next run, for up to a week)
while one of its games is unfinished or has no complete shift chart yet, since player values need the whole chart.
The season's baselines and the "better than" pool (nhl_live.season) are rebuilt when they are a week old, so the
percentiles keep up with the season without rescoring every game every night.
"""
import argparse
import json
import math
import os
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from . import game_logs, onoff
from . import season as seasons
from .live import Live

REPO = Path(__file__).resolve().parent.parent
RECENT = 3              # days rescored on every run (a late shift chart, a corrected feed)
PENDING_FOR = 7         # days a waiting day is retried before it is left as it is
POOL_AGE = 7            # days before the season's pool and baselines are rebuilt


def log(msg):
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def _tidy(v):
    """Numbers to 4 decimals (the card shows 1 or 2) and NaN to null: browsers reject NaN in JSON."""
    if isinstance(v, float):
        return round(v, 4) if math.isfinite(v) else None
    if isinstance(v, dict):
        return {k: _tidy(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_tidy(x) for x in v]
    return v


def season_of(d):
    """The NHL season a date belongs to, by its first year (2026 for 2026-27)."""
    return d.year if d.month >= 7 else d.year - 1


def nhl_today():
    return datetime.now(ZoneInfo("America/New_York")).date()


def _days(a, b):
    while a <= b:
        yield a
        a += timedelta(days=1)


def pool_is_stale(L, season):
    p = L.data / "live" / "game_scores.parquet"
    if str(season) not in L.calibrated or not p.exists():
        return True
    return time.time() - p.stat().st_mtime > POOL_AGE * 86400


def published(out, day):
    """IDs of the day's games already on the site with player values."""
    f = out / f"{day.isoformat()}.json"
    if not f.exists():
        return set()
    return {g["game_id"] for g in json.loads(f.read_text())["games"] if g.get("players")}


def write_day(L, out, day, keep=(), sched=None):
    """Score one day's games and write its file. Games in `keep` that already have player values in the file are
    reused as they are, not scored again. Returns (games written, still waiting on something)."""
    sched = L.schedule(day.isoformat()) if sched is None else sched
    f = out / f"{day.isoformat()}.json"
    old = {g["game_id"]: g for g in json.loads(f.read_text())["games"]} if keep and f.exists() else {}
    games, waiting = [], False
    for g in sched:
        if not g["final"]:
            waiting = waiting or g["state"] not in ("PPD", "CNCL")      # postponed games never finish that day
            continue
        if g["game_id"] in keep and old.get(g["game_id"], {}).get("players"):
            games.append(old[g["game_id"]])
            continue
        try:
            card = L.game(g["game_id"])
        except Exception as e:                                      # one broken feed doesn't lose the day
            log(f"  {day} {g['away']}@{g['home']} ({g['game_id']}): {type(e).__name__}: {e}")
            waiting = True
            continue
        if not card:
            waiting = True
            continue
        if not card.get("players"):
            waiting = True
        games.append(card)
    if games:
        f.write_text(json.dumps(_tidy({"date": day.isoformat(), "games": games}), separators=(",", ":"), allow_nan=False))
    elif f.exists() and not sched:
        f.unlink()
    return len(games), waiting


def note_days(out, results, until, data_dir=None):
    """Record written days in game_cards/index.json: results is {day: still waiting}. Then the files built from the
    cards: game logs and 5v5 on/off (data_dir adds the past seasons nhl_live.season saved there)."""
    ix_file = out / "index.json"
    ix = json.loads(ix_file.read_text()) if ix_file.exists() else {"dates": [], "pending": []}
    dates, pending = set(ix.get("dates", [])), set(ix.get("pending", []))
    for day, waiting in results.items():
        s = day.isoformat()
        (dates.add if (out / f"{s}.json").exists() else dates.discard)(s)
        (pending.add if waiting else pending.discard)(s)
    pending = {d for d in pending if (until - date.fromisoformat(d)).days <= PENDING_FOR}
    ix = {"dates": sorted(dates), "pending": sorted(pending), "updated": datetime.now().astimezone().isoformat(timespec="seconds")}
    ix_file.write_text(json.dumps(ix, indent=1))
    try:                                        # the player cards' game score chart (never stops the cards)
        game_logs.write(out.parent, data_dir)
    except Exception as e:
        log(f"games: game logs FAILED: {type(e).__name__}: {e}")
    try:                                        # the On/Off page (never stops the cards)
        onoff.export(out.parent, data_dir)
    except Exception as e:
        log(f"games: on/off FAILED: {type(e).__name__}: {e}")
    return ix


def publish(data_dir, site_dir, since=None, until=None, pool=False):
    site = Path(site_dir)
    out = site / "game_cards"          # not "games": a folder must not share the page /nhl/games's path
    out.mkdir(parents=True, exist_ok=True)
    ix_file = out / "index.json"
    ix = json.loads(ix_file.read_text()) if ix_file.exists() else {"dates": [], "pending": []}

    L = Live(data_dir, site)
    until = until or nhl_today()
    season = season_of(until)
    if pool or pool_is_stale(L, season):
        log(f"games: rebuilding the {season}-{(season + 1) % 100:02d} baselines and \"better than\" pool")
        seasons.build(L, season)

    if since:
        todo = set(_days(since, until))
    else:
        todo = set(_days(until - timedelta(days=RECENT), until))
        todo |= {d for d in map(date.fromisoformat, ix.get("pending", [])) if (until - d).days <= PENDING_FOR}

    results, n = {}, 0
    for day in sorted(todo):
        k, waiting = write_day(L, out, day)
        n += k
        results[day] = waiting
        if k:
            log(f"games: {day.isoformat()}: {k} game{'s' if k != 1 else ''}{' (some still waiting)' if waiting else ''}")
    ix = note_days(out, results, until, data_dir)
    log(f"games: {n} game cards written over {len(todo)} days; {len(ix['dates'])} days on the site")
    return ix


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--since", type=date.fromisoformat, help="write every day from this date (YYYY-MM-DD)")
    ap.add_argument("--until", type=date.fromisoformat, help="last day to write (default: today in New York)")
    ap.add_argument("--pool", action="store_true", help="rebuild the season's baselines and pool first")
    a = ap.parse_args()
    publish(os.environ.get("NHL_DATA", "~/nhl"), os.environ.get("NHL_SITE_DIR", REPO / "public" / "nhl"),
            a.since, a.until, a.pool)


if __name__ == "__main__":
    main()
