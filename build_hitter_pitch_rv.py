"""Hitter run value by pitch group (fastball / breaking / offspeed), for the Dead Red, Spin Savant and Changeup Crusher
badges (src/badges).

    python3 build_hitter_pitch_rv.py                       # 2023-2026 into public/
    python3 build_hitter_pitch_rv.py --seasons 2026        # one season

Source: Baseball Savant's pitch-arsenal-stats leaderboard for batters (run value by pitch type, from the batter's side:
positive = good for the hitter). Pitch types are summed into groups; rates are weighted by pitches (whiff%) or PA (wOBA,
xwOBA). Writes public/hitter_pitch_rv_<season>.json: {season, players: {mlbam id: {fb | bb | os: {rv, rv100, pitches,
pa, woba, xwoba, whiff}}}}. Percentiles are computed on the page.
"""
import argparse
import csv
import io
import json
import os

import requests

URL = "https://baseballsavant.mlb.com/leaderboard/pitch-arsenal-stats"
GROUPS = {"fb": {"FF", "SI", "FC"}, "bb": {"SL", "ST", "CU", "KC", "SV", "CS"}, "os": {"CH", "FS", "FO", "SC", "KN"}}
UA = {"User-Agent": "ptet-pipeline/1.0"}


def num(v):
    try:
        return float(str(v).replace(",", ""))
    except (TypeError, ValueError):
        return None


def fetch(season):
    r = requests.get(URL, params={"type": "batter", "pitchType": "", "year": season, "team": "", "min": 1, "csv": "true"},
                     headers=UA, timeout=120)
    r.raise_for_status()
    return list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))


def build(rows):
    acc = {}
    for r in rows:
        pid, pt = r.get("player_id"), (r.get("pitch_type") or "").strip()
        grp = next((g for g, types in GROUPS.items() if pt in types), None)
        if not pid or not grp:
            continue
        p, pa, rv = num(r.get("pitches")) or 0, num(r.get("pa")) or 0, num(r.get("run_value"))
        a = acc.setdefault(pid, {}).setdefault(grp, {"rv": 0.0, "pitches": 0.0, "pa": 0.0, "_w": [0.0, 0.0], "_x": [0.0, 0.0], "_wh": [0.0, 0.0]})
        if rv is not None:
            a["rv"] += rv
        a["pitches"] += p
        a["pa"] += pa
        for key, col, w in (("_w", "woba", pa), ("_x", "est_woba", pa), ("_wh", "whiff_percent", p)):
            v = num(r.get(col))
            if v is not None and w:
                a[key][0] += v * w
                a[key][1] += w
    out = {}
    for pid, groups in acc.items():
        o = {}
        for g, a in groups.items():
            o[g] = {"rv": round(a["rv"], 1), "rv100": round(100 * a["rv"] / a["pitches"], 2) if a["pitches"] else None,
                    "pitches": int(a["pitches"]), "pa": int(a["pa"]),
                    "woba": round(a["_w"][0] / a["_w"][1], 3) if a["_w"][1] else None,
                    "xwoba": round(a["_x"][0] / a["_x"][1], 3) if a["_x"][1] else None,
                    "whiff": round(a["_wh"][0] / a["_wh"][1], 1) if a["_wh"][1] else None}
        out[str(int(float(pid)))] = o
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seasons", nargs="*", type=int, default=[2023, 2024, 2025, 2026])
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "public"))
    a = ap.parse_args()
    for s in a.seasons:
        rows = fetch(s)
        players = build(rows)
        f = os.path.join(a.out, f"hitter_pitch_rv_{s}.json")
        with open(f, "w") as fh:
            json.dump({"season": s, "source": "Baseball Savant pitch-arsenal-stats (batters)", "players": players}, fh, separators=(",", ":"))
        print(f"{s}: {len(rows):,} batter-pitch rows -> {len(players):,} hitters, wrote {f}")


if __name__ == "__main__":
    main()
