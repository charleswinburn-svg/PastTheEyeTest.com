"""Each season's NHL rookies, for the leaderboards' "Rookies" filter (public/nhl/rookies.json).

The NHL's rule (the Calder Trophy's): under 26 on September 15 of the season, no more than 25
regular-season games in any one earlier season, and not 6 or more in each of two earlier seasons.

Everything it needs is already here: games played from the published season files, which start in
2019-20, birth dates from players.csv, and games_before_2019.json for the seasons before those
(regular-season games from the NHL's player pages, for players young enough for it to matter).
"""
import json
from pathlib import Path

BEFORE = Path(__file__).parent / "games_before_2019.json"


def rookies(files, births):
    """{season: sorted player ids}. `files`: the season files (skaters and goalies), any order.
    `births`: player id -> "YYYY-MM-DD"."""
    games = {int(p): {int(y): n for y, n in by.items()} for p, by in json.loads(BEFORE.read_text()).items()}
    played = {}
    for f in files:
        pid, gp = f["columns"].index("player_id"), f["columns"].index("gp" if f["kind"] == "skaters" else "games")
        for row in f["rows"]:
            if row[gp]:
                games.setdefault(row[pid], {})[f["season"]] = row[gp]
                played.setdefault(f["season"], set()).add(row[pid])

    def rookie(p, y):
        born = births.get(p)
        if not isinstance(born, str) or born <= f"{y - 26}-09-15":
            return False
        before = [n for s, n in games[p].items() if s < y]
        return max(before, default=0) <= 25 and sum(n >= 6 for n in before) < 2

    return {str(y): sorted(p for p in ids if rookie(p, y)) for y, ids in sorted(played.items())}
