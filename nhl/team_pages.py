"""The NHL team chart, team leaderboard and team scatter columns: public/nhl/team_{season}.json, 2019-20 to now.

For every team in a season:

  points %       points earned out of points available, with its league rank.
  xPoints %      the points each game's shots were worth, out of points available, with its league rank.
                 Each shot is adjusted for who took it (his 3-year finishing) and who was in net (his 3-year
                 rating), and a game is never a yes/no "expected win": see game_points().
  5v5 xGF %      its share of the expected goals at 5v5, from the On/Off page's files (nhl_live.onoff).
  place          division place, from the NHL's standings.
  playoffs       a season under way: the share of simulated finishes in which the team gets in (playoff_odds).
                 A finished season: whether it got in. For 2019-20 that is the 16 teams left after the qualifiers.
  stats          ten team numbers, each with its league rank (1 = best).

Everything comes from files that exist for every season, so they are all built the same way:
  * public/nhl/game_cards/logs/   each goalie's goals saved above expected (GSAx) and goals allowed in every game.
                                  Together they give the expected goals his team allowed that night.
  * public/nhl/goalies_{y}.json   his season GSAx and rating. Each goalie's games are scaled to add up to his season
                                  total here, so a team's GSAx agrees with the goalie leaderboard.
  * the NHL's play-by-play        who shot on whom, when, at what strength; penalties; power play time.
A shot at an empty net counts as the league's scoring rate on them that season (about .46 goals).

    python -m nhl.team_pages [--data-dir /var/lib/pte-nhl] [--site public/nhl] [--season 2026] [--all]

The nightly run builds the season under way and any season whose file is missing or was not final yet.
"""
import argparse
import datetime as dt
import json
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

API = "https://api-web.nhle.com/v1"
MAX_GOALS = 20

# Fitted on 2021-22 to 2025-26 (6,560 games) with goal difference alone. 46% of the way through them, teams given a
# 90%+ chance (97% on average) got in 100% of the time, 70-90% (80%) 83%, 50-70% (60%) 47% (17 teams), 30-50% (40%)
# 43%, 10-30% (20%) 19%, under 10% (2.4%) 2.8%. In 2026-27 averaging in expected goals predicted games better than
# goals alone (log loss 0.678 against 0.683).
SHRINK = 50          # games of average play added to a team's goal difference per game
HOME, SLOPE = 0.157, 1.02        # log odds of a home win: HOME + SLOPE * (home strength - away strength)
STRENGTH_SD = 0.15   # how far a team's true strength may sit from the estimate, goals a game
OT_TILT = 1 / 3      # how much of the better team's edge (in log odds) carries into overtime and the shootout
SIMS = 20000

SHOTS = {"goal": "g", "shot-on-goal": "s", "missed-shot": "m"}
# The 2020-21 divisions carried sponsors' names.
DIVISION = {"Scotia North": "North", "MassMutual East": "East", "Discover Central": "Central", "Honda West": "West"}


def _get(path):
    import requests
    for i in range(6):
        r = requests.get(f"{API}/{path}", timeout=30)
        if r.status_code == 200:
            return r.json()
        time.sleep(2 * 2 ** i)
    raise RuntimeError(f"NHL API {path}: HTTP {r.status_code}")


def _table(path):
    f = json.loads(Path(path).read_text())
    return [dict(zip(f["columns"], r)) for r in f["rows"]]


# ════════════════════════════════════════════════════════════
# GAMES
# ════════════════════════════════════════════════════════════
def compact(d):
    """The parts of one game's play-by-play used here. P: [period, second, kind, situation, 1 = home team's event,
    goalie, shooter, penalty type, penalty minutes]; T: seconds played at each situation code."""
    home, plays, clock, last = d["homeTeam"]["id"], [], {}, 0
    for p in d["plays"]:
        per = p["periodDescriptor"]
        m, s = p["timeInPeriod"].split(":")
        t, code = (per["number"] - 1) * 1200 + int(m) * 60 + int(s), p.get("situationCode")
        if per["number"] <= 4 and t > last:
            if code:
                clock[code] = clock.get(code, 0) + t - last
            last = t
        kind = SHOTS.get(p["typeDescKey"]) or ("p" if p["typeDescKey"] == "penalty" else None)
        if kind and per.get("periodType") != "SO":
            x = p.get("details", {})
            plays.append([per["number"], t, kind, code, int(x.get("eventOwnerTeamId") == home), x.get("goalieInNetId"),
                          x.get("shootingPlayerId") or x.get("scoringPlayerId"), x.get("typeCode"), x.get("duration")])
    return {"id": d["id"], "h": d["homeTeam"]["abbrev"], "a": d["awayTeam"]["abbrev"],
            "end": (d.get("gameOutcome") or {}).get("lastPeriodType"), "T": clock, "P": plays}


def play_by_play(ids, cache_dirs):
    """{game id: compact game}, from the caches the pipeline already keeps, or from the NHL (then cached)."""
    dirs = [Path(c) for c in cache_dirs]

    def one(gid):
        for c in dirs:
            f = c / f"pbp_{gid}.json"
            if f.exists():
                try:
                    return gid, compact(json.loads(f.read_text()))
                except (KeyError, TypeError, ValueError):
                    pass
        d = _get(f"gamecenter/{gid}/play-by-play")
        if dirs and dirs[0].is_dir():
            (dirs[0] / f"pbp_{gid}.json").write_text(json.dumps(d))
        return gid, compact(d)
    with ThreadPoolExecutor(4) as ex:
        return dict(ex.map(one, ids))


def goalie_games(site, y):
    """{(game id, team): {goalie id: {"gsax", "pk", "ga"}}} with each goalie's GSAx, in all and shorthanded."""
    out = defaultdict(dict)
    for f in sorted((site / "game_cards" / "logs").glob(f"{y}_[A-Z][A-Z][A-Z].json")):
        d = json.loads(f.read_text())
        c = {k: i for i, k in enumerate(d["cols"])}
        pk = d["stack"].index("save_pk")
        for p in d["players"].values():
            if p["group"] != "G":
                continue
            for g in p["games"]:
                if g[c["gsax"]] is None or g[c["sa"]] is None:
                    continue
                out[(g[c["game"]], g[c["team"]])][p["id"]] = {
                    "gsax": g[c["gsax"]], "pk": g[c["parts"]][pk], "ga": g[c["sa"]] - g[c["sv"]]}
    return out


def _short(code, home_shooting):
    """True when the shooting team has more skaters and both goalies are in: a power play shot."""
    if not code or len(code) != 4 or code[0] != "1" or code[3] != "1":
        return False
    away, home = int(code[1]), int(code[2])
    return home > away if home_shooting else away > home


def shots_faced(games, logs, goalies):
    """{(game id, goalie id): {"side", "n", "xg", "npk", "pkxg", "rows"}}: the shots each goalie faced and their
    expected goals. The logs give a goalie's GSAx per game; here it is moved, evenly per shot, so his games add up to
    his season total on the site."""
    faced = {}
    for gid, g in games.items():
        for per, t, kind, code, is_home, goalie, shooter, *_ in g["P"]:
            if kind == "p" or not goalie:
                continue
            f = faced.setdefault((gid, goalie), {"side": "a" if is_home else "h", "n": 0, "npk": 0, "gpk": 0, "goals": 0,
                                                 "rows": []})
            pp = _short(code, is_home)
            f["n"] += 1
            f["goals"] += kind == "g"
            f["npk"] += pp
            f["gpk"] += pp and kind == "g"
            f["rows"].append((per, pp, shooter))
    # GSAx still to be added per shot, goalie by goalie
    mine = defaultdict(list)
    for (gid, goalie), f in sorted(faced.items()):
        x = logs.get((gid, games[gid][f["side"]]), {}).get(goalie)
        f["log"] = x
        if x:
            mine[goalie].append(f)
    fix = {}
    for goalie, fs in mine.items():
        s = goalies.get(goalie)
        if not s or not s.get("games"):
            continue
        k = fs[:int(s["games"])]                                # the site's totals can be a night behind the logs
        n, npk = sum(f["n"] for f in k), sum(f["npk"] for f in k)
        fix[goalie] = ((s["gsax"] - sum(f["log"]["gsax"] for f in k)) / n if n else 0.0,
                       ((s["gsax_pk"] or 0) - sum(f["log"]["pk"] for f in k)) / npk if npk else 0.0)
    tot = sum(f["n"] for f in faced.values())
    usual = sum(f["goals"] for f in faced.values()) / max(tot, 1)
    usual_pk = sum(f["gpk"] for f in faced.values()) / max(sum(f["npk"] for f in faced.values()), 1)
    for (gid, goalie), f in faced.items():
        if f["log"]:
            a, b = fix.get(goalie, (0.0, 0.0))
            f["xg"] = max(f["log"]["gsax"] + a * f["n"] + f["log"]["ga"], 0.005 * f["n"])
            f["pkxg"] = max(f["log"]["pk"] + b * f["npk"] + f["gpk"], 0.005 * f["npk"])
        else:                                                   # a minute or two of relief the logs left blank
            f["xg"], f["pkxg"] = usual * f["n"], usual_pk * f["npk"]
    return faced


# ════════════════════════════════════════════════════════════
# xPOINTS
# ════════════════════════════════════════════════════════════
def _goal_dist(xgs):
    """Chance of scoring 0, 1, 2, ... goals from these shots."""
    d = np.zeros(MAX_GOALS + 1)
    d[0] = 1.0
    for p in xgs:
        d = d * (1 - p) + np.concatenate([[0.0], d[:-1] * p])
    return d


def regulation_odds(home_xgs, away_xgs):
    """(home win, tie, away win) after 60 minutes, over every score the two teams' shots could have produced."""
    m = np.outer(_goal_dist(home_xgs), _goal_dist(away_xgs))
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


def empty_net_rate(games):
    """Goals per unblocked shot at an empty net, across the league."""
    k = [p[2] == "g" for g in games.values() for p in g["P"] if p[2] != "p" and not p[5]]
    return sum(k) / max(len(k), 1)


def expected_points(games, faced, ratings, shoot):
    """{team: {"xpts", "xgd", "gp"}}. Every shot a goalie faced in a game carries that game's average xG, plus what its
    shooter scores above expected per shot and less what the goalie saves above average (both 3-year ratings).

    Checked on 2026-27, where every shot's own xG is known: the game average gives the same xPoints % (correlation
    0.999, no team more than one place apart), and so does the flat empty-net rate (0.999, at most two places).
    Over random halves of that season, xPoints % predicted points % in the other half best with shooters and
    empty-net shots both in (r = 0.55, against 0.52 with neither and 0.40 for points % itself)."""
    by_game = defaultdict(lambda: {"h": [], "a": []})
    for (gid, goalie), f in faced.items():
        x = f["xg"] / f["n"] - ratings.get(goalie, 0.0)
        by_game[gid]["a" if f["side"] == "h" else "h"] += [
            (per, min(max(x + shoot.get(who, 0.0), 0.001), 0.95)) for per, _, who in f["rows"]]
    empty = empty_net_rate(games)
    for gid, g in games.items():
        for p in g["P"]:
            if p[2] != "p" and not p[5]:
                by_game[gid]["h" if p[4] else "a"].append((p[0], empty))
    rows, extra = [], 0
    for gid, s in by_game.items():
        g = games[gid]
        reg = [[x for per, x in s[k] if per <= 3] for k in "ha"]
        rows.append((g["h"], g["a"], regulation_odds(*reg), sum(x for _, x in s["h"]) - sum(x for _, x in s["a"])))
        extra += g["end"] != "REG"
    scale = extra / max(sum(r[2][1] for r in rows), 1e-9)
    out = defaultdict(lambda: {"xpts": 0.0, "xgd": 0.0, "gp": 0})
    for h, a, odds, xgd in rows:
        ph, pa = game_points(odds, scale)
        for team, pts, d in ((h, ph, xgd), (a, pa, -xgd)):
            out[team]["xpts"] += float(pts)
            out[team]["xgd"] += d
            out[team]["gp"] += 1
    return dict(out)


def xg_share(site, y):
    """{team: its share of the expected goals at 5v5}, summed over its games in the On/Off page's files. Skaters' own
    on-ice numbers can't give this: a traded player brings his old team's shots with him."""
    out = {}
    for f in sorted((Path(site) / "game_cards" / "onoff").glob(f"{y}_[A-Z][A-Z][A-Z].json")):
        d = json.loads(f.read_text())
        i, j = d["game_cols"].index("xgf"), d["game_cols"].index("xga")
        xgf, xga = sum(g[i] for g in d["games"]), sum(g[j] for g in d["games"])
        if xgf + xga > 0:
            out[d["team"]] = round(xgf / (xgf + xga), 4)
    return out


# ════════════════════════════════════════════════════════════
# THE TEN TEAM NUMBERS
# ════════════════════════════════════════════════════════════
# key: (value from a team's totals, higher is better, decimals)
STATS = {
    "gf_pg": (lambda t: t["gf"] / t["gp"], True, 3),
    "ga_pg": (lambda t: t["ga"] / t["gp"], False, 3),
    "xgf_pg": (lambda t: t["xgf"] / t["gp"], True, 3),
    "xga_pg": (lambda t: t["xga"] / t["gp"], False, 3),
    "pen_pg": (lambda t: (t["drawn"] - t["taken"]) / t["gp"], True, 3),
    "pp60": (lambda t: t["ppg"] / t["pps"] * 3600, True, 3),
    "xpp60": (lambda t: t["ppx"] / t["pps"] * 3600, True, 3),
    "pk60": (lambda t: t["pkg"] / t["pks"] * 3600, False, 3),
    "xpk60": (lambda t: t["pkx"] / t["pks"] * 3600, False, 3),
    "gsax": (lambda t: t["gsax"], True, 2),
}


def team_stats(games, faced, ratings, shoot):
    """{stat: {team: [value, rank]}}. shoot: {player id: goals above expected per shot}, his 3-year rating."""
    T = defaultdict(lambda: defaultdict(float))
    empty = empty_net_rate(games)
    for g in games.values():
        T[g["h"]]["gp"] += 1
        T[g["a"]]["gp"] += 1
        for per, t, kind, code, is_home, goalie, shooter, pen, minutes in g["P"]:
            me, them = (g["h"], g["a"]) if is_home else (g["a"], g["h"])
            if kind != "p" and not goalie:
                T[me]["xgf"] += empty
                T[them]["xga"] += empty
            if kind == "g":
                T[me]["gf"] += 1
                T[them]["ga"] += 1
                if _short(code, is_home):
                    T[me]["ppg"] += 1
                    T[them]["pkg"] += 1
            elif kind == "p" and pen in ("MIN", "MAJ", "BEN"):  # a double minor counts two
                n = 2 if pen == "MIN" and (minutes or 2) >= 4 else 1
                T[me]["taken"] += n
                T[them]["drawn"] += n
        for code, sec in g["T"].items():
            for home in (True, False):
                if _short(code, home):
                    me, them = (g["h"], g["a"]) if home else (g["a"], g["h"])
                    T[me]["pps"] += sec
                    T[them]["pks"] += sec
    for (gid, goalie), f in faced.items():
        g = games[gid]
        me, them = (g["h"], g["a"]) if f["side"] == "h" else (g["a"], g["h"])       # his team, the shooters
        T[me]["xga"] += f["xg"]
        T[them]["xgf"] += f["xg"]
        T[me]["gsax"] += f["xg"] - f["goals"]
        if f["npk"]:
            T[me]["pkx"] += max(f["pkxg"] - ratings.get(goalie, 0.0) * f["npk"], 0.001 * f["npk"])
            T[them]["ppx"] += max(f["pkxg"] + sum(shoot.get(s, 0.0) for _, pp, s in f["rows"] if pp), 0.001 * f["npk"])
    out = {}
    for key, (fn, high, dec) in STATS.items():
        v = {t: round(float(fn(x)), dec) for t, x in T.items()}
        r = _ranks(v if high else {t: -x for t, x in v.items()})
        out[key] = {t: [v[t], r[t]] for t in sorted(v)}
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

    Strength is the team's goal difference a game (shootouts left out), averaged with its expected goal
    difference (adjusted for shooters and goalies), pulled toward average. Every simulated season also draws how wrong that is."""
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


def playoff_teams(y):
    """The 16 teams in the first round after season y (the qualifiers of 2020 are not the first round)."""
    s = _get(f"playoff-bracket/{y + 1}")["series"]
    teams = {x[k]["abbrev"] for x in s if x.get("playoffRound") == 1 for k in ("topSeedTeam", "bottomSeedTeam")}
    if len(teams) != 16:
        raise RuntimeError(f"{len(teams)} playoff teams found for {y}")
    return teams


# ════════════════════════════════════════════════════════════
def _ranks(v):
    return {t: 1 + int(sum(o > x + 1e-9 for o in v.values())) for t, x in v.items()}


def build(site, y, cache_dirs, games=None):
    """The json-ready file for season y. games: {id: compact game}, when the caller already has them."""
    site = Path(site)
    now = _get("standings/now")["standings"]
    current = now[0]["seasonId"] // 10_000 == y
    if current:
        table = now
    else:
        end = next(s["standingsEnd"] for s in _get("standings-season")["seasons"] if s["id"] == y * 10_000 + y + 1)
        table = _get(f"standings/{end}")["standings"]
    logs = goalie_games(site, y)
    if games is None:
        games = play_by_play(sorted({gid for gid, _ in logs}), cache_dirs)
    goalies = {r["player_id"]: r for r in _table(site / f"goalies_{y}.json")}
    ratings = {i: r["adj100_3y"] / 100 for i, r in goalies.items() if r["adj100_3y"] is not None}
    shoot = {r["player_id"]: r["shoot_3y"] or 0.0 for r in _table(site / f"skaters_{y}.json")}
    faced = shots_faced(games, logs, goalies)
    xp = expected_points(games, faced, ratings, shoot)

    names = [x["teamAbbrev"]["default"] for x in table]
    if current:
        odds, left = playoff_odds(table, schedule(names, y), xp)
    else:
        into, left = playoff_teams(y), 0
        odds = {t: float(t in into) for t in names}
    pct = {x["teamAbbrev"]["default"]: x["points"] / max(2 * x["gamesPlayed"], 1) for x in table}
    xpct = {t: v["xpts"] / (2 * v["gp"]) for t, v in xp.items()}
    pr, xr = _ranks(pct), _ranks(xpct)
    share = xg_share(site, y)
    teams = {}
    for x in table:
        t = x["teamAbbrev"]["default"]
        teams[t] = {
            "gp": x["gamesPlayed"], "record": [x["wins"], x["losses"], x["otLosses"], x["points"]],
            "pts_pct": round(pct[t], 4), "pts_rank": pr[t],
            "xpts": round(xp[t]["xpts"], 1) if t in xp else None, "xgp": xp[t]["gp"] if t in xp else 0,
            "xpts_pct": round(xpct[t], 4) if t in xpct else None, "xpts_rank": xr.get(t),
            "xgf_pct_5v5": share.get(t),
            "division": DIVISION.get(x["divisionName"], x["divisionName"]), "div_place": x["divisionSequence"],
            "div_size": sum(o["divisionAbbrev"] == x["divisionAbbrev"] for o in table),
            "playoff": round(odds[t], 4), "clinch": x.get("clinchIndicator") if current else None,
        }
    return {"season": y, "final": left == 0, "date": table[0]["date"], "games_left": left,
            "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "stats": team_stats(games, faced, ratings, shoot), "teams": teams}


def write(site, cache_dirs, seasons=None, log=print):
    """Build the files that need it (or `seasons`). One season failing leaves its old file up and the rest go on."""
    site = Path(site)
    have = [s["season"] for s in json.loads((site / "meta.json").read_text())["seasons"]]

    def settled(y):
        f = site / f"team_{y}.json"
        return y != max(have) and f.exists() and json.loads(f.read_text()).get("final")
    done = []
    for y in seasons or [y for y in have if not settled(y)]:
        try:
            tmp = site / f"team_{y}.json.tmp"
            tmp.write_text(json.dumps(build(site, y, cache_dirs), separators=(",", ":")))
            tmp.replace(site / f"team_{y}.json")
            done.append(y)
        except Exception as e:                                  # noqa: BLE001
            log(f"WARNING team_{y}.json not rebuilt ({type(e).__name__}: {e}); the last one stays up")
    log(f"team pages: wrote {', '.join(map(str, done)) or 'nothing'}")
    return done


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="/var/lib/pte-nhl")
    ap.add_argument("--site", default="public/nhl")
    ap.add_argument("--season", type=int)
    ap.add_argument("--all", action="store_true", help="rebuild every season")
    a = ap.parse_args()
    every = [s["season"] for s in json.loads((Path(a.site) / "meta.json").read_text())["seasons"]]
    write(a.site, caches(a.data_dir), [a.season] if a.season else every if a.all else None)


def caches(data_dir):
    """The two folders of play-by-play the droplet already keeps."""
    return [Path(data_dir) / "nhl_cache", Path(data_dir) / "game_cards" / "nhl_cache"]


if __name__ == "__main__":
    main()
