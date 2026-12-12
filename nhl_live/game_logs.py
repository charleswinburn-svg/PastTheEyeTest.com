"""Every player's season, game by game, for the player cards' game score charts (src/hockey/gamescore/).

Built from the game cards already on the site (public/nhl/game_cards/<date>.json), so it holds exactly what the cards
show: each game's goals above replacement, its parts and its "better than" percentile. Regular-season games that are
final only. Written to game_cards/logs/:

    <season>_league.json   which team file each player is in, every team's game dates, the tier pace lines and
                           the league's spread of single-game GAR by position (forwards, defensemen, goalies): a
                           histogram, its percentiles and its average
    <season>_<TEAM>.json   that team's players (a traded player is in his latest team's file, with all his games)
    index.json             the seasons that have logs

    python -m nhl_live.game_logs                      # rebuild every season found in public/nhl/game_cards
    python -m nhl_live.game_logs --site path/to/nhl   # another site folder

nhl_live.publish.note_days runs it after each day is written, so the logs keep up with the cards.
"""
import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

# the game card's parts, in its stacking order (src/hockey/game/config.js STACK)
STACK = ["base", "qot", "qoc", "off", "shoot", "ast", "pp", "def", "pk", "pen", "save_5v5", "save_pk", "save_other"]
COLS = ["date", "game", "team", "opp", "home", "res", "gf", "ga", "gar", "pct", "toi", "g", "a1", "a2", "sog",
        "gsax", "sv", "sa", "xgf_pct", "parts"]

# the impact tiers (nhl/export_site.py): roster spots per team in each tier, best first
TIER_SLOTS = {"F": [("1st line", 3), ("2nd line", 3), ("3rd line", 3), ("4th line", 3)],
              "D": [("1st pair", 2), ("2nd pair", 2), ("3rd pair", 2)],
              "G": [("Starter (1)", 1), ("1B", 0.5)]}
TIER_LAST = {"F": "Depth", "D": "Depth", "G": "Backup"}
# the league's spread of single-game GAR: histogram range and bin width by position
DIST_RANGE = {"F": (-1.0, 1.6, 0.025), "D": (-1.0, 1.6, 0.025), "G": (-4.0, 4.0, 0.05)}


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


def build_season(games):
    """(league file, {team: team file}) for one season's games."""
    games = sorted(games, key=lambda g: (g["date"], g["game_id"]))
    players, rows = {}, defaultdict(list)
    team_dates, team_games = defaultdict(set), Counter()
    for g in games:
        for side in ("home", "away"):
            team_dates[g["teams"][side]["abbr"]].add(g["date"])
            team_games[g["teams"][side]["abbr"]] += 1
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
    for pid, rs in rows.items():
        players[pid]["teams"] = list(dict.fromkeys(r[2] for r in rs))

    # Tier pace: rank each position's players by their season GAR from these games, as the impact tiers rank them.
    # A tier's edge is the total of the last player in it; read per game, it is that total over the games the
    # average team has played.
    n_teams = len(team_games) or 1
    avg_games = sum(team_games.values()) / n_teams
    tiers = {}
    for grp, slots in TIER_SLOTS.items():
        totals = sorted((sum(r[8] for r in rows[pid]) for pid, p in players.items() if p["group"] == grp), reverse=True)
        top, edges = 0, []
        for name, n in slots:
            top += n
            k = int(round(top * n_teams))
            if 0 < k <= len(totals):
                edges.append({"name": name, "edge": round(totals[k - 1], 3), "rate": round(totals[k - 1] / avg_games, 4)})
        tiers[grp] = {"tiers": edges, "last": TIER_LAST[grp]}

    dist = {}
    for grp, (lo, hi, step) in DIST_RANGE.items():
        vals = sorted(r[8] for pid, p in players.items() if p["group"] == grp for r in rows[pid])
        if not vals:
            continue
        bins = [0] * int(round((hi - lo) / step))
        for v in vals:
            bins[int((min(max(v, lo), hi - 1e-9) - lo) / step)] += 1
        q = {p: round(vals[min(len(vals) - 1, int(p / 100 * len(vals)))], 3) for p in (10, 25, 50, 75, 90)}
        dist[grp] = {"lo": lo, "hi": hi, "step": step, "bins": bins, "n": len(vals), "q": q,
                     "mean": round(sum(vals) / len(vals), 4)}

    league = {
        "season": games[0]["season"], "updated": games[-1]["date"], "cols": COLS, "stack": STACK,
        "avg_team_games": round(avg_games, 2), "tiers": tiers, "dist": dist,
        "teams": {t: sorted(ds) for t, ds in sorted(team_dates.items())},
        "index": {str(pid): p["team"] for pid, p in players.items()},
    }
    by_team = defaultdict(dict)
    for pid, p in players.items():
        by_team[p["team"]][str(pid)] = {**p, "games": rows[pid]}
    files = {t: {"season": league["season"], "updated": league["updated"], "cols": COLS, "stack": STACK, "players": ps}
             for t, ps in by_team.items()}
    return league, files


def write(site_dir):
    """Rebuild game_cards/logs/ from the game cards in site_dir. Returns the seasons written."""
    cards = Path(site_dir) / "game_cards"
    out = cards / "logs"
    out.mkdir(parents=True, exist_ok=True)
    dump = lambda path, obj: path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))
    seasons = season_games(cards)
    for season, games in sorted(seasons.items()):
        league, files = build_season(games)
        keep = {f"{season}_league.json"} | {f"{season}_{t}.json" for t in files}
        for old in out.glob(f"{season}_*.json"):         # a team with no players left (all traded away)
            if old.name not in keep:
                old.unlink()
        for team, obj in files.items():
            dump(out / f"{season}_{team}.json", obj)
        dump(out / f"{season}_league.json", league)
    dump(out / "index.json", {"seasons": sorted(seasons)})
    return sorted(seasons)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", default=str(REPO / "public" / "nhl"), help="the site's NHL folder (default: public/nhl)")
    a = ap.parse_args()
    print("game logs written for", ", ".join(map(str, write(a.site))) or "no seasons")


if __name__ == "__main__":
    main()
