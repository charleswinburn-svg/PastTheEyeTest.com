"""Build src/baseball/currentTeams.json: MLBAM id -> the MLB team the player is on now.

Why: each season's data file carries the team a player finished that season with, so a
player who changed teams afterwards (a trade, a free-agent signing) kept his old team's
logo and colors on the projection and latest-season cards. The site uses this map there.

Source: the MLB Stats API's roster of MLB players for this year and next (next year's
list, once it exists, wins), whose currentTeam is kept up to date through the offseason.
Minor leaguers are recorded by their parent organization.

Usage: python3 build_current_teams.py [--out src/baseball/currentTeams.json]
"""
import argparse
import datetime as dt
import json
import sys

import requests

API = "https://statsapi.mlb.com/api/v1/sports/1/players"
MLB_TEAM_IDS = {108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 133,
                134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 158}


def roster(season):
    r = requests.get(API, params={"season": season,
                                  "fields": "people,id,currentTeam,id,parentOrgId"}, timeout=60)
    r.raise_for_status()
    out = {}
    for p in r.json().get("people", []):
        ct = p.get("currentTeam") or {}
        tid = ct.get("parentOrgId") or ct.get("id")
        if tid in MLB_TEAM_IDS:
            out[str(p["id"])] = tid
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="src/baseball/currentTeams.json")
    a = ap.parse_args()
    year = dt.date.today().year
    teams = {}
    for season in (year, year + 1):
        try:
            got = roster(season)
        except Exception as e:  # keep whatever we have; the next run tries again
            print(f"{season}: {e}", file=sys.stderr)
            continue
        print(f"{season}: {len(got)} players")
        teams.update(got)
    if len(teams) < 500:
        sys.exit(f"only {len(teams)} players found; keeping the old file")
    with open(a.out, "w") as f:
        json.dump({"asOf": dt.date.today().isoformat(), "t": dict(sorted(teams.items(), key=lambda kv: int(kv[0])))},
                  f, separators=(",", ":"))
    print(f"wrote {a.out}: {len(teams)} players")


if __name__ == "__main__":
    main()
