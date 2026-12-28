"""Standings boxes on the NHL Teams page: standings_{season}.json.

For every team in the season under way:

  points %       points earned out of points available, with its league rank.
  xPoints %      the points each game's shots were worth, out of points available, with its league rank.
                 Goalie adjusted, and never a yes/no "expected win": see game_points().
  place          division and conference place, from the NHL's standings.
  playoff odds   the share of simulated finishes to the season in which the team gets in.

Shots and their expected goals come from public/nhl/game_cards/, goalie ratings from goalies_{season}.json,
and who was in net for each shot from the cached play-by-play. Standings and the schedule come from the NHL.

    python -m nhl.standings [--data-dir /var/lib/pte-nhl] [--out public/nhl]
"""
import argparse
import datetime as dt
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

API = "https://api-web.nhle.com/v1"
MAX_GOALS = 20

# Fitted on 2021-22 to 2025-26 (6,560 games) with goal difference alone, the only one of the two those seasons
# have here. 46% of the way through them, teams given a 90%+ chance (97% on average) got in 100% of the time,
# 70-90% (80%) 83%, 50-70% (60%) 47% (17 teams), 30-50% (40%) 43%, 10-30% (20%) 19%, under 10% (2.4%) 2.8%.
# In 2026-27 averaging in expected goals predicted games better than goals alone (log loss 0.678 against 0.683).
SHRINK = 50          # games of average play added to a team's goal difference per game
HOME, SLOPE = 0.157, 1.02        # log odds of a home win: HOME + SLOPE * (home strength - away strength)
STRENGTH_SD = 0.15   # how far a team's true strength may sit from the estimate, goals a game
OT_TILT = 1 / 3      # how much of the better team's edge (in log odds) carries into overtime and the shootout
SIMS = 20000


def _get(path):
    import requests
    for i in range(5):
        r = requests.get(f"{API}/{path}", timeout=30)
        if r.status_code == 200:
            return r.json()
        time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"NHL API {path}: HTTP {r.status_code}")


# ════════════════════════════════════════════════════════════
# xPOINTS
# ════════════════════════════════════════════════════════════
def _goalie_ratings(site, y):
    """{goalie id: goals saved above average per shot}, the 3-year team-adjusted rating the site shows."""
    d = json.loads((site / f"goalies_{y}.json").read_text())
    i, j = d["columns"].index("player_id"), d["columns"].index("adj100_3y")
    return {r[i]: r[j] / 100 for r in d["rows"] if r[j] is not None}


def _goalies_by_shot(cache, gid):
    """{(period, seconds since the opening faceoff, shooting side): goalie id, or None for an empty net};
    {} without a cached file."""
    f = cache / f"pbp_{gid}.json"
    if not f.exists():
        return {}
    d = json.loads(f.read_text())
    home, out = d["homeTeam"]["id"], {}
    for p in d.get("plays", []):
        if p.get("typeDescKey") in ("goal", "shot-on-goal", "missed-shot"):
            m, s = p["timeInPeriod"].split(":")
            det = p.get("details", {})
            side = "home" if det.get("eventOwnerTeamId") == home else "away"
            per = p["periodDescriptor"]["number"]
            out[(per, (per - 1) * 1200 + int(m) * 60 + int(s), side)] = det.get("goalieInNetId")
    return out


def adjusted_shots(game, ratings, cache):
    """[(side, period, xG)]: each shot's xG less what the goalie facing it saves above average."""
    in_net = _goalies_by_shot(cache, game["game_id"])
    # When a shot can't be matched: the opposing goalies' average, by ice time.
    usual = {}
    for side, other in (("home", "away"), ("away", "home")):
        gs = [p for p in game["players"] if p["pos"] == "G" and p["side"] == other and p["toi"]]
        toi = sum(p["toi"] for p in gs)
        usual[side] = sum(ratings.get(p["id"], 0.0) * p["toi"] for p in gs) / toi if toi else 0.0
    out = []
    for s in game["shots"]:
        if s["xg"] is None:
            continue
        key = (s["period"], int(s["t"]), s["side"])
        if key in in_net:
            g = in_net[key]
            adj = ratings.get(g, 0.0) if g else 0.0             # nobody in net: nothing to adjust
        else:
            adj = usual[s["side"]]
        out.append((s["side"], s["period"], min(max(s["xg"] - adj, 0.001), 0.95)))
    return out


def _goal_dist(xgs):
    """Chance of scoring 0, 1, 2, ... goals from these shots."""
    d = np.zeros(MAX_GOALS + 1)
    d[0] = 1.0
    for p in xgs:
        d = d * (1 - p) + np.concatenate([[0.0], d[:-1] * p])
    return d


def regulation_odds(shots):
    """(home win, tie, away win) after 60 minutes, over every score the two teams' shots could have produced."""
    h, a = (_goal_dist([x for s, per, x in shots if s == side and per <= 3]) for side in ("home", "away"))
    m = np.outer(h, a)
    m /= m.sum()
    return float(np.tril(m, -1).sum()), float(np.trace(m)), float(np.triu(m, 1).sum())


def game_points(odds, tie_scale):
    """Expected points (home, away): 2 for each chance of winning, 1 for each chance of losing past regulation.

    Shots alone understate ties, since teams play for the point late in tied games; tie_scale brings the
    league's rate of overtime games up to the real one."""
    h, t, a = odds
    tie = min(t * tie_scale, 0.95)
    h, a = (x * (1 - tie) / max(h + a, 1e-9) for x in (h, a))
    e = np.log(max(h, 1e-6) / max(a, 1e-6)) * OT_TILT
    ot = 1 / (1 + np.exp(-e))                                   # home's chance once it is past regulation
    return 2 * (h + tie * ot) + tie * (1 - ot), 2 * (a + tie * (1 - ot)) + tie * ot


def expected_points(site, y, cache):
    """{team: {"xpts", "xgd", "gp"}} from every finished game that has a card."""
    ratings = _goalie_ratings(site, y)
    games = {}
    for f in sorted((site / "game_cards").glob("20*.json")):
        for g in json.loads(f.read_text())["games"]:
            if g["season"] == y and g["final"] and g["game_id"] // 10_000 % 100 == 2:
                games[g["game_id"]] = g
    rows, extra = [], 0
    for g in games.values():
        shots = adjusted_shots(g, ratings, cache)
        xgd = sum(x if s == "home" else -x for s, _, x in shots)
        rows.append((g["teams"]["home"]["abbr"], g["teams"]["away"]["abbr"], regulation_odds(shots), xgd))
        extra += g["last_period"] != "REG"
    scale = extra / max(sum(r[2][1] for r in rows), 1e-9)
    out = {}
    for h, a, odds, xgd in rows:
        ph, pa = game_points(odds, scale)
        for team, pts, d in ((h, ph, xgd), (a, pa, -xgd)):
            t = out.setdefault(team, {"xpts": 0.0, "xgd": 0.0, "gp": 0})
            t["xpts"] += pts
            t["xgd"] += d
            t["gp"] += 1
    return out


# ════════════════════════════════════════════════════════════
# PLAYOFF ODDS
# ════════════════════════════════════════════════════════════
def schedule(teams, y):
    """Every regular season game once: {id: game}."""
    with ThreadPoolExecutor(4) as ex:
        files = ex.map(lambda t: _get(f"club-schedule-season/{t}/{y}{y + 1}"), teams)
    return {g["id"]: g for d in files for g in d["games"]
            if g["gameType"] == 2 and g.get("gameScheduleState") != "CNCL"}


def playoff_odds(table, games, xp, sims=SIMS, seed=1):
    """{team: chance of the playoffs}: top three in each division plus two wild cards a conference.

    Strength is the team's goal difference a game (shootouts left out), averaged with its goalie-adjusted
    expected goal difference, pulled toward average. Every simulated season also draws how wrong that is."""
    teams = [r["teamAbbrev"]["default"] for r in table]
    ix, n = {t: i for i, t in enumerate(teams)}, len(teams)
    gd, gp, left = np.zeros(n), np.zeros(n), []
    for g in sorted(games.values(), key=lambda g: g["id"]):
        h, a = ix[g["homeTeam"]["abbrev"]], ix[g["awayTeam"]["abbrev"]]
        if g["gameState"] in ("OFF", "FINAL"):
            m = g["homeTeam"]["score"] - g["awayTeam"]["score"]
            m = 0 if (g.get("gameOutcome") or {}).get("lastPeriodType") == "SO" else m
            gd[h] += m; gd[a] -= m; gp[h] += 1; gp[a] += 1
        else:
            left.append((h, a))
    xgd = np.array([xp[t]["xgd"] / xp[t]["gp"] * gp[i] if t in xp else gd[i] for i, t in enumerate(teams)])
    strength = (gd + xgd) / 2 / (gp + SHRINK)

    rng = np.random.default_rng(seed)
    r = strength + rng.normal(0, STRENGTH_SD, (sims, n))
    pts = np.tile(np.array([x["points"] for x in table], float), (sims, 1))
    rw = np.tile(np.array([x["regulationWins"] for x in table], float), (sims, 1))
    ot_rate = np.mean([(g.get("gameOutcome") or {}).get("lastPeriodType") != "REG" for g in games.values()
                       if g["gameState"] in ("OFF", "FINAL")] or [0.226])
    for h, a in left:
        home = rng.random(sims) < 1 / (1 + np.exp(-(HOME + SLOPE * (r[:, h] - r[:, a]))))
        ot = rng.random(sims) < ot_rate
        pts[:, h] += np.where(home, 2, ot)
        pts[:, a] += np.where(home, ot, 2)
        rw[:, h] += home & ~ot
        rw[:, a] += ~home & ~ot
    key = pts * 1000 + rw * 5 + rng.random((sims, n))           # points, then regulation wins, then a coin flip
    made, rows = np.zeros((sims, n), bool), np.arange(sims)[:, None]
    div = np.array([x["divisionAbbrev"] for x in table])
    conf = np.array([x["conferenceAbbrev"] for x in table])
    for group, spots in [(div == d, 3) for d in sorted(set(div))] + [(conf == c, 2) for c in sorted(set(conf))]:
        i = np.where(group)[0]
        k = np.where(made[:, i], -1, key[:, i])
        made[rows, i[np.argsort(-k, axis=1)[:, :spots]]] = True
    odds = dict(zip(teams, made.mean(0).tolist()))
    for x in table:                                             # settled by the NHL's own count
        c = x.get("clinchIndicator")
        if c:
            odds[x["teamAbbrev"]["default"]] = 0.0 if c == "e" else 1.0
    return odds, len(left)


# ════════════════════════════════════════════════════════════
def _ranks(v):
    return {t: 1 + int(sum(o > x + 1e-9 for o in v.values())) for t, x in v.items()}


def build(site, data_dir, y):
    """The json-ready file for season y, which must be the season under way (or just finished)."""
    site = Path(site)
    table = _get("standings/now")["standings"]
    if table[0]["seasonId"] // 10_000 != y:
        raise RuntimeError(f"the NHL's standings are for {table[0]['seasonId']}, not {y}")
    xp = expected_points(site, y, Path(data_dir) / "nhl_cache")
    games = schedule([x["teamAbbrev"]["default"] for x in table], y)
    odds, left = playoff_odds(table, games, xp)
    each = {}                                                   # games in each team's season
    for g in games.values():
        for side in ("homeTeam", "awayTeam"):
            each[g[side]["abbrev"]] = each.get(g[side]["abbrev"], 0) + 1
    pct = {x["teamAbbrev"]["default"]: x["points"] / max(2 * x["gamesPlayed"], 1) for x in table}
    xpct = {t: float(v["xpts"]) / (2 * v["gp"]) for t, v in xp.items()}
    pr, xr = _ranks(pct), _ranks(xpct)
    # points of the last team in: the second wild card, or third in the division when that is closer
    wild = {x["conferenceAbbrev"]: x["points"] for x in table if x["wildcardSequence"] == 2}
    third = {x["divisionAbbrev"]: x["points"] for x in table if x["divisionSequence"] == 3}
    teams = {}
    for x in table:
        t = x["teamAbbrev"]["default"]
        teams[t] = {
            "gp": x["gamesPlayed"], "left": each[t] - x["gamesPlayed"], "record": [x["wins"], x["losses"], x["otLosses"], x["points"]],
            "pts_pct": round(pct[t], 4), "pts_rank": pr[t],
            "xpts": round(float(xp[t]["xpts"]), 1) if t in xp else None, "xgp": xp[t]["gp"] if t in xp else 0,
            "xpts_pct": round(xpct[t], 4) if t in xpct else None, "xpts_rank": xr.get(t),
            "division": x["divisionName"], "div_place": x["divisionSequence"],
            "div_size": sum(o["divisionAbbrev"] == x["divisionAbbrev"] for o in table),
            "conference": x["conferenceName"], "conf_place": x["conferenceSequence"],
            "wildcard": x["wildcardSequence"],                  # 0 = top three in the division; 1-2 = in
            "back": min(wild.get(x["conferenceAbbrev"], 0), third.get(x["divisionAbbrev"], 0)) - x["points"],
            "playoff": round(odds[t], 4), "clinch": x.get("clinchIndicator"),
        }
    return {"season": y, "date": table[0]["date"], "games_left": left,
            "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "teams": teams}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="/var/lib/pte-nhl")
    ap.add_argument("--out", default="public/nhl")
    a = ap.parse_args()
    site = Path(a.out)
    y = json.loads((site / "meta.json").read_text())["latest_season"]
    (site / f"standings_{y}.json").write_text(json.dumps(build(site, a.data_dir, y), separators=(",", ":")))
    print(f"wrote {site}/standings_{y}.json")


if __name__ == "__main__":
    main()
