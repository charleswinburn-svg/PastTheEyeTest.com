"""Build public/rookies_mlb.json: season -> MLBAM ids of that season's rookies.

The leaderboards' "Rookies" filter reads it. Two sources:

- Real seasons: MLB's own rookie list (Stats API, playerPool=ROOKIES).
- The projection season ("2027P"): MLB has no list before a season is played, so the rule is applied
  to every projected player. He is still a rookie unless, in all earlier seasons together, he passed
  130 at-bats, 50 innings, or 45 days on an active roster (injured-list time doesn't count; the dated
  active rosters leave it out). Checked on 2026: every one of the 93 players who debuted in 2025 and
  was under the AB and IP limits came out the way MLB's list has him.

Usage: python3 build_rookies.py [--projection]
  The projection list takes thousands of roster requests (a few minutes) and can't change once the
  season before it is over, so it is built only when missing, or with --projection (use that after
  projecting new players).
"""
import argparse
import datetime as dt
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from requests.adapters import HTTPAdapter

API = "https://statsapi.mlb.com/api/v1/"
PUBLIC = Path(__file__).parent / "public"
OUT = PUBLIC / "rookies_mlb.json"
FIRST_SEASON = 2023
MAX_AB, MAX_IP, MAX_DAYS = 130, 50, 45

S = requests.Session()
S.mount("https://", HTTPAdapter(pool_maxsize=10))


def get(path, **params):
    for attempt in range(4):
        try:
            r = S.get(API + path, params=params, timeout=60)
            r.raise_for_status()
            return r.json()
        except requests.RequestException:
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def official(season):
    ids = set()
    for group in ("hitting", "pitching"):
        d = get("stats", stats="season", group=group, season=season, sportId=1, gameType="R",
                playerPool="ROOKIES", limit=5000)
        ids |= {s["player"]["id"] for st in d.get("stats", []) for s in st.get("splits", [])}
    return ids


def innings(ip):
    whole, _, outs = str(ip).partition(".")
    return int(whole) + int(outs or 0) / 3


def career(p, before):
    """(at-bats, innings) in the majors before `before`. A player traded mid-season has a row per team
    plus a combined row with no team; only the combined one counts."""
    ab = ip = 0
    for st in p.get("stats", []):
        seasons = {}
        for s in st.get("splits", []):
            if int(s["season"]) < before and s.get("sport", {}).get("id", 1) == 1:
                seasons.setdefault(s["season"], []).append(s)
        for rows in seasons.values():
            for s in [r for r in rows if "team" not in r] or rows:
                if st["group"]["displayName"] == "hitting":
                    ab += s["stat"].get("atBats", 0)
                else:
                    ip += innings(s["stat"].get("inningsPitched", 0))
    return ab, ip


def eligible(ids, season):
    """The players in `ids` who will still be rookies in `season`."""
    ids, people = sorted(ids), []
    for i in range(0, len(ids), 50):
        people += get("people", personIds=",".join(map(str, ids[i:i + 50])),
                      hydrate="rosterEntries,stats(type=yearByYear,group=[hitting,pitching],sportId=1)")["people"]
    under = []
    for p in people:
        ab, ip = career(p, season)
        if ab <= MAX_AB and ip <= MAX_IP + 1e-6:
            under.append(p)

    # Every (team, day) one of them may have been on the active roster.
    teams = {t["id"] for t in get("teams", sportId=1, season=season - 1)["teams"]}
    dates = {}
    wanted = set()
    for p in under:
        debut = int(p["mlbDebutDate"][:4]) if p.get("mlbDebutDate") else season
        for e in p.get("rosterEntries", []):
            if e.get("team", {}).get("id") not in teams or not e.get("startDate"):
                continue
            start = dt.date.fromisoformat(e["startDate"])
            end = dt.date.fromisoformat(e["endDate"]) if e.get("endDate") else dt.date(season, 1, 1)
            for y in range(max(debut, start.year), min(season - 1, end.year) + 1):
                if y not in dates:
                    s = get("seasons", sportId=1, season=y)["seasons"][0]
                    dates[y] = [dt.date.fromisoformat(s[k]) for k in ("regularSeasonStartDate", "regularSeasonEndDate")]
                day, last = max(start, dates[y][0]), min(end, dates[y][1])
                while day <= last:
                    wanted.add((e["team"]["id"], day))
                    day += dt.timedelta(1)

    def active(key):
        d = get(f"teams/{key[0]}/roster", rosterType="active", date=str(key[1]), fields="roster,person,id")
        return key[1], [x["person"]["id"] for x in d.get("roster", [])]

    print(f"{season}: {len(under)} of {len(people)} under the AB and IP limits; reading {len(wanted)} daily rosters")
    days = {}
    with ThreadPoolExecutor(8) as pool:
        for day, roster in pool.map(active, sorted(wanted)):
            for pid in roster:
                days.setdefault(pid, set()).add(day)
    return {p["id"] for p in under if len(days.get(p["id"], ())) <= MAX_DAYS}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--projection", action="store_true", help="rebuild the projection season's list too")
    a = ap.parse_args()
    out = json.loads(OUT.read_text()) if OUT.exists() else {}
    failed = False

    for y in range(FIRST_SEASON, dt.date.today().year + 1):
        try:
            ids = official(y)
        except requests.RequestException as e:          # keep what we have; the next run tries again
            print(f"{y}: {e}", file=sys.stderr)
            failed = True
            continue
        if ids:                                          # none yet before the season starts
            out[str(y)] = sorted(ids)
            print(f"{y}: {len(ids)} rookies")

    for f in sorted(PUBLIC.glob("baseball_data_*P.json")):
        key = re.fullmatch(r"baseball_data_(\d{4}P)\.json", f.name)[1]
        if key in out and not a.projection:
            continue
        d = json.loads(f.read_text())
        ids = {p["player_id"] for side in ("hitters", "pitchers") for p in d[side] if p.get("player_id")}
        try:
            out[key] = sorted(eligible(ids, int(key[:4])))
            print(f"{key}: {len(out[key])} still rookies")
        except requests.RequestException as e:
            print(f"{key}: {e}", file=sys.stderr)
            failed = True

    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"wrote {OUT}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
