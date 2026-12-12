"""Goals above replacement for one game, on the same basis as the season ratings.

Season GAR (notebooks/nhl/nhl_player_ratings.ipynb, section 14) is goals above average minus a replacement baseline
per component: the replacement-level players' goals per minute of that component's ice time (5v5 for EV offense and
defense, power play, penalty kill, all situations for shooting, penalties and playmaking), and for goalies their goals
saved per shot faced. A game's GAR is the same: the game score's pieces (goals above average) minus those baselines over
the minutes he played that night. Summed over a season, the game cards then add up to season GAR.

Everything is read from the site's season files (public/nhl/), which carry each player's per-component GAA and WAR:
the baselines come back exactly as (gaa_c - war_c * GPW) / minutes_c.

Playmaking (`gaa_play`, section 12) is new. Until the nightly run has refit the ratings with it, it is rebuilt here
with the notebook's own formula: the Playmaking score centered within position over all-situations minutes, times the
goal value per position (PLAY_VALUE: forwards 0, defencemen 0.6), times the 1-year calibration multiplier.

The game score's own weights (game_score_model.json) are kept, with two changes so the game pieces match season WAR:
  * defencemen get nothing for shooting (season WAR has no shooting for defencemen);
  * a defenceman's assists carry the Playmaking piece: one weight per assist (primary and secondary alike), fitted so
    a season of game assists matches season `gaa_play_1y`, as the notebook fits every other piece.
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

PLAY_VALUE_DEFAULT = {"F": 0.3, "D": 0.6}
# season component -> (game piece, ice time it is measured over)
COMP = {"off": ("off", "toi_5v5"), "def": ("def", "toi_5v5"), "pp": ("pp", "toi_pp"), "pk": ("pk", "toi_pk"),
        "shoot": ("shoot", "toi_all"), "pen": ("pen", "toi_all"), "play": ("ast", "toi_all")}
SEASON_MIN = {"off": "min_5v5_1y", "def": "min_5v5_1y", "pp": "pp_min_1y", "pk": "pk_min_1y",
              "shoot": "min_all_1y", "pen": "min_all_1y", "play": "min_all_1y", "setup": "min_all_1y"}
SKATER_PARTS = ["off", "def", "pp", "pk", "shoot", "ast", "pen", "qot", "qoc"]
GOALIE_PARTS = ["save_5v5", "save_pk", "save_other"]
PARTS = SKATER_PARTS + GOALIE_PARTS + ["base"]


def _frame(d):
    return pd.DataFrame(d["rows"], columns=d["columns"])


class SeasonModel:
    """The season ratings the game card is measured against."""

    def __init__(self, site_dir):
        self.site = Path(site_dir)
        self.meta = json.loads((self.site / "meta.json").read_text())
        st = self.meta.get("settings", {})
        self.gpw = float(st.get("GPW", 6.0285))
        self.scale = st.get("SCALE", {"1y": {"sk": 1.0, "g": 1.0}})
        self.play_value = {**PLAY_VALUE_DEFAULT, **(st.get("PLAY_VALUE") or {})}
        seasons = [s["season"] for s in self.meta.get("seasons", [])]
        self.sk = pd.concat([_frame(json.loads((self.site / f"skaters_{y}.json").read_text())) for y in seasons
                             if (self.site / f"skaters_{y}.json").exists()], ignore_index=True)
        self.gk = pd.concat([_frame(json.loads((self.site / f"goalies_{y}.json").read_text())) for y in seasons
                             if (self.site / f"goalies_{y}.json").exists()], ignore_index=True)
        # Seasons whose file predates Playmaking in WAR get it rebuilt with section 12's formula, season by season:
        # a gap there would otherwise count as zero and pull the card's goals-per-assist weight toward zero.
        if "gaa_play_1y" not in self.sk:
            self.sk["gaa_play_1y"] = np.nan
        miss = self.sk["gaa_play_1y"].isna()
        self.play_rebuilt = bool(miss.any())
        if self.play_rebuilt:
            self.sk.loc[miss, "gaa_play_1y"] = self._rebuild_play()[miss]
        self.repl = self._replacement()
        self.g_base = self._goalie_base()

    # ---- Playmaking, rebuilt with section 12's formula until the ratings carry it
    def _rebuild_play(self):
        s = self.sk
        m = s.min_all_1y.astype(float).fillna(0)
        x = s.play_1y.astype(float)
        keys = [s.season, s.pos_group]
        avg = (x.fillna(0) * m).groupby(keys).transform("sum") / m.groupby(keys).transform("sum")
        raw = (x - avg).fillna(0) * m / 60
        return raw * s.pos_group.map(self.play_value).fillna(0.0) * float(self.scale["1y"]["sk"])

    # ---- replacement baselines, goals per minute of each component's ice time
    def _replacement(self):
        s, out = self.sk, {}
        for g in ("F", "D"):
            d = s[s.pos_group == g]
            out[g] = {}
            for c in COMP:
                m = d[SEASON_MIN[c]].astype(float)
                if c == "play" and (self.play_rebuilt or f"war_{c}_1y" not in d):
                    r = d[d.replacement_level == True]                      # noqa: E712  (section 14: pooled over seasons)
                    out[g][c] = float(r.gaa_play_1y.sum() / max(r[SEASON_MIN[c]].astype(float).fillna(0).sum(), 1))
                    continue
                ok = (m > 50) & d[f"war_{c}_1y"].notna() & d[f"gaa_{c}_1y"].notna()
                v = (d.loc[ok, f"gaa_{c}_1y"].astype(float) - d.loc[ok, f"war_{c}_1y"].astype(float) * self.gpw) / m[ok]
                out[g][c] = float(v.median()) if ok.any() else 0.0
        return out

    def _goalie_base(self):
        g = self.gk[(self.gk.shots.astype(float) > 100) & self.gk.gar_1y.notna()]
        return float(((g.gaa_1y.astype(float) - g.gar_1y.astype(float)) / g.shots.astype(float)).median())

    # ---- season GAR as the card adds it up (with Playmaking)
    def season_gar(self, season):
        s = self.sk[self.sk.season == season].copy()
        base = sum(s.pos_group.map({g: self.repl[g][c] for g in self.repl}).fillna(0) * s[SEASON_MIN[c]].astype(float).fillna(0)
                   for c in COMP)
        comps = [f"gaa_{c}_1y" for c in COMP] + (["gaa_setup_1y"] if "gaa_setup_1y" in s else [])
        s["gaa_card"] = s[comps].astype(float).fillna(0).sum(axis=1)
        s["gar_card"] = s.gaa_card - base
        g = self.gk[self.gk.season == season].copy()
        return s, g

    def context(self):
        """The ratings the notebook's live scoring uses for teammates and competition."""
        return self.sk[["season", "player_id", "off_3y", "def_3y", "pp_off_3y", "pk_def_3y"]].copy()

    # ---- the game score's weights, matched to season WAR
    def card_weights(self, gs_model):
        W = json.loads(json.dumps(gs_model["weights"]))
        W["D"]["w"]["shoot"], W["D"]["level"]["shoot"] = 0.0, 0.0
        w = self.fit_play_weight(gs_model)
        for p in ("F", "D"):
            if self.play_value.get(p, 0.0) > 0:
                W[p]["w"]["a1"] = W[p]["w"]["a2"] = w[p]
        return W, w

    def fit_play_weight(self, gs_model):
        """Goals per assist (above his position's average for his ice time) that makes a season of game assists add up
        to season gaa_play_1y; the same proxy the game score builds, summed over the season."""
        rates, out = gs_model["rates"], {}
        for p in ("F", "D"):
            if self.play_value.get(p, 0.0) <= 0:
                out[p] = 0.0
                continue
            xs, ys = [], []
            for y, r in rates.items():
                s = self.sk[(self.sk.season == int(y)) & (self.sk.pos_group == p) & (self.sk.min_all_1y.astype(float) > 0)]
                if not len(s):
                    continue
                sec = s.min_all_1y.astype(float) * 60
                c = r.get("center", {}).get(p, {})
                per = sum(r["per_skater_sec"].get(k, 0.0) + c.get(k, 0.0) for k in ("a1", "a2"))
                xs.append(s.a1.astype(float).fillna(0) + s.a2.astype(float).fillna(0) - per * sec)
                ys.append(s.gaa_play_1y.astype(float).fillna(0))
            x, yv = pd.concat(xs).values, pd.concat(ys).values
            out[p] = float(x @ yv / (x @ x)) if len(x) else 0.0
        return out

    # ---- one game's table, from goals above average to goals above replacement
    def to_gar(self, T):
        T = T.copy()
        grp = np.where(T.kind == "goalie", "G", np.where(T.pos == "D", "D", "F"))
        T["group"] = grp
        for c in SKATER_PARTS + GOALIE_PARTS:
            src = f"gs_{c}"
            T[c] = T[src].astype(float).fillna(0.0) if src in T else 0.0
        base = np.zeros(len(T))
        for g in ("F", "D"):
            m = grp == g
            for c, (_, toi) in COMP.items():
                base[m] -= self.repl[g][c] * T.loc[m, toi].astype(float).fillna(0).values / 60
        mg = grp == "G"
        base[mg] = -self.g_base * T.loc[mg, "faced"].astype(float).fillna(0).values
        T["base"] = base
        T["gaa"] = T.game_score.astype(float)
        T["gar"] = T.gaa + T.base
        return T
