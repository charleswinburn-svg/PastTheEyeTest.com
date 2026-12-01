"""Outfield catch chances and catches by catch-probability star bucket, for the Spectacular Catch badge (src/badges).

    python3 build_of_catch.py                       # 2023-2026 into public/
    python3 build_of_catch.py --seasons 2026        # one season

Source: Baseball Savant's catch-probability leaderboard (players, all outfield positions together, the same totals the
fielding card's 5 / 4 / 3 star catch% use). Writes public/of_catch_<season>.json:
{season, league: {"5": rate, "4": rate, "3": rate}, players: {mlbam id: {"5": [catches, chances], "4": [...], "3": [...]}}}.
The league rate is all catches over all chances in that bucket. Star buckets: 5 = 0-25% catch probability, 4 = 26-50%,
3 = 51-75%.
"""
import argparse
import csv
import io
import json
import os

import requests

URL = "https://baseballsavant.mlb.com/leaderboard/catch_probability"
UA = {"User-Agent": "ptet-pipeline/1.0"}
STARS = ("5", "4", "3")


def num(v):
    try:
        return float(str(v).replace(",", ""))
    except (TypeError, ValueError):
        return None


def fetch(season):
    r = requests.get(URL, params={"type": "player", "min": 1, "year": season, "total": "", "csv": "true"}, headers=UA, timeout=120)
    r.raise_for_status()
    return list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))


def build(rows):
    players, tot = {}, {s: [0.0, 0.0] for s in STARS}
    for r in rows:
        pid = num(r.get("player_id"))
        if pid is None:
            continue
        o = {}
        for s in STARS:
            c, n = num(r.get(f"n_fieldout_{s}stars")) or 0, num(r.get(f"n_opp_{s}stars")) or 0
            o[s] = [int(c), int(n)]
            tot[s][0] += c
            tot[s][1] += n
        players[str(int(pid))] = o
    league = {s: round(c / n, 4) if n else None for s, (c, n) in tot.items()}
    return league, players


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seasons", nargs="*", type=int, default=[2023, 2024, 2025, 2026])
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "public"))
    a = ap.parse_args()
    for s in a.seasons:
        league, players = build(fetch(s))
        f = os.path.join(a.out, f"of_catch_{s}.json")
        with open(f, "w") as fh:
            json.dump({"season": s, "source": "Baseball Savant catch_probability (players)", "league": league, "players": players},
                      fh, separators=(",", ":"))
        print(f"{s}: {len(players):,} outfielders, league catch rate 5-star {league['5']}, 4-star {league['4']}; wrote {f}")


if __name__ == "__main__":
    main()
