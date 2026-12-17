"""A season of game cards at once: its own baselines, and the "better than" pool in goals above replacement.

    NHL_DATA=~/nhl python -m nhl_live.season 2026            # this season so far (run again as it goes on)
    NHL_DATA=~/nhl python -m nhl_live.season 2025 --check    # a full season, compared with season GAR

What it does, as the game-score notebook does for past seasons (section 4), on the games the NHL API has:
  1. reads every finished regular-season game (play-by-play and shift chart, cached in NHL_DATA/nhl_cache);
  2. the league rates for that season (`season_rates`) and the centering that makes every piece add to zero among
     forwards, among defencemen and among goalies over the season (`centering`), saved to
     NHL_DATA/live/season_rates.json and used for that season's live games from then on;
  3. every player's game in goals above replacement, saved to NHL_DATA/live/game_scores.parquet (the pool the card's
     "better than" percentiles come from; other seasons already in it are kept), with the game's score and the
     player's goals, shots, saves and 5v5 xG share, so past seasons' game logs read like the cards
     (nhl_live.game_logs);
  4. every skater's 5v5 on/off, game by game, saved to NHL_DATA/live/onoff.parquet (nhl_live.onoff).

Run it once for each past season the site shows (they are cached and kept), then `python -m nhl_live.game_logs` and
`python -m nhl_live.onoff` to write the site's files.
"""
import argparse
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

from . import onoff
from .live import Live
from .shifts import complete_shifts, final_pbp

REPO = Path(__file__).resolve().parent.parent


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def _prefetch(L, ids, workers=6):
    """Play-by-play and complete shift charts for every finished game, in parallel (cached on disk; games not yet
    finished, or whose shift chart is still missing a period, are left out and tried again on the next run)."""
    ns = L.ns
    def one(gid):
        try:
            pbp = final_pbp(ns, gid)
            return gid if pbp and complete_shifts(ns, gid, pbp) else None
        except Exception:
            return None
    with ThreadPoolExecutor(workers) as ex:
        got = list(ex.map(one, ids))
    return [g for g in got if g]


def _prefetch_hands(L, pbps, workers=6):
    """Shooting hand for every skater on the rosters, in parallel, into the notebook's players.json cache."""
    ns = L.ns
    path = ns["CACHE_DIR"] / "players.json"
    known = json.loads(path.read_text()) if path.exists() else {}
    todo = sorted({int(p["playerId"]) for pbp in pbps for p in pbp.get("rosterSpots", [])} - {int(k) for k in known})
    def one(pid):
        try:
            d = ns["get_json"](f"{ns['BASE']}/player/{pid}/landing", pause=0.1)
            return str(pid), (d or {}).get("shootsCatches")
        except Exception:
            return None
    with ThreadPoolExecutor(workers) as ex:
        for r in ex.map(one, todo):
            if r:
                known[r[0]] = r[1]
    path.write_text(json.dumps(known))
    log(f"shooting hand: {len(todo)} new players looked up")


INFO_COLS = ["home", "gf", "ga", "last_period", "goals", "sog", "saves", "shots_against", "gsax", "xgf_pct"]


def game_info(pbp, shots, rows):
    """Per player in one game: the game's score from his team's side, his goals and shots on goal, a goalie's saves,
    shots against and goals saved above expected, and a skater's 5v5 xG share (as the game card shows them)."""
    home, away = pbp["homeTeam"]["abbrev"], pbp["awayTeam"]["abbrev"]
    score = {home: pbp["homeTeam"].get("score"), away: pbp["awayTeam"].get("score")}
    last = (pbp.get("gameOutcome") or {}).get("lastPeriodType")
    s = shots[shots.period.astype(int) <= 4] if len(shots) else shots      # period 5 is the shootout
    goals = s[s.is_goal == 1].groupby("shooter_id").size()
    sog = s[s.event.isin(onoff.ON_GOAL)].groupby("shooter_id").size()
    faced = s[s.event.isin(onoff.ON_GOAL) & s.goalie_id.notna() & (s.empty_net_against != 1)]
    out = []
    team_of = {int(p["playerId"]): (home if p["teamId"] == pbp["homeTeam"]["id"] else away) for p in pbp.get("rosterSpots", [])}
    for pid, t in team_of.items():
        o = away if t == home else home
        mine = faced[faced.goalie_id == pid]
        row = {"game_id": int(pbp["id"]), "player_id": pid, "home": int(t == home), "gf": score[t], "ga": score[o],
               "last_period": last, "goals": int(goals.get(pid, 0)), "sog": int(sog.get(pid, 0)),
               "saves": None, "shots_against": None, "gsax": None, "xgf_pct": None}
        if len(mine):
            ga = int((mine.is_goal == 1).sum())
            row.update(saves=len(mine) - ga, shots_against=len(mine),
                       gsax=float(s[(s.goalie_id == pid) & s.xg_flurry.notna() & (s.empty_net_against != 1)].xg_flurry.sum()) - ga)
        p = rows["players"].get(str(pid))
        if p:
            c = dict(zip(onoff.KEYS, p[1]))
            if c["xgf"] + c["xga"] > 0:
                row["xgf_pct"] = 100 * c["xgf"] / (c["xgf"] + c["xga"])
        out.append(row)
    return pd.DataFrame(out)


def season_ids(L, season, last=None):
    """Regular-season game IDs up to today's games (the IDs follow the schedule), or the whole season once it is over:
    games not yet played are not asked about on every run."""
    n = 1312 + 50
    ids = [int(f"{season}02{k:04d}") for k in range(1, n + 1)]
    import datetime as dt
    try:
        today = [g["game_id"] for g in L.schedule(str(dt.date.today()))
                 if str(g["game_id"]).startswith(f"{season}02")]
    except Exception:
        today = []
    if today:
        ids = [i for i in ids if i <= max(today)]
    return ids if last is None else ids[:last]


def build(L, season, limit=None, workers=6):
    ns = L.ns
    t0 = time.time()
    ids = season_ids(L, season, limit)
    done = _prefetch(L, ids, workers)
    log(f"{season}: {len(done)} finished games with shift charts ({time.time() - t0:.0f}s)")
    pbps = {g: ns["fetch_pbp"](g) for g in done}
    _prefetch_hands(L, pbps.values(), workers)

    # 1. parse every game: the notebook's own tables, with the live xG model
    ST, SH, EV, TOI, ON, INFO = [], [], [], [], [], []
    for k, g in enumerate(done, 1):
        try:
            shots, events, toi, stints = ns["parse_finished"](pbps[g], complete_shifts(ns, g, pbps[g]))
            shots = ns["live_xg"](shots)
            ST.append(ns["attach_xg"](stints, shots)); SH.append(shots); EV.append(events); TOI.append(toi)
            pbp = pbps[g]
            home, away = pbp["homeTeam"]["abbrev"], pbp["awayTeam"]["abbrev"]
            rows = onoff.game_rows(shots, toi)
            names = {int(r.player_id): (r.player, r.pos) for r in toi.itertuples(index=False)}
            ON += onoff.frame(season, g, str(pbp.get("gameDate")), home, away, rows, names)
            INFO.append(game_info(pbp, shots, rows))
        except Exception as e:                                   # a broken feed: skip that game, say so
            log(f"  skipped {g}: {type(e).__name__}: {e}")
        if k % 200 == 0:
            log(f"  parsed {k}/{len(done)}")
    st = pd.concat(ST, ignore_index=True)
    st["stint"] = np.arange(len(st))
    sh, ev, toi = pd.concat(SH, ignore_index=True), pd.concat(EV, ignore_index=True), pd.concat(TOI, ignore_index=True)
    who = toi.drop_duplicates(["game_id", "player_id"]).set_index(["game_id", "player_id"])

    # 2. the season's baselines, then its centering (notebook section 4)
    rates = ns["season_rates"](st, sh, ev)
    known = ns["LIVE_RATINGS"][ns["LIVE_RATINGS"].season <= season].sort_values("season").groupby("player_id").last()
    ctx = pd.DataFrame({"off": known.off_3y, "def": known.def_3y, "pp": known.get("pp_off_3y", 0.0),
                        "pk": known.get("pk_def_3y", 0.0)}).fillna(0.0)
    pos = toi.drop_duplicates("player_id").set_index("player_id").pos
    sk, gk = ns["components"](st, sh, ev, ctx, rates, pos=pos)
    rates["center"] = ns["centering"](sk, gk)
    sk, gk = ns["center"](sk, gk, rates["center"])
    f = L.data / "live" / "season_rates.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    allr = json.loads(f.read_text()) if f.exists() else {}
    allr[str(season)] = rates
    f.write_text(json.dumps(allr, indent=1))

    # 3. every player-game in goals above replacement
    sk, gk = ns["apply_weights"](sk, gk, L.W)
    T = pd.concat([sk.assign(kind="skater"), gk.assign(kind="goalie")], ignore_index=True)
    idx = pd.MultiIndex.from_frame(T[["game_id", "player_id"]].astype("int64"))
    T = T[idx.isin(who.index)].reset_index(drop=True)
    idx = pd.MultiIndex.from_frame(T[["game_id", "player_id"]].astype("int64"))
    for c in ("player", "pos", "team", "opponent", "game_date"):
        T[c] = who[c].reindex(idx).values
    T["toi_min"] = who.toi_all.reindex(idx).values / 60
    T = L.M.to_gar(T)
    T["season"] = season
    if INFO:
        T = T.drop(columns=[c for c in INFO_COLS if c in T]).merge(pd.concat(INFO, ignore_index=True),
                                                                   on=["game_id", "player_id"], how="left")
    keep = ["season", "game_id", "game_date", "team", "opponent", "player_id", "player", "pos", "group", "toi_min",
            "toi_5v5", "toi_pp", "toi_pk", "toi_all", "faced", "a1_n", "a2_n", "gaa", "gar"] + \
           [c for c in ("off", "def", "pp", "pk", "shoot", "ast", "pen", "qot", "qoc", "save_5v5", "save_pk", "save_other", "base")] + \
           INFO_COLS
    T = T.reindex(columns=keep)
    p = L.data / "live" / "game_scores.parquet"
    old = pd.read_parquet(p) if p.exists() else pd.DataFrame()
    if len(old):
        old = old[old.season != season]
    pd.concat([old, T], ignore_index=True).to_parquet(p, index=False)
    onoff.save_season(L.data, season, ON)
    log(f"{season}: {T.game_id.nunique()} games, {len(T):,} player-games saved; baselines in {f.name}; "
        f"5v5 on/off in onoff.parquet ({time.time() - t0:.0f}s)")
    L.reload()
    return T


def check(L, season, T=None):
    """A season of game GAR against season GAR, by forwards, defencemen and goalies."""
    if T is None:
        T = pd.read_parquet(L.data / "live" / "game_scores.parquet")
        T = T[T.season == season]
    s, g = L.M.season_gar(season)
    out = {}
    sums = T.groupby(["player_id", "group"]).agg(game=("gar", "sum"), game_gaa=("gaa", "sum"), games=("gar", "size")).reset_index()
    sk = sums[sums.group != "G"].merge(s[["player_id", "player", "team", "gar_card", "gaa_card", "min_all_1y"]],
                                        on="player_id")
    gk = sums[sums.group == "G"].merge(g[["player_id", "player", "team", "gar_1y", "gaa_1y", "shots"]], on="player_id")
    gk = gk.rename(columns={"gar_1y": "gar_card", "gaa_1y": "gaa_card"})
    for name, d in (("forwards", sk[sk.group == "F"]), ("defensemen", sk[sk.group == "D"]), ("goalies", gk)):
        d = d.dropna(subset=["gar_card"])
        slope = np.polyfit(d.gar_card.astype(float), d.game, 1)[0] if len(d) > 2 else np.nan
        out[name] = {"n": len(d), "r": float(np.corrcoef(d.game, d.gar_card.astype(float))[0, 1]), "slope": float(slope),
                     "game_total": float(d.game.sum()), "season_total": float(d.gar_card.astype(float).sum()),
                     "r_gaa": float(np.corrcoef(d.game_gaa, d.gaa_card.astype(float))[0, 1])}
    return out, sk, gk


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("season", type=int)
    ap.add_argument("--limit", type=int, help="only the first N game IDs (a quick test)")
    ap.add_argument("--check", action="store_true", help="compare with season GAR afterwards")
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()
    data = os.environ.get("NHL_DATA", "~/nhl")
    L = Live(data, os.environ.get("NHL_SITE_DIR", REPO / "public" / "nhl"))
    T = build(L, a.season, a.limit, a.workers)
    if a.check:
        out, _, _ = check(L, a.season, T)
        print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
