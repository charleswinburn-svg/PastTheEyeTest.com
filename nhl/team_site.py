"""Team pages and the line tool for the NHL tab: the team_{season}.json files.

For every team in a season this builds:

  stats      ten team numbers per game or per 60 minutes, each with its league rank (1 = best):
             goals for and against, expected goals for and against, penalty differential,
             power play and penalty kill goals per 60 minutes, the same expected (power play
             adjusted for who took the shots, penalty kill adjusted for who was in goal), and
             goals saved above expected by the team's goalies.
  lines      every forward line and defence pair at 5-on-5, every five-man power play unit and
             every four-man penalty kill unit that played together: ice time, goals and expected
             goals for and against.
  optimal    the best four lines, three pairs, two goalies, two power play units and two penalty
             kill units from the players who dressed in the team's last ten games, with a typical
             share of ice time for each.

How the optimal units are chosen. A unit's value is predicted from its players' ratings. Two
models are fitted on how real units performed: a straight sum of the players' isolated ratings,
and gradient-boosted decision trees on the unit's mix of skills (best finisher, best passer,
weakest defender, centres, handedness and so on), which can reward combinations that work
better together than their parts. Both are trained on the previous season's ratings and judged
on how well they predict units in seasons they have not seen; the better one, or a blend, is
used. Units are then searched for the arrangement that gives the most expected goal difference
over a typical night's ice time.

Expected goals here are `xg_final` from the xG model (one value per unblocked shot).
"""
import itertools
import json
import warnings
from pathlib import Path

import numpy as np
import pandas as pd

from .nbrun import log

F_POS = {"C", "L", "R"}
LAST_GAMES = 10                     # the roster for the optimal lineup: who dressed in this many recent games
UNIT_SIZE = {"f": 3, "d": 2, "pp": 5, "pk": 4}
MIN_TRAIN_MIN = {"f": 20, "d": 30, "pp": 8, "pk": 8}       # minutes together for a unit to be used in training
MIN_LIST_MIN = {"f": 5, "d": 5, "pp": 2, "pk": 2}          # minutes together for a unit to be listed
LIST_MAX = {"f": 40, "d": 24, "pp": 20, "pk": 20}
NO_CENTRE_PENALTY = 0.25           # expected goals per 60 taken off a forward line with no natural centre


def _num(x, d=3):
    if x is None or (isinstance(x, float) and not np.isfinite(x)):
        return None
    return round(float(x), d)


# ════════════════════════════════════════════════════════════
# ONE SEASON: units and team totals
# ════════════════════════════════════════════════════════════
def _players(D):
    p = pd.read_csv(D / "players.csv", usecols=["player_id", "player", "position", "shoots_catches", "sweater_number"])
    return p.drop_duplicates("player_id").set_index("player_id")


def _faceoffs(D, y):
    ev = pd.read_csv(D / f"events_{y}.csv", usecols=["event", "player_id", "player2_id"], low_memory=False)
    fo = ev[ev.event == "faceoff"]
    w = fo.player_id.dropna().astype("int64").value_counts()
    l = fo.player2_id.dropna().astype("int64").value_counts()
    t = pd.concat([w.rename("w"), l.rename("l")], axis=1).fillna(0)
    return ((t.w + 50) / (t.w + t.l + 100)).rename("fo"), (t.w + t.l).rename("fo_n")


def season_tables(D, y, xg_all, pos, ratings, gratings):
    """Per-stint goals and expected goals, then every unit's totals and every team's totals."""
    st = pd.read_csv(D / f"stints_{y}.csv", usecols=["game_id", "start_gs", "end_gs", "seconds", "state",
                                                     "home_skaters", "away_skaters"])
    st = st[st.seconds > 0].reset_index(drop=True)
    st["stint"] = st.index
    sh = pd.read_csv(D / f"shots_{y}.csv", usecols=["game_id", "event_id", "game_seconds", "is_home", "is_goal",
                                                    "home_team", "away_team", "shooter_id", "goalie_id",
                                                    "empty_net_against"])
    games = sh.groupby("game_id")[["home_team", "away_team"]].first()
    sh = sh.merge(xg_all, on=["game_id", "event_id"], how="left")

    # shooter- and goalie-adjusted expected goals for each shot
    r = ratings[ratings.season == y].set_index("player_id")
    g = gratings[gratings.season == y].drop_duplicates("goalie_id").set_index("goalie_id")
    shoot = sh.shooter_id.map(r.get("shoot_3y", pd.Series(dtype=float))).fillna(0.0)
    gadj = sh.goalie_id.map(g.get("adj100_3y", pd.Series(dtype=float)) / 100).fillna(0.0)
    has = sh.xg_final.notna()
    sh["xg"] = sh.xg_final.fillna(0.0)
    sh["sxg"] = np.where(has, (sh.xg_final + shoot).clip(0.001, 0.95), 0.0)
    sh["gxg"] = np.where(has & (sh.empty_net_against != 1), (sh.xg_final - gadj).clip(0.001, 0.95), sh.xg)
    sh["team"] = np.where(sh.is_home == 1, sh.home_team, sh.away_team)
    sh["opp"] = np.where(sh.is_home == 1, sh.away_team, sh.home_team)

    # attach each shot to its stint (start_gs < game_seconds <= end_gs)
    s2 = sh.dropna(subset=["game_seconds"]).copy()
    s2["game_seconds"] = s2.game_seconds.astype("int64")
    right = st[["game_id", "start_gs", "end_gs", "stint"]].copy()
    right["end_gs"] = right.end_gs.astype("int64")
    m = pd.merge_asof(s2.sort_values("game_seconds"), right.sort_values("end_gs"), left_on="game_seconds",
                      right_on="end_gs", by="game_id", direction="forward")
    m = m[m.stint.notna() & (m.start_gs < m.game_seconds)]
    m["stint"] = m.stint.astype("int64")
    side = m.is_home.map({1: "h", 0: "a"})
    for col in ("xg", "sxg", "gxg", "is_goal"):
        piv = m.assign(side=side).pivot_table(index="stint", columns="side", values=col, aggfunc="sum", fill_value=0)
        for s in ("h", "a"):
            st[f"{col}_{s}"] = piv[s].reindex(st.stint).fillna(0).values if s in piv else 0.0
    st = st.join(games, on="game_id")

    # ---- units, one pass over the 5v5 and power-play stints
    rows = []
    split_cache = {}

    def split(s):
        if s in split_cache:
            return split_cache[s]
        f, d = [], []
        for x in str(s).split("|"):
            if x and x != "nan":
                i = int(x)
                (d if pos.get(i) == "D" else f).append(i)
        out = (tuple(sorted(f)), tuple(sorted(d)))
        split_cache[s] = out
        return out

    cols = ["state", "seconds", "home_skaters", "away_skaters", "home_team", "away_team",
            "xg_h", "xg_a", "is_goal_h", "is_goal_a"]
    sub = st[st.state.isin(["5v5", "home_pp", "away_pp"])][cols]
    for state, sec, hs, as_, ht, at, xh, xa, gh, ga in sub.itertuples(index=False, name=None):
        hf, hd = split(hs)
        af, ad = split(as_)
        if state == "5v5":
            for team, f, d, xgf, xga, gf, gaa in ((ht, hf, hd, xh, xa, gh, ga), (at, af, ad, xa, xh, ga, gh)):
                if len(f) == 3:
                    rows.append(("f", team, f, sec, xgf, xga, gf, gaa))
                if len(d) == 2:
                    rows.append(("d", team, d, sec, xgf, xga, gf, gaa))
        else:
            home_pp = state == "home_pp"
            pp_team, pk_team = (ht, at) if home_pp else (at, ht)
            pp_sk = tuple(sorted((hf + hd) if home_pp else (af + ad)))
            pk_sk = tuple(sorted((af + ad) if home_pp else (hf + hd)))
            xgf, xga, gf, gaa = (xh, xa, gh, ga) if home_pp else (xa, xh, ga, gh)
            if len(pp_sk) == 5:
                rows.append(("pp", pp_team, pp_sk, sec, xgf, xga, gf, gaa))
            if len(pk_sk) == 4:
                rows.append(("pk", pk_team, pk_sk, sec, xga, xgf, gaa, gf))   # from the shorthanded team's side
    u = pd.DataFrame(rows, columns=["kind", "team", "ids", "sec", "xgf", "xga", "gf", "ga"])
    units = u.groupby(["kind", "team", "ids"], sort=False)[["sec", "xgf", "xga", "gf", "ga"]].sum().reset_index()

    # ---- team totals
    teams = sorted(set(games.home_team) | set(games.away_team))
    gp = pd.concat([games.home_team, games.away_team]).value_counts()
    t = pd.DataFrame(index=teams)
    t["gp"] = gp
    t["gf"] = sh.groupby("team").is_goal.sum()
    t["ga"] = sh.groupby("opp").is_goal.sum()
    t["xgf"] = sh.groupby("team").xg.sum()
    t["xga"] = sh.groupby("opp").xg.sum()
    in_net = sh.xg_final.notna() & (sh.empty_net_against != 1)
    t["gsax"] = sh[in_net].assign(v=lambda d: d.xg_final - d.is_goal).groupby("opp").v.sum()

    def by_state(state, h_col, a_col, team_side_home):
        part = st[st.state == state]
        if team_side_home:
            return part.groupby("home_team")[h_col].sum(), part.groupby("home_team").seconds.sum()
        return part.groupby("away_team")[a_col].sum(), part.groupby("away_team").seconds.sum()

    pp_sec = pp_g = pp_sxg = pp_xg = pk_sec = pk_g = pk_gxg = pk_xg = 0
    for state, home_on_pp in (("home_pp", True), ("away_pp", False)):
        part = st[st.state == state]
        pp_team = part.home_team if home_on_pp else part.away_team
        pk_team = part.away_team if home_on_pp else part.home_team
        s = "h" if home_on_pp else "a"
        o = "a" if home_on_pp else "h"
        pp_sec = pp_sec + part.seconds.groupby(pp_team).sum().reindex(teams).fillna(0)
        pp_g = pp_g + part[f"is_goal_{s}"].groupby(pp_team).sum().reindex(teams).fillna(0)
        pp_xg = pp_xg + part[f"xg_{s}"].groupby(pp_team).sum().reindex(teams).fillna(0)
        pp_sxg = pp_sxg + part[f"sxg_{s}"].groupby(pp_team).sum().reindex(teams).fillna(0)
        pk_sec = pk_sec + part.seconds.groupby(pk_team).sum().reindex(teams).fillna(0)
        pk_g = pk_g + part[f"is_goal_{s}"].groupby(pk_team).sum().reindex(teams).fillna(0)
        pk_xg = pk_xg + part[f"xg_{s}"].groupby(pk_team).sum().reindex(teams).fillna(0)
        pk_gxg = pk_gxg + part[f"gxg_{s}"].groupby(pk_team).sum().reindex(teams).fillna(0)
    t["pp_min"], t["pk_min"] = pp_sec / 60, pk_sec / 60
    t["pp_gf"], t["pp_xgf"], t["pp_sxgf"] = pp_g, pp_xg, pp_sxg
    t["pk_ga"], t["pk_xga"], t["pk_gxga"] = pk_g, pk_xg, pk_gxg

    # penalties: minors (a double minor counts two), majors and bench minors
    ev = pd.read_csv(D / f"events_{y}.csv", usecols=["game_id", "event", "team", "penalty_class", "penalty_minutes"],
                     low_memory=False)
    pen = ev[(ev.event == "penalty") & ev.penalty_class.isin(["MIN", "MAJ", "BEN"])].copy()
    pen["n"] = np.where((pen.penalty_class == "MIN") & (pen.penalty_minutes >= 4), 2, 1)
    pen = pen.join(games, on="game_id")
    pen["drawn_by"] = np.where(pen.team == pen.home_team, pen.away_team, pen.home_team)
    t["pen_taken"] = pen.groupby("team").n.sum()
    t["pen_drawn"] = pen.groupby("drawn_by").n.sum()
    t = t.fillna(0)
    t.attrs["record"] = records(D, games)
    return units, t, st


def records(D, games):
    """{team: [wins, losses, overtime/shootout losses, points]} from the cached play-by-play: the final
    score there includes the shootout winner, and gameOutcome says how the game ended."""
    rec = {}
    for gid, home, away in games.itertuples(name=None):
        f = Path(D) / "nhl_cache" / f"pbp_{gid}.json"
        if not f.exists():
            continue
        try:
            d = json.loads(f.read_text())
            hs, as_ = d["homeTeam"]["score"], d["awayTeam"]["score"]
            extra = d.get("gameOutcome", {}).get("lastPeriodType") in ("OT", "SO")
        except (KeyError, TypeError, ValueError):
            continue
        if hs == as_:
            continue
        win, lose = (home, away) if hs > as_ else (away, home)
        rec.setdefault(win, [0, 0, 0])[0] += 1
        rec.setdefault(lose, [0, 0, 0])[2 if extra else 1] += 1
    return {t: [w, l, o, 2 * w + o] for t, (w, l, o) in rec.items()}


# ════════════════════════════════════════════════════════════
# TYPICAL ICE TIME
# ════════════════════════════════════════════════════════════
def typical_usage(D, seasons, done):
    """League-typical minutes per game for each line, pair, unit, and the starting goalie's share of games."""
    use = [y for y in seasons if done.get(y, 1) >= 1] or seasons
    toi = pd.concat([pd.read_csv(D / f"toi_{y}.csv", usecols=["game_id", "player_id", "pos", "team", "toi_all",
                                                              "toi_5v5", "toi_pp", "toi_pk"]).assign(season=y)
                     for y in use], ignore_index=True)

    def ranked(df, col, n):
        x = df.sort_values(col, ascending=False).groupby(["game_id", "team"])[col].apply(
            lambda s: s.to_numpy()[:n] if len(s) >= n else np.pad(s.to_numpy(), (0, n - len(s))))
        return np.vstack(x.to_numpy()).mean(axis=0) / 60

    sk = toi[toi.pos != "G"]
    f, dd = ranked(sk[sk.pos.isin(F_POS)], "toi_5v5", 12), ranked(sk[sk.pos == "D"], "toi_5v5", 6)
    pp, pk = ranked(sk, "toi_pp", 10), ranked(sk, "toi_pk", 8)
    g = toi[toi.pos == "G"]
    start = g.loc[g.groupby(["game_id", "team"]).toi_all.idxmax()]
    per = start.groupby(["season", "team", "player_id"]).size()
    share = (per.groupby(level=[0, 1]).max() / start.groupby(["season", "team"]).size()).mean()
    return {
        "f": [round(float(f[3 * i:3 * i + 3].mean()), 1) for i in range(4)],
        "d": [round(float(dd[2 * i:2 * i + 2].mean()), 1) for i in range(3)],
        "pp": [round(float(pp[:5].mean()), 1), round(float(pp[5:10].mean()), 1)],
        "pk": [round(float(pk[:4].mean()), 1), round(float(pk[4:8].mean()), 1)],
        "starter_share": round(float(share), 3),
    }


# ════════════════════════════════════════════════════════════
# UNIT MODELS
# ════════════════════════════════════════════════════════════
RCOLS = ["off", "def", "pp", "pk", "shoot", "setup", "fin", "play"]
LINEAR = {"f": ["off_sum", "def_sum"], "d": ["off_sum", "def_sum"], "pp": ["pp_sum", "off_sum"], "pk": ["pk_sum", "def_sum"]}
TARGETS = {"f": ["xgf60", "xga60"], "d": ["xgf60", "xga60"], "pp": ["xgf60"], "pk": ["xga60"]}


def player_matrix(ratings, y, info, fo):
    """One row per player: his 3-year ratings in season y, position, handedness and faceoffs."""
    r = ratings[ratings.season == y].drop_duplicates("player_id").set_index("player_id")
    ids = info.index.to_numpy()
    out = pd.DataFrame(index=ids)
    for c, src in zip(RCOLS, ["off_3y", "def_3y", "pp_off_3y", "pk_def_3y", "shoot_3y", "setup_3y", "fin_3y", "play_3y"]):
        out[c] = r[src].reindex(ids) if src in r else np.nan
    out["isC"] = (info.position == "C").astype(float).to_numpy()
    out["isD"] = (info.position == "D").astype(float).to_numpy()
    out["L"] = (info.shoots_catches == "L").astype(float).to_numpy()
    out["fo"] = fo.reindex(ids).to_numpy() if fo is not None else np.nan
    return out


def unit_features(kind, M, combos):
    """Features of every candidate unit. `M` is a player matrix (numpy, columns as player_matrix),
    `combos` an (n, k) array of row numbers into it."""
    cols = list(M.columns) if hasattr(M, "columns") else None
    A = M.to_numpy() if hasattr(M, "to_numpy") else M
    c = {name: A[:, i][combos] for i, name in enumerate(cols)}
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        mx = lambda a: np.nanmax(a, axis=1)
        mn = lambda a: np.nanmin(a, axis=1)
        sm = lambda a: np.nansum(a, axis=1)
        miss = np.isnan(c["off"]).sum(axis=1)
        if kind == "f":
            f = dict(off_sum=sm(c["off"]), def_sum=sm(c["def"]), off_max=mx(c["off"]), off_min=mn(c["off"]),
                     def_max=mx(c["def"]), def_min=mn(c["def"]), fin_max=mx(c["fin"]), play_max=mx(c["play"]),
                     shoot_sum=sm(c["shoot"]), setup_sum=sm(c["setup"]), nC=c["isC"].sum(axis=1),
                     nL=c["L"].sum(axis=1), fo_max=mx(c["fo"]), missing=miss)
        elif kind == "d":
            f = dict(off_sum=sm(c["off"]), def_sum=sm(c["def"]), off_max=mx(c["off"]), def_min=mn(c["def"]),
                     def_max=mx(c["def"]), shoot_sum=sm(c["shoot"]), setup_sum=sm(c["setup"]),
                     play_max=mx(c["play"]), nL=c["L"].sum(axis=1), missing=miss)
        elif kind == "pp":
            f = dict(pp_sum=sm(c["pp"]), pp_max=mx(c["pp"]), pp_min=mn(c["pp"]), off_sum=sm(c["off"]),
                     fin_max=mx(c["fin"]), play_max=mx(c["play"]), shoot_sum=sm(c["shoot"]),
                     setup_sum=sm(c["setup"]), nD=c["isD"].sum(axis=1), nL=c["L"].sum(axis=1), missing=miss)
        else:
            f = dict(pk_sum=sm(c["pk"]), pk_min=mn(c["pk"]), pk_max=mx(c["pk"]), def_sum=sm(c["def"]),
                     def_min=mn(c["def"]), nD=c["isD"].sum(axis=1), missing=miss)
    return pd.DataFrame(f)


class UnitModel:
    """Predicts a unit's xGF/60 or xGA/60 from its features: linear, trees, or a blend of both."""

    def __init__(self, kind, target):
        self.kind, self.target, self.used, self.scores = kind, target, "linear", {}
        self.lin = self.tree = None
        self.mean = 0.0

    @staticmethod
    def _r2(y, p, w):
        mu = np.average(y, weights=w)
        return 1 - np.sum(w * (y - p) ** 2) / np.sum(w * (y - mu) ** 2)

    def _fit_pair(self, X, y, w):
        from sklearn.ensemble import HistGradientBoostingRegressor
        from sklearn.linear_model import LinearRegression
        lin = LinearRegression().fit(X[LINEAR[self.kind]].fillna(0), y, sample_weight=w)
        tree = HistGradientBoostingRegressor(max_depth=3, learning_rate=0.05, max_iter=250, min_samples_leaf=30,
                                             l2_regularization=1.0, random_state=0).fit(X, y, sample_weight=w)
        return lin, tree

    def _predict_all(self, lin, tree, X):
        a = lin.predict(X[LINEAR[self.kind]].fillna(0))
        b = tree.predict(X)
        return {"linear": a, "trees": b, "blend": 0.5 * (a + b)}

    def fit(self, X, y, w, season):
        """Judge the three options leaving one season out at a time, then fit the winner on everything."""
        self.mean = float(np.average(y, weights=w))
        pred = {k: np.full(len(y), np.nan) for k in ("linear", "trees", "blend")}
        for s in np.unique(season):
            tr, te = season != s, season == s
            if tr.sum() < 50 or te.sum() < 5:
                continue
            lin, tree = self._fit_pair(X[tr], y[tr], w[tr])
            for k, v in self._predict_all(lin, tree, X[te]).items():
                pred[k][te] = v
        ok = ~np.isnan(pred["linear"])
        if ok.sum() >= 30:
            self.scores = {k: round(float(self._r2(y[ok], v[ok], w[ok])), 4) for k, v in pred.items()}
            self.used = max(self.scores, key=self.scores.get)
        self.lin, self.tree = self._fit_pair(X, y, w)
        return self

    def predict(self, X):
        return self._predict_all(self.lin, self.tree, X)[self.used]


def train_models(D, seasons, latest, info, units_by_season, ratings, fo_by_season):
    """Models for every unit kind and target, trained on completed seasons with the previous season's ratings."""
    rows = {k: [] for k in UNIT_SIZE}
    for y in seasons:
        if y == latest or (y - 1) not in seasons or y not in units_by_season:
            continue
        M = player_matrix(ratings, y - 1, info, fo_by_season.get(y - 1))
        row_of = {pid: i for i, pid in enumerate(M.index)}
        u = units_by_season[y]
        for kind in UNIT_SIZE:
            part = u[(u.kind == kind) & (u.sec >= MIN_TRAIN_MIN[kind] * 60)]
            part = part[part.ids.map(lambda t: all(i in row_of for i in t))]
            if part.empty:
                continue
            combos = np.array([[row_of[i] for i in t] for t in part.ids])
            X = unit_features(kind, M, combos)
            X["xgf60"] = (part.xgf / part.sec * 3600).to_numpy()
            X["xga60"] = (part.xga / part.sec * 3600).to_numpy()
            X["w"] = np.minimum(part.sec.to_numpy() / 60, 300)
            X["season"] = y
            rows[kind].append(X)
    models = {}
    for kind, parts in rows.items():
        if not parts:
            continue
        data = pd.concat(parts, ignore_index=True)
        feats = [c for c in data.columns if c not in ("xgf60", "xga60", "w", "season")]
        for target in TARGETS[kind]:
            m = UnitModel(kind, target).fit(data[feats], data[target].to_numpy(), data.w.to_numpy(), data.season.to_numpy())
            m.n, m.features = len(data), feats
            models[(kind, target)] = m
            log(f"  unit model {kind} {target}: {len(data):,} units; held-out R² {m.scores or 'n/a'}; using {m.used}")
    return models


# ════════════════════════════════════════════════════════════
# OPTIMAL LINEUP
# ════════════════════════════════════════════════════════════
def _beam(cands, values, slots, weights, beam=400):
    """Pick `slots` disjoint units maximising sum(weight * value). `cands` are tuples of player rows."""
    masks = [sum(1 << i for i in c) for c in cands]
    order = np.argsort(-values)
    states = [(0.0, 0, ())]
    for s in range(slots):
        nxt = []
        for score, used, chosen in states:
            n_added = 0
            for j in order:
                if masks[j] & used:
                    continue
                nxt.append((score + weights[s] * values[j], used | masks[j], chosen + (j,)))
                n_added += 1
                if n_added >= beam:
                    break
        if not nxt:
            break
        nxt.sort(key=lambda x: -x[0])
        states = nxt[:beam]
    best = states[0][2]
    return sorted(best, key=lambda j: -values[j])           # best unit to the slot with the most ice time


def optimal_lineup(team, roster, M, models, typical):
    """roster: {"F": [ids], "D": [ids], "G": [(id, impact)]}; M: player matrix of the season."""
    row_of = {pid: i for i, pid in enumerate(M.index)}
    out = {}

    def predict(kind, combos):
        X = unit_features(kind, M, combos)
        res = {}
        for target in TARGETS[kind]:
            m = models.get((kind, target))
            res[target] = m.predict(X) if m is not None else np.full(len(combos), np.nan)
        return res

    def choose(kind, pool, slots, weights, k, rule=None):
        ids = [p for p in pool if p in row_of]
        if len(ids) < k:
            return []
        cands = [c for c in itertools.combinations([row_of[p] for p in ids], k) if rule is None or rule(c)]
        if not cands:
            return []
        combos = np.array(cands)
        pr = predict(kind, combos)
        if kind in ("f", "d"):
            value = pr["xgf60"] - pr["xga60"]
        elif kind == "pp":
            value = pr["xgf60"].copy()
        else:
            value = -pr["xga60"]
        if kind == "f":
            n_c = int(M["isC"].iloc[[row_of[p] for p in ids]].sum())
            if n_c >= slots:
                value = value - NO_CENTRE_PENALTY * (M["isC"].to_numpy()[combos].sum(axis=1) == 0)
        value = np.nan_to_num(value, nan=-9)
        picked = _beam(cands, value, min(slots, len(ids) // k), weights)
        units = []
        for slot, j in enumerate(picked):
            u = {"ids": [int(M.index[i]) for i in cands[j]], "min": weights[slot]}
            for target, arr in pr.items():
                u[target] = _num(arr[j], 3)
            units.append(u)
        return units

    out["f"] = choose("f", roster["F"], 4, typical["f"], 3)
    out["d"] = choose("d", roster["D"], 3, typical["d"], 2)
    dressed = [i for u in out["f"] + out["d"] for i in u["ids"]]
    isD = M["isD"].to_numpy()
    out["pp"] = choose("pp", dressed, 2, typical["pp"], 5, rule=lambda c: 1 <= isD[list(c)].sum() <= 2)
    # forwards from the first power play unit rest on the penalty kill, as coaches do
    pp1_f = {i for i in (out["pp"][0]["ids"] if out["pp"] else []) if M["isD"].iloc[row_of[i]] == 0}
    out["pk"] = choose("pk", [i for i in dressed if i not in pp1_f], 2, typical["pk"], 4,
                       rule=lambda c: isD[list(c)].sum() == 2)
    goalies = sorted(roster["G"], key=lambda g: -(g[1] if g[1] is not None and np.isfinite(g[1]) else -9))[:2]
    share = typical["starter_share"]
    out["g"] = [{"id": int(gid), "share": round(share if i == 0 else 1 - share, 3)} for i, (gid, _) in enumerate(goalies)]
    return out


def recent_roster(D, y, info, gratings):
    """Who dressed for each team in its last LAST_GAMES games (at least twice when that leaves enough)."""
    toi = pd.read_csv(D / f"toi_{y}.csv", usecols=["game_id", "player_id", "pos", "team", "toi_all"])
    toi = toi[toi.toi_all > 0]
    g = gratings[gratings.season == y].drop_duplicates("goalie_id").set_index("goalie_id")
    imp = g.get("impact_3y", pd.Series(dtype=float))
    out = {}
    for team, d in toi.groupby("team"):
        last = sorted(d.game_id.unique())[-LAST_GAMES:]
        n = d[d.game_id.isin(last)].groupby("player_id").size()
        pos = info.position.reindex(n.index)
        sets = {}
        for key, test in (("F", pos.isin(F_POS)), ("D", pos == "D"), ("G", pos == "G")):
            need = {"F": 12, "D": 6, "G": 2}[key]
            two = n[test & (n >= 2)].index.tolist()
            sets[key] = two if len(two) >= need else n[test].index.tolist()
        sets["G"] = [(int(i), _num(imp.get(i), 4)) for i in sets["G"]]
        sets["F"] = [int(i) for i in sets["F"]]
        sets["D"] = [int(i) for i in sets["D"]]
        out[team] = sets
    return out


# ════════════════════════════════════════════════════════════
# BUILD
# ════════════════════════════════════════════════════════════
STATS = [  # key, how it is worked out from the team totals, higher is better
    ("gf_pg", lambda t: t.gf / t.gp, True),
    ("ga_pg", lambda t: t.ga / t.gp, False),
    ("xgf_pg", lambda t: t.xgf / t.gp, True),
    ("xga_pg", lambda t: t.xga / t.gp, False),
    ("pen_pg", lambda t: (t.pen_drawn - t.pen_taken) / t.gp, True),
    ("pp60", lambda t: t.pp_gf / t.pp_min * 60, True),
    ("xpp60", lambda t: t.pp_sxgf / t.pp_min * 60, True),
    ("pk60", lambda t: t.pk_ga / t.pk_min * 60, False),
    ("xpk60", lambda t: t.pk_gxga / t.pk_min * 60, False),
    ("gsax", lambda t: t.gsax, True),
]


def build_all(D, seasons_to_write, every_season_list, log_prefix=""):
    """Returns {season: json-ready dict} for the seasons asked for."""
    D = Path(D)
    info = _players(D)
    pos = {int(i): ("D" if p == "D" else "G" if p == "G" else "F") for i, p in info.position.items()}
    ratings = pd.read_csv(D / "player_ratings.csv", low_memory=False)
    gratings = pd.read_csv(D / "goalie_ratings.csv", low_memory=False)
    xg_all = pd.read_csv(D / "xg_final.csv", usecols=["game_id", "event_id", "xg_final"])
    seasons = sorted(every_season_list)
    latest = seasons[-1]
    done = ratings.groupby("season").season_done.min().to_dict() if "season_done" in ratings else {}

    # units for every season (the models learn from completed ones)
    units_by_season, tables, fo_by_season = {}, {}, {}
    for y in seasons:
        if not (D / f"stints_{y}.csv").exists():
            continue
        u, t, _ = season_tables(D, y, xg_all[xg_all.game_id // 1_000_000 == y], pos, ratings, gratings)
        units_by_season[y], tables[y] = u, t
        fo_by_season[y] = _faceoffs(D, y)[0]
        log(f"{log_prefix}team tables {y}: {len(t)} teams, {len(u):,} units")
    typical = typical_usage(D, list(tables), done)
    models = train_models(D, list(tables), latest, info, units_by_season, ratings, fo_by_season)
    model_note = {f"{k}_{tg}": {"used": m.used, "r2": m.scores, "units": m.n} for (k, tg), m in models.items()}

    out = {}
    for y in seasons_to_write:
        if y not in tables:
            continue
        t, u = tables[y], units_by_season[y]
        M = player_matrix(ratings, y, info, fo_by_season[y])
        fo_counts = _faceoffs(D, y)[1]

        stats = {}
        for key, fn, higher in STATS:
            v = fn(t).replace([np.inf, -np.inf], np.nan)
            rank = v.rank(ascending=not higher, method="min")
            stats[key] = {team: [_num(v[team], 3), None if np.isnan(rank[team]) else int(rank[team])] for team in t.index}

        roster = recent_roster(D, y, info, gratings)
        teams_out, used_ids = {}, set()
        for team in t.index:
            lines = {}
            for kind in UNIT_SIZE:
                part = u[(u.kind == kind) & (u.team == team) & (u.sec >= MIN_LIST_MIN[kind] * 60)]
                part = part.sort_values("sec", ascending=False).head(LIST_MAX[kind])
                lines[kind] = [[list(map(int, r.ids)), _num(r.sec / 60, 1), int(r.gf), int(r.ga), _num(r.xgf, 2), _num(r.xga, 2)]
                               for r in part.itertuples()]
                used_ids.update(i for r in part.ids for i in r)
            opt = optimal_lineup(team, roster.get(team, {"F": [], "D": [], "G": []}), M, models, typical) \
                if team in roster else {}
            # how each suggested unit has really done together this season
            for kind in UNIT_SIZE:
                for unit in opt.get(kind, []):
                    key = tuple(sorted(unit["ids"]))
                    hit = u[(u.kind == kind) & (u.team == team) & (u.ids == key)]
                    if len(hit):
                        r = hit.iloc[0]
                        unit["actual"] = [_num(r.sec / 60, 1), _num(r.xgf, 2), _num(r.xga, 2), int(r.gf), int(r.ga)]
                    used_ids.update(unit["ids"])
            for g in opt.get("g", []):
                used_ids.add(g["id"])
            row = t.loc[team]
            teams_out[team] = {
                "gp": int(row.gp), "gf": int(row.gf), "ga": int(row.ga),
                "record": t.attrs.get("record", {}).get(team),          # [W, L, OTL, points]
                "pp_min": _num(row.pp_min, 1), "pk_min": _num(row.pk_min, 1),
                "lines": lines, "optimal": opt,
            }

        # the players referred to, with a few skill tags from their 3-year percentiles
        r = ratings[ratings.season == y].drop_duplicates("player_id").set_index("player_id")
        g = gratings[gratings.season == y].drop_duplicates("goalie_id").set_index("goalie_id")
        players = {}
        for pid in sorted(used_ids):
            inf = info.loc[pid] if pid in info.index else None
            tags = []
            if pid in r.index:
                rr = r.loc[pid]
                for col, tag in (("off_3y_pct", "Play driver"), ("fin_3y_pct", "Shooter"), ("play_3y_pct", "Playmaker"),
                                 ("def_3y_pct", "Defensive"), ("pp_off_3y_pct", "PP threat"), ("pk_def_3y_pct", "PK")):
                    if col in rr and pd.notna(rr[col]) and rr[col] >= 70:
                        tags.append(tag)
            if inf is not None and inf.position == "C" and fo_counts.get(pid, 0) >= 100 and fo_by_season[y].get(pid, 0.5) >= 0.53:
                tags.append("Faceoffs")
            if pid in g.index and pd.notna(g.loc[pid].get("adj100_3y_pct", np.nan)) and g.loc[pid]["adj100_3y_pct"] >= 70:
                tags.append("Elite in net")
            players[str(pid)] = {
                "n": None if inf is None else inf.player, "pos": None if inf is None else inf.position,
                "hand": None if inf is None or pd.isna(inf.shoots_catches) else inf.shoots_catches, "tags": tags,
                "num": None if inf is None or pd.isna(inf.sweater_number) else int(inf.sweater_number),
            }
        out[y] = {"season": y, "season_done": _num(done.get(y, 1.0), 4), "typical": typical,
                  "model": model_note, "last_games": LAST_GAMES, "stats": stats, "teams": teams_out, "players": players}
    return out
