"""Every player's season, game by game, for the player cards' game score chart (src/hockey/gamescore/).

Built from the game cards already on the site (public/nhl/game_cards/<date>.json), so it holds exactly what the cards
show: each game's goals above replacement, its parts and its "better than" percentile. Regular-season games that are
final only. Seasons before the cards come from NHL_DATA/live/game_scores.parquet, which nhl_live.season writes for
any season it is run on, with the same parts and the "better than" percentile against the same pool as the cards.
Written to game_cards/logs/:

    <season>_league.json   which team file each player is in, and by position (forwards, defensemen, goalies) the
                           average single game and every qualified player's median game (the curve a player's
                           median is drawn on and ranked against)
    <season>_<TEAM>.json   that team's players (a traded player is in his latest team's file, with all his games)
    index.json             the seasons that have logs

    NHL_DATA=~/nhl python -m nhl_live.game_logs       # rebuild every season in the cards and in game_scores.parquet
    python -m nhl_live.game_logs --site path/to/nhl   # another site folder

nhl_live.publish.note_days runs it after each day is written, so the logs keep up with the cards.
"""
import argparse
import json
import os
import statistics
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

# the game card's parts, in its stacking order (src/hockey/game/config.js STACK)
STACK = ["base", "qot", "qoc", "off", "shoot", "ast", "pp", "def", "pk", "pen", "save_5v5", "save_pk", "save_other"]
COLS = ["date", "game", "team", "opp", "home", "res", "gf", "ga", "gar", "pct", "toi", "g", "a1", "a2", "sog",
        "gsax", "sv", "sa", "xgf_pct", "parts"]

# games a player needs for his median game to be in his position's pool of medians
MEDIAN_MIN_GP = {"F": 10, "D": 10, "G": 5}


def _r(x, d=3):
    return None if x is None else round(x, d)


def _part(x):
    return 0 if abs(x) < 5e-4 else round(x, 3)


def _result(me, opp, last_period):
    extra = last_period in ("OT", "SO")
    if me > opp:
        return f"W-{last_period}" if extra else "W"
    return "OTL" if extra else "L"


def season_games(cards_dir):
    """{season: [game, ...]}: every final regular-season game in the site's game card files, by date."""
    out = defaultdict(list)
    for f in sorted(Path(cards_dir).glob("[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].json")):
        for g in json.loads(f.read_text()).get("games", []):
            if str(g.get("game_id", ""))[4:6] == "02" and g.get("final") and g.get("players"):
                out[g["season"]].append(g)
    return out


# the "better than" pool, as the game card's (nhl_live.live.POOL_MIN)
POOL_MIN = {"F": ("toi_min", 5), "D": ("toi_min", 5), "G": ("faced", 10)}


def parquet_seasons(data_dir, skip=()):
    """{season: (players, rows, updated)} for the seasons in NHL_DATA/live/game_scores.parquet that are not in skip."""
    if not data_dir:
        return {}
    p = Path(os.path.expanduser(str(data_dir))) / "live" / "game_scores.parquet"
    if not p.exists():
        return {}
    import numpy as np
    import pandas as pd
    d = pd.read_parquet(p)
    pool = {}
    for g, (col, cut) in POOL_MIN.items():
        x = d[(d.group == g) & (d[col] >= cut)] if col in d else d.iloc[0:0]
        pool[g] = np.sort(x.gar.astype(float).values)
    def better(v, g):
        q = pool.get(g)
        if q is None or len(q) < 100 or v is None or not np.isfinite(v):
            return None
        return float(100.0 * np.searchsorted(q, v, "left") / len(q))
    num = lambda v: None if v is None or (isinstance(v, float) and not np.isfinite(v)) or pd.isna(v) else v
    out = {}
    for season, ds in d[~d.season.isin(list(skip))].groupby("season"):
        ds = ds.sort_values(["game_date", "game_id"])
        players, rows = {}, defaultdict(list)
        for r in ds.to_dict("records"):
            pid = int(r["player_id"])
            pl = players.setdefault(pid, {"id": pid, "name": r["player"], "pos": r["pos"], "group": r["group"]})
            pl["team"] = r["team"]
            gf, ga = num(r.get("gf")), num(r.get("ga"))
            res = _result(gf, ga, r.get("last_period") or "REG") if gf is not None and ga is not None else None
            gar = float(r["gar"]) if num(r["gar"]) is not None else None
            if gar is None:
                continue
            rows[pid].append([
                str(r["game_date"]), int(r["game_id"]), r["team"], r["opponent"],
                None if num(r.get("home")) is None else int(r["home"]), res,
                None if gf is None else int(gf), None if ga is None else int(ga),
                _r(gar), _r(better(gar, r["group"]), 1), _r(num(r.get("toi_min")), 2),
                int(num(r.get("goals")) or 0), int(num(r.get("a1_n")) or 0), int(num(r.get("a2_n")) or 0),
                int(num(r.get("sog")) or 0), _r(num(r.get("gsax"))),
                None if num(r.get("saves")) is None else int(r["saves"]),
                None if num(r.get("shots_against")) is None else int(r["shots_against"]),
                _r(num(r.get("xgf_pct")), 1),
                [_part(float(num(r.get(k)) or 0)) for k in STACK]])
        if rows:
            out[int(season)] = (players, rows, str(ds.game_date.max()))
    return out


def build_season(games):
    """(league file, {team: team file}) for one season's games."""
    games = sorted(games, key=lambda g: (g["date"], g["game_id"]))
    players, rows = {}, defaultdict(list)
    for g in games:
        for p in g["players"]:
            if p.get("gar") is None:
                continue
            me = g["teams"][p["side"]]
            op = g["teams"]["away" if p["side"] == "home" else "home"]
            pl = players.setdefault(p["id"], {"id": p["id"], "name": p["full"], "pos": p["pos"], "group": p["group"]})
            pl["team"] = p["team"]
            parts = p.get("parts") or {}
            rows[p["id"]].append([
                g["date"], g["game_id"], p["team"], op["abbr"], int(p["side"] == "home"),
                _result(me["goals"], op["goals"], g.get("last_period")), me["goals"], op["goals"],
                _r(p["gar"]), _r(p.get("pct"), 1), _r(p.get("toi"), 2),
                p.get("goals") or 0, p.get("a1") or 0, p.get("a2") or 0, p.get("sog") or 0,
                _r(p.get("gsax")), p.get("saves"), p.get("shots_against"), _r(p.get("xgf_pct"), 1),
                [_part(parts.get(k, 0) or 0) for k in STACK]])
    return assemble(games[0]["season"], players, rows, games[-1]["date"])


def assemble(season, players, rows, updated):
    """(league file, {team: team file}) from every player's game rows."""
    for pid, rs in rows.items():
        players[pid]["teams"] = list(dict.fromkeys(r[2] for r in rs))

    # by position: the average single game (the 14-day chart's reference line) and every qualified player's median
    # game, sorted (the curve his median is drawn on and ranked against)
    dist = {}
    for grp, min_gp in MEDIAN_MIN_GP.items():
        vals = [r[8] for pid, p in players.items() if p["group"] == grp for r in rows[pid]]
        if not vals:
            continue
        medians = sorted(round(statistics.median(r[8] for r in rows[pid]), 4) for pid, p in players.items()
                         if p["group"] == grp and len(rows[pid]) >= min_gp)
        dist[grp] = {"n": len(vals), "mean": round(sum(vals) / len(vals), 4), "medians": medians, "median_min_gp": min_gp}

    league = {
        "season": season, "updated": updated, "cols": COLS, "stack": STACK,
        "dist": dist,
        "index": {str(pid): p["team"] for pid, p in players.items()},
    }
    by_team = defaultdict(dict)
    for pid, p in players.items():
        if rows[pid]:
            by_team[p["team"]][str(pid)] = {**p, "games": rows[pid]}
    files = {t: {"season": league["season"], "updated": league["updated"], "cols": COLS, "stack": STACK, "players": ps}
             for t, ps in by_team.items()}
    return league, files


def write(site_dir, data_dir=None):
    """Rebuild game_cards/logs/ from the game cards in site_dir, and from data_dir's game_scores.parquet for the
    seasons the cards don't cover. Returns the seasons written."""
    cards = Path(site_dir) / "game_cards"
    out = cards / "logs"
    out.mkdir(parents=True, exist_ok=True)
    dump = lambda path, obj: path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))
    seasons = season_games(cards)
    built = {s: build_season(g) for s, g in seasons.items()}
    for season, (players, rows, updated) in parquet_seasons(data_dir, skip=set(seasons)).items():
        built[season] = assemble(season, players, rows, updated)
    for season, (league, files) in sorted(built.items()):
        keep = {f"{season}_league.json"} | {f"{season}_{t}.json" for t in files}
        for old in out.glob(f"{season}_*.json"):         # a team with no players left (all traded away)
            if old.name not in keep:
                old.unlink()
        for team, obj in files.items():
            dump(out / f"{season}_{team}.json", obj)
        dump(out / f"{season}_league.json", league)
    dump(out / "index.json", {"seasons": sorted(built)})
    return sorted(built)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", default=str(REPO / "public" / "nhl"), help="the site's NHL folder (default: public/nhl)")
    a = ap.parse_args()
    print("game logs written for", ", ".join(map(str, write(a.site, os.environ.get("NHL_DATA")))) or "no seasons")


if __name__ == "__main__":
    main()
