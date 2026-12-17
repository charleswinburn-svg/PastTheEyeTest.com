"""One NHL game for the game card: every player's goals above replacement in parts, plus the shots for the game flow.

    L = Live(data_dir, site_dir)          # the game-score models' folder and public/nhl (the season ratings)
    L.schedule("2026-12-06")              # the day's games
    L.game(2026020476)                    # the card's numbers (players once the game is final and its shifts are out)
    L.score(2026020476)                   # the same, with the player rows for the "better than" pool

Scoring is the game-score notebook's own score_game (nhl_live.notebook), with its weights matched to season WAR and
each player's value turned into goals above replacement (nhl_live.gar). Season baselines (league rates and the
centering that makes every piece add to zero) come from NHL_DATA/live/season_rates.json when nhl_live.season has built
them for that season, else from game_score_model.json.
"""
import json
import os
import threading
from types import SimpleNamespace
from pathlib import Path

import numpy as np
import pandas as pd

from . import notebook, onoff
from .gar import SeasonModel, PARTS
from .shifts import complete_shifts

FINAL = ("OFF", "FINAL")
POOL_MIN = {"F": ("toi_min", 5), "D": ("toi_min", 5), "G": ("faced", 10)}    # as the notebook's "better than" pool


def _ids(v):
    """Player IDs from an on-ice list ("8471675|8474578|..."); none when the play-by-play has no list (NaN)."""
    return [int(x) for x in (v.split("|") if isinstance(v, str) else []) if x.strip().isdigit()]


def fmt_toi(sec):
    sec = int(round(float(sec or 0)))
    return f"{sec // 60}:{sec % 60:02d}"


class Live:
    def __init__(self, data_dir, site_dir):
        self.data = Path(os.path.expanduser(str(data_dir)))
        self.site = Path(site_dir)
        self.lock = threading.Lock()
        self.ns = notebook.load(self.data)
        self.M = SeasonModel(self.site)
        self.ns["LIVE_RATINGS"] = self.M.context()
        self.ns["POOL"] = {}                                   # percentiles are worked out here, in GAR
        gs = self.ns["GS_MODEL"]
        self.base_rates = dict(gs["rates"])
        self.W, self.play_w = self.M.card_weights(gs)
        gs["weights"] = self.W
        print(f"game cards: playmaking {self.M.play_value} goals per unit; per assist on the card "
              f"F {self.play_w.get('F', 0):.3f}, D {self.play_w.get('D', 0):.3f}", flush=True)
        self.reload()

    # ---- season baselines and the percentile pool (rebuilt by nhl_live.season)
    def reload(self):
        f = self.data / "live" / "season_rates.json"
        own = json.loads(f.read_text()) if f.exists() else {}
        self.ns["GS_MODEL"]["rates"] = {**self.base_rates, **own}
        self.calibrated = sorted(own)
        p = self.data / "live" / "game_scores.parquet"
        self.pool_df = pd.read_parquet(p) if p.exists() else pd.DataFrame()
        self.pool = {}
        for g, (col, cut) in POOL_MIN.items():
            d = self.pool_df[(self.pool_df.group == g) & (self.pool_df[col] >= cut)] if len(self.pool_df) else []
            self.pool[g] = np.sort(d.gar.values) if len(d) else np.array([])

    def better_than(self, v, g):
        pool = self.pool.get(g)
        if pool is None or len(pool) < 100 or v is None or not np.isfinite(v):
            return None
        return float(100.0 * np.searchsorted(pool, v, "left") / len(pool))

    # ---- the schedule
    def schedule(self, day):
        sched = self.ns["get_json"](f"{self.ns['BASE']}/schedule/{day}") or {}
        out = []
        for d in sched.get("gameWeek", []):
            if d.get("date") != day:
                continue
            for g in d.get("games", []):
                if g.get("gameType") not in (2, 3):
                    continue
                a, h = g["awayTeam"], g["homeTeam"]
                out.append({"game_id": g["id"], "state": g.get("gameState"), "final": g.get("gameState") in FINAL,
                            "start": g.get("startTimeUTC"), "away": a.get("abbrev"), "home": h.get("abbrev"),
                            "away_goals": a.get("score"), "home_goals": h.get("score"),
                            "last_period": (g.get("gameOutcome") or {}).get("lastPeriodType")})
        return out

    # ---- one game
    def game(self, game_id):
        card, _ = self.score(game_id)
        return card

    def score(self, game_id):
        """The card's numbers for one game, and its player rows in goals above replacement (None until the game is
        final with a complete shift chart; those rows join the "better than" pool once the game is published)."""
        ns = self.ns
        with self.lock:
            pbp = ns["get_json"](f"{ns['BASE']}/gamecenter/{game_id}/play-by-play")     # never cached: it changes
            if not pbp:
                return None, None
            final = pbp.get("gameState") in FINAL
            shifts = complete_shifts(ns, game_id, pbp) if final else None     # every period, or None for now
            T = None
            if final and shifts:
                T, shots = ns["score_game"](pbp, shifts)
                T = self.M.to_gar(T)
                players = self._players(T, pbp, shots)
                note = None
            else:
                shots = self._shots_only(pbp)
                players = []
                note = ("Player values appear once the NHL's shift chart covers the whole game. It is usually out a "
                        "few minutes after the horn; when the NHL's feed is missing a period, the printed shift "
                        "report is used, which can take longer." if final else
                        "Player values appear once the game is final and the NHL's shift chart is out." if
                        pbp.get("gameState") not in ("FUT", "PRE") else "This game hasn't started.")
        card = self._card(pbp, shots, players, final, note)
        if T is not None:
            card["onice"] = onoff.game_rows(shots, T)        # 5v5 on/off for the On/Off page (nhl_live.onoff)
        return card, T

    def _shots_only(self, pbp):
        """xG from the play-by-play alone (no shift chart yet): the line features are left blank."""
        ns = self.ns
        sh, _ = ns["parse_game"](pbp, None)
        if sh is None or not len(sh):
            return pd.DataFrame(columns=["team", "period", "game_seconds", "xg_flurry", "is_goal", "shooter_id"])
        for c in ns["SHIFT_COLS"]:
            if c in sh:
                sh[c] = pd.to_numeric(sh[c], errors="coerce")
        sh = ns["add_handedness"](sh)
        return ns["live_xg"](sh)

    @staticmethod
    def on_ice_xg(shots):
        """Each skater's 5v5 on-ice expected goals for and against (flurry-adjusted, the card's xG), from the
        skaters the play-by-play lists on the ice for every unblocked shot."""
        s = shots[(shots.strength == "5v5") & shots.xg_flurry.notna()]
        xgf, xga = {}, {}
        for ids, against, xg in zip(s.on_ice_for, s.on_ice_against, s.xg_flurry.astype(float)):
            for pid in _ids(ids):
                xgf[pid] = xgf.get(pid, 0.0) + xg
            for pid in _ids(against):
                xga[pid] = xga.get(pid, 0.0) + xg
        return xgf, xga

    def _players(self, T, pbp, shots):
        side = {pbp["homeTeam"]["abbrev"]: "home", pbp["awayTeam"]["abbrev"]: "away"}
        xgf, xga = self.on_ice_xg(shots)
        out = []
        # rows as dicts: itertuples would rename the `def` column (a Python keyword) and drop EV defense
        for r in (SimpleNamespace(**d) for d in T.to_dict("records")):
            g = r.group
            pid = int(r.player_id)
            f, a = xgf.get(pid, 0.0), xga.get(pid, 0.0)
            share = 100 * f / (f + a) if f + a > 0 else None             # xGF%: his team's share of 5v5 xG with him on
            if g == "G":
                saves = int((r.sog_faced or 0) - (r.ga_all or 0))
                gsax = float(getattr(r, "save", 0) or 0)      # the notebook's GSAx: the three save parts before weighting
                line = f"{'+' if gsax >= 0 else '−'}{abs(gsax):.1f} GSAx · {fmt_toi((r.toi_min or 0) * 60)}"
            else:
                bits = [f"{int(r.goals)}G" if r.goals else None, f"{int(r.a1 + r.a2)}A" if (r.a1 + r.a2) else None]
                pts = ", ".join(b for b in bits if b)
                xgf_txt = f"{share:.0f}% xG share" if share is not None else "– xG share"
                line = " · ".join(x for x in (pts, xgf_txt, fmt_toi(r.toi_all)) if x)
            parts = {k: float(getattr(r, k)) for k in PARTS if k in T}
            out.append({"id": int(r.player_id), "full": r.player, "pos": r.pos, "group": g, "side": side.get(r.team),
                        "team": r.team, "toi": float(r.toi_min or 0), "line": line,
                        "gar": float(r.gar), "gaa": float(r.gaa), "parts": parts,
                        "pct": self.better_than(float(r.gar), g),
                        "goals": int(r.goals or 0), "a1": int(r.a1 or 0), "a2": int(r.a2 or 0), "sog": int(r.sog or 0),
                        "toi_5v5": float(getattr(r, "toi_5v5", 0) or 0),
                        "xgf": f if g != "G" else None, "xga": a if g != "G" else None,
                        "xgf_pct": share if g != "G" else None,
                        "gsax": float(getattr(r, "save", 0) or 0) if g == "G" else None,
                        "saves": saves if g == "G" else None, "shots_against": int(r.sog_faced or 0) if g == "G" else None})
        return out

    def _card(self, pbp, shots, players, final, note):
        h, a = pbp["homeTeam"], pbp["awayTeam"]
        name = lambda t: " ".join(x for x in ((t.get("placeName") or {}).get("default"),
                                              (t.get("commonName") or {}).get("default")) if x) or t["abbrev"]
        team = lambda t: {"id": t.get("id"), "abbr": t["abbrev"], "name": name(t),
                          "teamName": (t.get("commonName") or {}).get("default", t["abbrev"]), "goals": t.get("score")}
        home_abbr = h["abbrev"]
        s = shots
        if len(s):
            s = s[s.xg_flurry.notna() | (s.is_goal == 1)]
            if str(pbp["id"])[4:6] != "03":                   # regular season: period 5 is the shootout, not shots
                s = s[s.period.astype(int) <= 4]
        shot_rows = []
        for r in s.itertuples(index=False):
            shot_rows.append({"period": int(r.period), "t": float(r.game_seconds),
                              "side": "home" if r.team == home_abbr else "away",
                              "xg": float(r.xg_flurry) if pd.notna(r.xg_flurry) else 0.0, "goal": int(r.is_goal == 1),
                              "shooter": getattr(r, "shooter_name", None) if isinstance(getattr(r, "shooter_name", None), str) else None})
        pd_ = pbp.get("periodDescriptor") or {}
        outcome = (pbp.get("gameOutcome") or {}).get("lastPeriodType")
        return {"sport": "nhl", "game_id": pbp["id"], "date": pbp.get("gameDate"), "season": int(pbp["id"]) // 1_000_000,
                "final": final, "status": pbp.get("gameState"), "last_period": outcome,
                "period": pd_.get("number"), "clock": (pbp.get("clock") or {}).get("timeRemaining"),
                "venue": (pbp.get("venue") or {}).get("default"),
                "teams": {"home": team(h), "away": team(a)}, "players": players, "shots": shot_rows, "note": note,
                "calibrated": int(pbp["id"]) // 1_000_000 in [int(x) for x in self.calibrated]}
