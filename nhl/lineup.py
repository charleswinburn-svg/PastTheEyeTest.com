"""The optimal lineup on the Teams page: how players are valued and how units are put together.

Player value, in goals per 60 minutes above an average player, from every part of his 3-year
ratings (the `gaa_*` components the ratings notebook writes, each divided by the minutes it
applies to):

    at 5-on-5      EV offense + EV defense + finishing + setup + penalties
    power play     PP offense + (finishing + setup) scaled to the power play's higher shot rate
    penalty kill   PK defense

Current deployment. A rating built on few minutes says little, and ridge regression pulls it to
league average, which flatters a call-up and undersells a rookie the coach already trusts. So each
value is blended with what the player's ice time this season implies (how much his coach plays
him, compared with his teammates, mapped to value from players whose ratings are well established):

    value = r * rating + (1 - r) * deployment,   r = minutes / (minutes + M0)

Chemistry. A unit that has already played together keeps part of how it really did (expected goals
for and against beyond what its players' ratings predict), more the longer it has played:
share = minutes / (minutes + K).

Skill matching. Every forward line gets a natural center when the roster has enough of them, and
the power play and penalty kill keep a sensible number of defensemen. Effects that are only
plausible (a left and a right shot on a D pair, no center on a line, and the decision-tree synergy
model in nhl/team_site.py) are measured on real units in seasons the ratings did not see, and only
count when the data shows them.
"""
import itertools

import numpy as np
import pandas as pd

F_POS = {"C", "L", "R"}
RECENT_GAMES = 15            # current deployment: ice time over the team's last games
ROSTER_GAMES = 10            # who dressed in the team's last games (to fill a short roster)
CURRENT_GAMES, CURRENT_MIN = 4, 2   # the roster: in the lineup for at least 2 of the team's last 4 games
M0 = {"5v5": 600, "pp": 120, "pk": 120, "g": 1500}          # minutes (shots for goalies) for a rating to count half
ONE_HAND_PP = 1.0            # goals per 60 off a power play whose forwards all shoot the same way (a preference, not a measurement)
K_CHEM = {"f": 1000, "d": 1200, "pp": 300, "pk": 300}       # minutes together for a unit's own results to count half


def _per60(num, den):
    num = pd.to_numeric(num, errors="coerce").fillna(0.0)
    den = pd.to_numeric(den, errors="coerce").fillna(0.0)
    return pd.Series(np.where(den > 1, num / den.where(den > 1, 1) * 60, 0.0), index=num.index)


def rating_rates(r):
    """Goals per 60 for each part of a player's game, from his 3-year ratings rows (indexed by player)."""
    g = lambda c: r[c] if c in r else pd.Series(0.0, index=r.index)
    out = pd.DataFrame(index=r.index)
    out["off60"] = _per60(g("gaa_off_3y"), g("avg5_3y"))
    out["def60"] = _per60(g("gaa_def_3y"), g("avg5_3y"))
    out["fin60"] = _per60(g("gaa_shoot_3y"), g("avgall_3y"))
    out["set60"] = _per60(g("gaa_setup_3y"), g("avgall_3y"))
    if not out.set60.abs().gt(1e-9).any():
        # the ratings run can leave setup out of WAR; then value it directly: goals above expected per
        # teammate shot, times the teammate shots a player is on the ice for per 60 minutes
        tm60 = _per60(g("avgtm_3y"), g("avgall_3y"))
        out["set60"] = pd.to_numeric(g("setup_3y"), errors="coerce").fillna(0) * tm60
    out["pen60"] = _per60(g("gaa_pen_3y"), g("avgall_3y"))
    out["pp60"] = _per60(g("gaa_pp_3y"), g("avgpp_3y"))
    out["pk60"] = _per60(g("gaa_pk_3y"), g("avgpk_3y"))
    out["m5"] = pd.to_numeric(g("min_5v5_3y_weighted"), errors="coerce").fillna(0)
    out["mpp"] = pd.to_numeric(g("pp_min_3y_weighted"), errors="coerce").fillna(0)
    out["mpk"] = pd.to_numeric(g("pk_min_3y_weighted"), errors="coerce").fillna(0)
    return out


def recent_usage(toi, info):
    """Per team and player over the team's last RECENT_GAMES games: games, and 5v5 / PP / PK minutes a game.
    Also who dressed in the last ROSTER_GAMES."""
    toi = toi[toi.toi_all > 0]
    rows, dressed = [], {}
    for team, d in toi.groupby("team"):
        games = sorted(d.game_id.unique())
        recent, last = games[-RECENT_GAMES:], games[-ROSTER_GAMES:]
        part = d[d.game_id.isin(recent)]
        agg = part.groupby("player_id").agg(gp=("game_id", "nunique"), m5=("toi_5v5", "mean"),
                                            mpp=("toi_pp", "mean"), mpk=("toi_pk", "mean"))
        agg[["m5", "mpp", "mpk"]] /= 60
        agg["team"] = team
        rows.append(agg)
        dressed[team] = pd.DataFrame({
            "n10": d[d.game_id.isin(last)].groupby("player_id").game_id.nunique(),
            "n4": d[d.game_id.isin(games[-CURRENT_GAMES:])].groupby("player_id").game_id.nunique()}).fillna(0)
    use = pd.concat(rows)
    use["pos"] = info.position.reindex(use.index).values
    use["grp"] = np.where(use.pos == "D", "D", np.where(use.pos == "G", "G", "F"))
    # relative to the team's regulars at the same position (1 = a typical regular)
    for col in ("m5", "mpp", "mpk"):
        ref = use[use.gp >= 3].groupby(["team", "grp"])[col].mean()
        key = list(zip(use.team, use.grp))
        use[f"u_{col}"] = use[col].values / np.maximum([ref.get(k, np.nan) for k in key], 1e-6)
    return use, dressed


def _fit_line(x, y, w=None):
    ok = np.isfinite(x) & np.isfinite(y)
    if ok.sum() < 20:
        return 0.0, 0.0
    b, a = np.polyfit(x[ok], y[ok], 1, w=None if w is None else w[ok])
    return a, b


def build_values(ratings_y, gratings_y, usage, kpp, fo_shr=None, fo_n=None, toi_min=None, fo_value=None):
    """Blend each skater's rating with what his deployment implies; returns per-player parts in goals per 60."""
    rr = rating_rates(ratings_y.drop_duplicates("player_id").set_index("player_id"))
    v = usage[usage.grp != "G"].copy()
    v = v.join(rr, how="left", rsuffix="_r")
    for c in ("off60", "def60", "fin60", "set60", "pen60", "pp60", "pk60", "m5_r", "mpp_r", "mpk_r"):
        v[c] = v[c].fillna(0.0) if c in v else 0.0
    # faceoffs: (win rate - 50%) x the value of a win x draws taken per 60 minutes, per situation
    if fo_shr is not None and fo_value is not None:
        p = pd.Series(fo_shr).reindex(v.index).fillna(0.5).to_numpy()
        per60 = (pd.Series(fo_n).reindex(v.index).fillna(0) / pd.Series(toi_min).reindex(v.index).clip(lower=1) * 60).fillna(0).to_numpy()
        for sit in ("ev", "pp", "pk"):
            v[f"fo_{sit}"] = (2 * p - 1) * fo_value[sit] * per60
    else:
        v["fo_ev"] = v["fo_pp"] = v["fo_pk"] = 0.0
    v["v5"] = v.off60 + v.def60 + v.fin60 + v.set60 + v.pen60
    v["vpp"] = v.pp60 + kpp * (v.fin60 + v.set60)
    v["vpk"] = v.pk60
    v["r5"] = v.m5_r / (v.m5_r + M0["5v5"])
    v["rpp"] = v.mpp_r / (v.mpp_r + M0["pp"])
    v["rpk"] = v.mpk_r / (v.mpk_r + M0["pk"])
    # deployment -> value, learned from players whose ratings are well established
    dep = {}
    for grp in ("F", "D"):
        g = v[v.grp == grp]
        for sit, rcol, ucol, vcol in (("5v5", "r5", "u_m5", "v5"), ("pp", "rpp", "u_mpp", "vpp"), ("pk", "rpk", "u_mpk", "vpk")):
            sure = g[(g[rcol] >= 0.6) & (g.gp >= 3)]
            a, b = _fit_line(sure[ucol].to_numpy(float), sure[vcol].to_numpy(float))
            b = max(b, 0.0)                                   # more ice time never implies a worse player
            dep[(grp, sit)] = (a, b)
            v.loc[v.grp == grp, f"dep_{sit}"] = (a + b * g[ucol].fillna(0).clip(0, 2.5)).to_numpy()
    for sit, rcol, vcol in (("5v5", "r5", "v5"), ("pp", "rpp", "vpp"), ("pk", "rpk", "vpk")):
        v[f"post_{sit}"] = v[rcol] * v[vcol] + (1 - v[rcol]) * v[f"dep_{sit}"].fillna(0)
    # for display, 5v5 value split into goals for and goals prevented
    v["gfp"] = v.r5 * (v.off60 + v.fin60 + v.set60 + v.pen60 / 2) + (1 - v.r5) * v.dep_5v5.fillna(0) / 2
    v["gap"] = v.r5 * (v.def60 + v.pen60 / 2) + (1 - v.r5) * v.dep_5v5.fillna(0) / 2
    return v, dep


def goalie_values(gratings_y, toi, usage):
    """Goalies: 3-year impact blended with this season's share of recent starts."""
    g = usage[usage.grp == "G"].copy()
    gr = gratings_y.drop_duplicates("goalie_id").set_index("goalie_id")
    g["impact"] = pd.to_numeric(gr.get("impact_3y"), errors="coerce").reindex(g.index).fillna(0.0)
    g["shots"] = pd.to_numeric(gr.get("shots_3y_weighted"), errors="coerce").reindex(g.index).fillna(0.0)
    g["r"] = g.shots / (g.shots + M0["g"])
    # recent starts: the goalie with the most ice time in each of the team's last games
    t = toi[toi.player_id.isin(g.index)]
    t = t[t.toi_all > 0]
    starts = {}
    for team, d in t.groupby("team"):
        last = sorted(d.game_id.unique())[-RECENT_GAMES:]
        s = d[d.game_id.isin(last)].sort_values("toi_all").groupby("game_id").tail(1).player_id.value_counts()
        for pid, n in s.items():
            starts[pid] = n / len(last)
    g["start_share"] = pd.Series(starts).reindex(g.index).fillna(0.0)
    sure = g[g.r >= 0.6]
    a, b = _fit_line(sure.start_share.to_numpy(float), sure.impact.to_numpy(float))
    b = max(b, 0.0)
    g["value"] = g.r * g.impact + (1 - g.r) * (a + b * g.start_share)
    return g


# ════════════════════════════════════════════════════════════
# SEARCH
# ════════════════════════════════════════════════════════════
def _beam(cands, values, slots, weights, beam=300):
    masks = [sum(1 << i for i in c) for c in cands]
    order = np.argsort(-values)
    states = [(0.0, 0, ())]
    for s in range(slots):
        nxt = []
        for score, used, chosen in states:
            added = 0
            for j in order:
                if masks[j] & used:
                    continue
                nxt.append((score + weights[s] * values[j], used | masks[j], chosen + (j,)))
                added += 1
                if added >= beam:
                    break
        if not nxt:
            break
        nxt.sort(key=lambda x: -x[0])
        states = nxt[:beam]
    return sorted(states[0][2], key=lambda j: -values[j])


def order_line(ids, info, fo, centers=()):
    """Forwards as left wing, center, right wing; a D pair as left shot, right shot."""
    pos = lambda i: info.position.get(i)
    hand = lambda i: info.shoots_catches.get(i)
    left = lambda i: (2 if pos(i) == "L" else -2 if pos(i) == "R" else 0) + (1 if hand(i) == "L" else -1 if hand(i) == "R" else 0)
    ids = list(ids)
    if len(ids) == 3:
        cs = [i for i in ids if i in centers] or [i for i in ids if pos(i) == "C"] or ids
        c = max(cs, key=lambda i: (fo.get(i, 0.5), -abs(left(i))))
        w = [i for i in ids if i != c]
        w.sort(key=lambda i: -left(i))
        return [w[0], c, w[1]]
    if len(ids) == 2:
        return sorted(ids, key=lambda i: -left(i))
    f = [i for i in ids if pos(i) != "D"]
    d = [i for i in ids if pos(i) == "D"]
    return sorted(f, key=lambda i: -left(i)) + sorted(d, key=lambda i: -left(i))


def optimal_lineup(team, values, goalies, dressed, units_team, base, typical, info, fo, adjust, synergy=None):
    """Four lines, three pairs, two goalies, two PP and two PK units for one team."""
    v = values[values.team == team]
    n = dressed.get(team, pd.DataFrame(columns=["n10", "n4"]))

    def pool(grp, need):
        cand = v[v.grp == grp].copy()
        cand["n4"] = n.n4.reindex(cand.index).fillna(0).values
        cand["n10"] = n.n10.reindex(cand.index).fillna(0).values
        regular = cand[cand.n4 >= CURRENT_MIN]
        if len(regular) < need:                                 # short: add the next most used of the last 10
            rest = cand.drop(regular.index).sort_values(["n10", "m5"], ascending=False)
            regular = pd.concat([regular, rest.head(need - len(regular))])
        return regular

    F, Dm = pool("F", 12), pool("D", 6)
    centers_for = {}
    obs = {(r.kind, r.ids): r for r in units_team.itertuples()} if len(units_team) else {}

    def chem(kind, ids, pred_for, pred_against):
        r = obs.get((kind, tuple(sorted(ids))))
        if r is None or r.sec < 60:
            return 0.0, 0.0, 0.0
        mins = r.sec / 60
        s = mins / (mins + K_CHEM[kind])
        return s * (r.xgf / mins * 60 - pred_for), s * (r.xga / mins * 60 - pred_against), mins

    def five_on_five(kind, ids):
        p = v.loc[list(ids)]
        fo = p.fo_ev.max() if kind == "f" else 0.0          # the line's best faceoff man takes the draws
        gf = base["gf5"] + p.gfp.sum() + fo / 2
        ga = base["ga5"] - p.gap.sum() - fo / 2
        cf, ca, _ = chem(kind, ids, base["gf5"] + p.off60.sum(), base["ga5"] - p.def60.sum())
        gf, ga = gf + cf, ga + ca
        return gf, ga

    def choose(kind, pool_ids, size, slots, weights, rule=None, score=None):
        cands = [c for c in itertools.combinations(range(len(pool_ids)), size) if rule is None or rule([pool_ids[i] for i in c])]
        if not cands:
            return []
        vals, parts = [], []
        for c in cands:
            ids = [pool_ids[i] for i in c]
            val, extra = score(ids)
            vals.append(val)
            parts.append(extra)
        vals = np.array(vals)
        if synergy is not None and kind in ("f", "d"):
            vals = vals + synergy(kind, [[pool_ids[i] for i in c] for c in cands])
        picked = _beam(cands, vals, min(slots, len(pool_ids) // size), weights)
        out = []
        for slot, j in enumerate(picked):
            ids = [pool_ids[i] for i in cands[j]]
            out.append({"ids": [int(i) for i in order_line(ids, info, fo, centers_for.get(kind, ()))], "min": weights[slot], **parts[j]})
        return out

    # ---- forward lines and D pairs
    f_ids = F.index.tolist()
    n_c = int((info.position.reindex(f_ids) == "C").sum())
    need_c = n_c >= 4

    def f_score(ids):
        gf, ga = five_on_five("f", ids)
        val = gf - ga
        if not any(info.position.get(i) == "C" for i in ids):
            val += adjust.get("f_no_c", 0.0)
        if len({info.shoots_catches.get(i) for i in ids}) == 1:
            val += adjust.get("f_same_hand", 0.0)
        return val, {"gf60": round(gf, 3), "ga60": round(ga, 3)}

    # each line gets exactly one of the team's four best natural centers (others can play wing), so the
    # top two centers anchor the first two lines rather than both landing on one
    centers = [i for i in v.loc[f_ids].sort_values("post_5v5", ascending=False).index if info.position.get(i) == "C"][:4]
    centers_for["f"] = set(centers)
    lines = choose("f", f_ids, 3, 4, typical["f"], score=f_score,
                   rule=(lambda ids: sum(i in centers for i in ids) == 1) if need_c else None)

    def d_score(ids):
        gf, ga = five_on_five("d", ids)
        val = gf - ga
        hands = {info.shoots_catches.get(i) for i in ids}
        if len(hands) == 1:
            val += adjust.get("d_same_hand", 0.0)
        return val, {"gf60": round(gf, 3), "ga60": round(ga, 3)}

    d_ids = Dm.index.tolist()
    n_l = sum(info.shoots_catches.get(i) == "L" for i in d_ids)
    n_r = sum(info.shoots_catches.get(i) == "R" for i in d_ids)
    mixed = lambda ids: len({info.shoots_catches.get(i) for i in ids}) == 2
    pairs = choose("d", d_ids, 2, 3, typical["d"], score=d_score, rule=mixed if min(n_l, n_r) >= 3 else None)
    dressed_ids = [i for u in lines + pairs for i in u["ids"]]
    isD = lambda i: info.position.get(i) == "D"

    # ---- power play: four forwards and a defenseman, or three and two
    def pp_score(ids):
        p = v.loc[ids]
        gf = base["pp_gf"] + p.post_pp.sum() + p[p.grp == "F"].fo_pp.max()
        cf, _, _ = chem("pp", ids, base["pp_gf"] + p.pp60.sum(), 0.0)
        if adjust.get("pp_same_hand") and len({info.shoots_catches.get(i) for i in ids if not isD(i)}) == 1:
            gf += adjust["pp_same_hand"]
        return gf + cf, {"gf60": round(gf + cf, 3)}

    # forwards who shoot both ways (a one-timer from each flank): a strong preference rather than a rule, so a
    # second unit can still be formed when the shooters of one hand are all on the first
    both = lambda ids: len({info.shoots_catches.get(i) for i in ids if not isD(i)}) == 2

    def pp_score_hands(ids):
        val, extra = pp_score(ids)
        return (val if both(ids) else val - ONE_HAND_PP), extra

    pp = choose("pp", dressed_ids, 5, 2, typical["pp"], score=pp_score_hands, rule=lambda ids: 1 <= sum(map(isD, ids)) <= 2)

    # ---- penalty kill: two forwards and two defensemen; first-unit power play forwards rest
    pp1_f = {i for i in (pp[0]["ids"] if pp else []) if not isD(i)}
    pk_pool = [i for i in dressed_ids if i not in pp1_f]

    def pk_score(ids):
        p = v.loc[ids]
        ga = base["pk_ga"] - p.post_pk.sum() - p[p.grp == "F"].fo_pk.max()
        _, ca, _ = chem("pk", ids, 0.0, base["pk_ga"] - p.pk60.sum())
        return -(ga + ca), {"ga60": round(ga + ca, 3)}

    pk = choose("pk", pk_pool, 4, 2, typical["pk"], score=pk_score, rule=lambda ids: sum(map(isD, ids)) == 2)

    # ---- notable players not in the recent lineup (injured or scratched): would they have made it?
    out_lately = []
    for grp, chosen in (("F", lines), ("D", pairs)):
        cand = v[(v.grp == grp) & (v.gp >= 3)]
        missing = cand[~cand.index.isin(F.index if grp == "F" else Dm.index)]
        in_lineup = [i for u in chosen for i in u["ids"]]
        cut = v.loc[in_lineup].post_5v5.median() if in_lineup else 0       # would have been in the top half
        for pid, row in missing[missing.post_5v5 > cut].sort_values("post_5v5", ascending=False).head(3).iterrows():
            out_lately.append(int(pid))

    # ---- goalies
    gt = goalies[goalies.team == team].copy()
    gt["dressed"] = n.n10.reindex(gt.index).fillna(0).values
    gt = gt[gt.dressed > 0].sort_values("value", ascending=False).head(2)
    share = typical["starter_share"]
    gl = [{"id": int(i), "share": round(share if k == 0 else 1 - share, 3), "value": round(float(gt.value.iloc[k]), 4)}
          for k, i in enumerate(gt.index)]
    g_all = goalies[(goalies.team == team) & (goalies.gp >= 3)]
    best_in = gt.value.max() if len(gt) else -9
    out_lately += [int(i) for i in g_all[~g_all.index.isin(gt.index) & (g_all.value > best_in)].index]
    return {"f": lines, "d": pairs, "pp": pp, "pk": pk, "g": gl, "out": out_lately}


# ════════════════════════════════════════════════════════════
# ICE TIME AND MATCHUPS
# ════════════════════════════════════════════════════════════
# Minutes a game follow the team's own spread of skill. Across the league, units in better slots are
# better and play more; the ratio of those two gaps (extra minutes per goal/60 of per-player value,
# measured on this season's lineups) is how strongly minutes follow skill. Each team's units then get
#     minutes = team total / units + ratio * (unit value - team's average unit value)
# so a team whose lines are close in quality rolls them evenly and one with a line far above the rest
# leans on it. Totals are the team's own 5-on-5, power play and penalty kill time a game, within
# realistic bounds, and a shutdown line or pair plays at least the minutes of a typical second unit,
# since it has to be out whenever the opponents' top line is.
MIN_BOUNDS = {"f": (5.0, 21.0), "d": (9.0, 26.0), "pp": (0.5, 4.8), "pk": (0.4, 4.2)}


def _fit_total(m, total, lo, hi, fixed=None):
    """Shift the minutes evenly so they add up to `total`, keeping each within [lo, hi]; `fixed` units stay put."""
    m = np.clip(np.asarray(m, float), lo, hi)
    fixed = np.zeros(len(m), bool) if fixed is None else np.asarray(fixed, bool)
    for _ in range(50):
        gap = total - m.sum()
        if abs(gap) < 1e-6:
            break
        free = (m > lo + 1e-9 if gap < 0 else m < hi - 1e-9) & ~fixed
        if not free.any():
            break
        m[free] += gap / free.sum()
        m = np.clip(m, lo, hi)
    return m


def unit_value(kind, u, base):
    """A unit's goals per 60 above an average unit, per player."""
    size = {"f": 3, "d": 2, "pp": 5, "pk": 4}[kind]
    if kind in ("f", "d"):
        return (u["gf60"] - u["ga60"]) / size
    if kind == "pp":
        return (u["gf60"] - base["pp_gf"]) / size
    return (base["pk_ga"] - u["ga60"]) / size


def assign_minutes(lineups, totals, typical, base):
    """Set each unit's minutes a game in place. lineups: {team: optimal}; totals: {team: {kind: minutes}}.
    Returns the minutes-per-skill ratio used for each kind of unit."""
    ratios = {}
    for kind in ("f", "d", "pp", "pk"):
        slots = len(typical[kind])
        vals = {t: [unit_value(kind, u, base) for u in opt.get(kind, [])] for t, opt in lineups.items()}
        typ_val = np.array([np.mean([v[i] for v in vals.values() if len(v) > i] or [0]) for i in range(slots)])
        typ_min = np.array(typical[kind][:slots], float)
        var = np.sum((typ_val - typ_val.mean()) ** 2)
        k = max(float(np.sum((typ_min - typ_min.mean()) * (typ_val - typ_val.mean())) / var), 0.0) if var > 1e-9 else 0.0
        ratios[kind] = round(k, 2)
        lo, hi = MIN_BOUNDS[kind]
        for team, opt in lineups.items():
            units = opt.get(kind, [])
            if not units:
                continue
            v = np.array(vals[team])
            total = totals.get(team, {}).get(kind) or typ_min[:len(units)].sum()
            m = _fit_total(total / len(units) + k * (v - v.mean()), total, lo, hi)
            # a shutdown unit is out whenever the opponents' top line is: at least a typical second unit's minutes
            sd = [i for i, u in enumerate(units) if u.get("role") == "Shutdown"]
            if kind in ("f", "d") and sd and slots > 1 and m[sd[0]] < typ_min[1]:
                m[sd[0]] = typ_min[1]
                fixed = np.zeros(len(m), bool)
                fixed[sd[0]] = True
                m = _fit_total(m, total, lo, hi, fixed)
            for u, mi in zip(units, m):
                u["min"] = round(float(mi), 1)
    # goalies: the starter's share of games follows the gap between the two, the same way
    gaps = [opt["g"][0]["value"] - opt["g"][1]["value"] for opt in lineups.values() if len(opt.get("g", [])) == 2]
    if gaps and np.mean(gaps) > 1e-6:
        k = (2 * typical["starter_share"] - 1) / np.mean(gaps)          # share difference per unit of value gap
        for opt in lineups.values():
            g = opt.get("g", [])
            if len(g) == 2:
                s1 = float(np.clip(0.5 + k * (g[0]["value"] - g[1]["value"]) / 2, 0.5, 0.85))
                g[0]["share"], g[1]["share"] = round(s1, 3), round(1 - s1, 3)
        ratios["g"] = round(float(k), 2)
    return ratios


ROLE = {  # role: (forward label, pair label, what it should be used for)
    "shutdown": ("Shutdown", "Shutdown", "Matchup: the opponents' top line"),
    "scoring": ("Scoring", "Puck-moving", "Deploy: offensive-zone starts"),
    "twoway": ("Two-way", "Two-way", "Matchup: any line"),
    "depth": ("Depth", "Sheltered", "Matchup: the opponents' depth lines"),
}


def matchup_roles(units, base, kind):
    """Label lines (or pairs) by what they do best: the best defensive unit among the top ones takes the
    opponents' top line, the best offensive one gets offensive-zone starts, and so on."""
    if not units:
        return
    off = [u["gf60"] - base["gf5"] for u in units]
    dfn = [base["ga5"] - u["ga60"] for u in units]
    roles = [None] * len(units)
    top = range(len(units) - 1) if len(units) > 2 else range(len(units))
    sd = [i for i in top if dfn[i] > 0.05 and dfn[i] >= off[i]]
    if sd:
        roles[max(sd, key=lambda i: dfn[i])] = "shutdown"
    sc = [i for i in top if roles[i] is None and off[i] > 0.05 and off[i] > dfn[i]]
    if sc:
        roles[max(sc, key=lambda i: off[i])] = "scoring"
    for i in range(len(units)):
        if roles[i] is None:
            if off[i] + dfn[i] < -0.1:                       # clearly below average: kept away from the top lines
                roles[i] = "depth"
            elif off[i] - dfn[i] > 0.15 and i < len(units) - 1:
                roles[i] = "scoring"
            else:
                roles[i] = "twoway"
    for u, r in zip(units, roles):
        f_label, d_label, use = ROLE[r]
        u["role"] = d_label if kind == "d" else f_label
        u["use"] = use.replace("depth lines", "depth lines") if kind == "f" else use
