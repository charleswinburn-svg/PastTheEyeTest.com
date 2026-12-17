"""5v5 on/off for every skater, game by game, for the site's NHL On/Off page (src/hockey/onoff/).

Each game gives, for each team, its 5v5 totals and each skater's 5v5 totals with him on the ice. The same counts for
both, in KEYS order:

    toi  seconds at 5v5 (5 skaters and a goalie a side; a team's is its skaters' 5v5 time over 5)
    xgf  xga  expected goals for and against (the game card's xG, flurry-adjusted)
    gf   ga   goals
    cf   ca   shot attempts (Corsi: on goal, missed, blocked and goals)
    ff   fa   unblocked shot attempts (Fenwick), the shots xG is measured on
    sf   sa   shots on goal (goals included)
    hdf  hda  high-danger chances: shots worth more than 0.15 xG

The page works out the rest: off-ice is the team's totals less his (in every team game, the ones he missed included),
shares, per-60 rates, shooting and save percentages and xG per unblocked shot.

Where the games come from:
  * past seasons: nhl_live.season parses every game of a season and saves these rows to NHL_DATA/live/onoff.parquet;
  * games since: each game card carries them ("onice"), so the page keeps up as cards are published.

Written to public/nhl/game_cards/onoff/ (next to the game logs, so the live watcher commits it with the cards):

    index.json             the seasons with on/off data
    <season>_index.json    every skater that season: name, position, the team file(s) he is in (in the order he
                           played for them), games and 5v5 minutes
    <season>_<TEAM>.json   that team's games (date, opponent, home, its 5v5 totals) and its skaters' games

    NHL_DATA=~/nhl python -m nhl_live.onoff          # rebuild game_cards/onoff from the parquet and the cards

nhl_live.publish.note_days runs it after each day is written.
"""
import argparse
import json
import os
from collections import defaultdict
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parent.parent
KEYS = ["toi", "xgf", "xga", "gf", "ga", "cf", "ca", "ff", "fa", "sf", "sa", "hdf", "hda"]
HIGH_DANGER = 0.15
ATTEMPTS = ("shot-on-goal", "missed-shot", "blocked-shot", "goal")
ON_GOAL = ("shot-on-goal", "goal")


def _ids(v):
    return [int(x) for x in (v.split("|") if isinstance(v, str) else []) if x.strip().isdigit()]


def _blank():
    return dict.fromkeys(KEYS, 0.0)


def game_rows(shots, skaters):
    """One game's 5v5 totals: {"teams": {abbr: totals}, "players": {player_id: [abbr, totals]}}.

    shots: the notebook's shot table for the game, with the live xG (every attempt, its strength from the shooting
    team's side and who was on the ice). skaters: one row per player with player_id, team, toi_5v5 (seconds) and pos
    or group (goalies are left out)."""
    teams, players = {}, {}
    sk = skaters[~skaters.get("group", skaters.get("pos")).astype(str).eq("G")]
    for r in sk.itertuples(index=False):
        t = str(r.team)
        teams.setdefault(t, _blank())
        toi = float(r.toi_5v5 or 0)
        if toi <= 0:
            continue
        p = players.setdefault(int(r.player_id), [t, _blank()])
        p[1]["toi"] += toi
        teams[t]["toi"] += toi / 5
    s = shots[(shots.strength == "5v5") & shots.event.isin(ATTEMPTS)] if len(shots) else shots
    for r in s.itertuples(index=False):
        team = str(r.team)
        opp = next((t for t in teams if t != team), None)
        xg = float(r.xg_flurry) if pd.notna(r.xg_flurry) else 0.0
        add = {"c": 1, "f": int(r.event != "blocked-shot"), "s": int(r.event in ON_GOAL), "g": int(r.is_goal == 1),
               "xg": xg, "hd": int(xg > HIGH_DANGER)}
        for side, ids, tm in (("f", _ids(r.on_ice_for), team), ("a", _ids(r.on_ice_against), opp)):
            tot = [teams.setdefault(tm, _blank())] if tm else []
            tot += [players[i][1] for i in ids if i in players]
            for c in tot:
                c["c" + side] += add["c"]; c["f" + side] += add["f"]; c["s" + side] += add["s"]
                c["g" + side] += add["g"]; c["xg" + side] += add["xg"]; c["hd" + side] += add["hd"]
    rnd = lambda c: [round(c[k], 3) if k.startswith("xg") else int(round(c[k])) for k in KEYS]
    return {"teams": {t: rnd(c) for t, c in teams.items()}, "players": {str(i): [t, rnd(c)] for i, (t, c) in players.items()}}


def frame(season, game_id, date, home, away, rows, names=None):
    """Rows for the parquet: one per team (player_id 0) and one per skater."""
    out = []
    for t, c in rows["teams"].items():
        out.append({"season": season, "game_id": game_id, "date": date, "team": t, "opp": away if t == home else home,
                    "home": int(t == home), "player_id": 0, "player": None, "pos": None, **dict(zip(KEYS, c))})
    for pid, (t, c) in rows["players"].items():
        nm = (names or {}).get(int(pid), (None, None))
        out.append({"season": season, "game_id": game_id, "date": date, "team": t, "opp": away if t == home else home,
                    "home": int(t == home), "player_id": int(pid), "player": nm[0], "pos": nm[1], **dict(zip(KEYS, c))})
    return out


def save_season(data_dir, season, rows):
    """Replace one season in NHL_DATA/live/onoff.parquet."""
    p = Path(data_dir) / "live" / "onoff.parquet"
    p.parent.mkdir(parents=True, exist_ok=True)
    old = pd.read_parquet(p) if p.exists() else pd.DataFrame()
    if len(old):
        old = old[old.season != season]
    pd.concat([old, pd.DataFrame(rows)], ignore_index=True).to_parquet(p, index=False)


def _from_cards(cards_dir):
    """{season: {game_id: (date, home, away, onice, {pid: (name, pos)})}} from the game cards that carry "onice"."""
    out = defaultdict(dict)
    for f in sorted(Path(cards_dir).glob("[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].json")):
        for g in json.loads(f.read_text()).get("games", []):
            if str(g.get("game_id", ""))[4:6] != "02" or not g.get("final") or not g.get("onice"):
                continue
            names = {p["id"]: (p.get("full"), p.get("pos")) for p in g.get("players", [])}
            out[g["season"]][g["game_id"]] = (g["date"], g["teams"]["home"]["abbr"], g["teams"]["away"]["abbr"],
                                              g["onice"], names)
    return out


def export(site_dir, data_dir=None):
    """Rebuild public/nhl/game_cards/onoff/ from NHL_DATA/live/onoff.parquet and the game cards. Returns the seasons written."""
    site = Path(site_dir)
    out_dir = site / "game_cards" / "onoff"
    out_dir.mkdir(parents=True, exist_ok=True)
    games = defaultdict(dict)        # season -> game_id -> {date, home, away, teams, players, names}
    p = Path(os.path.expanduser(str(data_dir))) / "live" / "onoff.parquet" if data_dir else None
    if p and p.exists():
        d = pd.read_parquet(p)
        for (season, gid), g in d.groupby(["season", "game_id"]):
            hm = g[(g.player_id == 0) & (g.home == 1)]
            aw = g[(g.player_id == 0) & (g.home == 0)]
            if not len(hm) or not len(aw):
                continue
            rec = {"date": str(g.date.iloc[0]), "home": hm.team.iloc[0], "away": aw.team.iloc[0], "teams": {}, "players": {}, "names": {}}
            for r in g.itertuples(index=False):
                vals = [round(float(getattr(r, k)), 3) if k.startswith("xg") else int(getattr(r, k)) for k in KEYS]
                if r.player_id == 0:
                    rec["teams"][r.team] = vals
                else:
                    rec["players"][str(r.player_id)] = [r.team, vals]
                    rec["names"][int(r.player_id)] = (r.player, r.pos)
            games[int(season)][int(gid)] = rec
    for season, gs in _from_cards(site / "game_cards").items():
        for gid, (date, home, away, onice, names) in gs.items():
            games[int(season)].setdefault(int(gid), {"date": date, "home": home, "away": away, **onice, "names": names})

    dump = lambda path, obj: path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))
    names = {}
    pos_of = {}
    for season in games:
        for g in games[season].values():
            for pid, (nm, pos) in g["names"].items():
                if nm: names[pid] = nm
                if pos: pos_of[pid] = pos
    for season, gs in sorted(games.items()):
        order = sorted(gs, key=lambda k: (gs[k]["date"], k))
        team_games = defaultdict(list)                     # team -> [game rows]
        team_index = defaultdict(dict)                     # team -> game_id -> index in its list
        rows = defaultdict(lambda: defaultdict(list))      # team -> pid -> [[index, *totals]]
        for gid in order:
            g = gs[gid]
            for t, tot in g["teams"].items():
                opp = g["away"] if t == g["home"] else g["home"]
                team_index[t][gid] = len(team_games[t])
                team_games[t].append([g["date"], gid, opp, int(t == g["home"]), *tot])
            for pid, (t, tot) in g["players"].items():
                if t in team_index and gid in team_index[t]:
                    rows[t][pid].append([team_index[t][gid], *tot])
        players = defaultdict(list)          # pid -> his teams, in the order he played for them
        gp, toi = defaultdict(int), defaultdict(float)
        for t in rows:
            for pid, r in rows[t].items():
                players[pid].append((team_games[t][r[0][0]][0], t))     # (his first game with them, team)
                gp[pid] += len(r)
                toi[pid] += sum(x[1] for x in r)
        players = {pid: [t for _, t in sorted(ts)] for pid, ts in players.items()}
        updated = gs[order[-1]]["date"]
        keep = {f"{season}_index.json"} | {f"{season}_{t}.json" for t in team_games}
        for old in out_dir.glob(f"{season}_*.json"):
            if old.name not in keep:
                old.unlink()
        for t, tg in team_games.items():           # its own last game, so a team that didn't play keeps its file
            dump(out_dir / f"{season}_{t}.json", {
                "season": season, "team": t, "updated": tg[-1][0], "keys": KEYS,
                "game_cols": ["date", "game", "opp", "home", *KEYS], "games": tg,
                "players": {pid: {"name": names.get(int(pid)), "pos": pos_of.get(int(pid)), "games": r}
                            for pid, r in rows[t].items()}})
        dump(out_dir / f"{season}_index.json", {
            "season": season, "updated": updated,
            "players": {pid: {"name": names.get(int(pid)), "pos": pos_of.get(int(pid)), "teams": ts,
                              "gp": gp[pid], "toi": round(toi[pid] / 60)}
                        for pid, ts in players.items()}})
    dump(out_dir / "index.json", {"seasons": sorted(games), "keys": KEYS, "high_danger": HIGH_DANGER})
    return sorted(games)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", default=str(REPO / "public" / "nhl"), help="the site's NHL folder (default: public/nhl)")
    a = ap.parse_args()
    seasons = export(a.site, os.environ.get("NHL_DATA", "~/nhl"))
    print("on/off written for", ", ".join(map(str, seasons)) or "no seasons")


if __name__ == "__main__":
    main()
