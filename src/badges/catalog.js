// ═══════════════════════════════════════════════════════════
// BADGE CATALOG
// Each badge: id, name, group, description, and its spec (modes.site), from the season files in public/ (Statcast,
// FanGraphs, Savant, BP, the site's xRV and pitch models). comingSoon = shown on the badges page, blurred, not scored yet.
// A spec names its pool (`kind`) and either fixed components or a `resolve` that picks a variant.
// Component getters return { v, p }: p = an existing percentile (higher = better) or null, in which
// case the raw value v is ranked within the pool (`lower: true` when a lower value is better).
// ═══════════════════════════════════════════════════════════

// POOLS match the cards' own percentile pools (no separate badge minimums):
//   hitters / pitchers: everyone in baseball_data_<season>.json (the Statcast cards: 100+ PA, 10+ IP; the file's meta);
//     pitchers are still ranked within their role (starters, relievers)
//   fielders: everyone at the position in fielding_data_<season>.json (the fielder card: 50+ innings), ranked within
//     his own position, like the card
// Percentiles use the same formula as the card they come from (PCT below).
// Playing time: a hitter's or pitcher's composite is pulled toward the 50th percentile by K / (playing time + K), so
// more accumulation within the season is rewarded. Fielding and baserunning badges are counting stats already.
export const PT_K = { PA: 200, SP: 60, RP: 20 };
export const MIN_SB_ATT = 10;
// Spray and zone badges (all from production: RV / xRV). A direction badge (Pull, Middle, Oppo, High, Low, Inner, Outer)
// needs his production edge that way at least at the median (DIR_GATE): he does more damage there than the typical
// hitter does. Balanced / All-Heights / Both-Halves need his evenness at least at SPREAD_GATE.
export const DIR_GATE = 50, SPREAD_GATE = 40;        // Base Thief: ranked only among players with this many steal attempts (SB + CS)

const num = v => (v == null || v === "" || !isFinite(Number(v)) ? null : Number(v));
const raw = v => (num(v) == null ? null : { v: num(v), p: null });
const C = (cats, key) => { const c = cats?.[key]; return c && num(c.value) != null ? { v: num(c.value), p: num(c.pctile) } : null; };
const X = (ctx, id, key) => { const m = ctx.xrv.get(id)?.metrics?.[key]; return m && num(m.value) != null ? { v: num(m.value), p: num(m.pctile) } : null; };
const comp = (key, label, get, extra = {}) => ({ key, label, get, ...extra });
// A fielder-card stat and the whole-player stand-in the card shows only when the position value is missing
// (fielding_pipeline.py fallback_for): one component, the position value first.
const STAND_IN = { drp: "drp_total", rda: "rda_total", thr: "thr_total", frv: "frv_total", arm_strength: "arm_overall", frv_arm: "arm_value" };
const fc = k => comp(k, k, (ctx, e) => C(e.cats, k) || (STAND_IN[k] ? C(e.cats, STAND_IN[k]) : null));
const mean = a => { const b = a.filter(v => v != null && isFinite(v)); return b.length ? b.reduce((s, v) => s + v, 0) / b.length : null; };

// percentile ranker over a pool of raw values (higher = better unless lower)
// The cards' percentile formulas, so a badge ranks a raw value exactly as the card would:
//   site: baseball_pipeline.compute_percentile (share of the pool strictly below; lower-better = 100 minus that)
//   fld:  fielding_pipeline._pct (below + half the ties, over n; whole numbers)
// Python's round(): exact halves go to the even neighbour (JavaScript's Math.round / toFixed go up), same float steps.
const pyRound0 = x => { const f = Math.floor(x); return x - f === 0.5 ? (f % 2 === 0 ? f : f + 1) : Math.round(x); };
const pyRound1 = x => (Number.isInteger(x * 4) && Math.abs(x * 4) % 2 === 1 ? pyRound0(x * 10) / 10 : Number(x.toFixed(1)));
export const PCT = {
  site: (lo, eq, n, lower) => { let p = lo / n * 100; if (lower) p = 100 - p; return pyRound1(p); },
  fld: (lo, eq, n, lower) => { let p = (lo + (eq - lo) * 0.5) / n; if (lower) p = 1.0 - p; return pyRound0(p * 100); },
};
export function ranker(values, lower = false, method = "site") {
  const v = values.filter(x => x != null && isFinite(x)).sort((a, b) => a - b), f = PCT[method];
  return x => {
    if (x == null || !isFinite(x) || !v.length) return null;
    let lo = 0, hi = v.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x) lo = m + 1; else hi = m; }
    let eq = lo; while (eq < v.length && v[eq] === x) eq++;
    return f(lo, eq, v.length, lower);
  };
}

// ── pools ──
// Pools (see the top of the file). Pitchers are ranked within their role, fielders within their position (compute.js).
export const POOL_LABEL = { SP: "starting pitchers", RP: "relief pitchers" };
// a stat the fielder card shows as N/A (no percentile: too few peers) is left out, as on the card
const cardCats = cats => Object.fromEntries(Object.entries(cats).filter(([, c]) => c?.pctile != null));
export const POOLS = {
  hitter: ctx => [...ctx.hitters.values()].map(r => ({ id: Number(r.player_id), key: String(r.player_id), row: r, pt: num(r.pa), ptK: PT_K.PA })),
  pitcher: ctx => [...ctx.pitchers.values()].map(r => {
    const c = ctx.cntP.get(Number(r.player_id));
    const role = c ? ((num(c.gs) || 0) >= 0.5 * Math.max(num(c.g) || 1, 1) ? "SP" : "RP") : (num(r.ip) >= 100 ? "SP" : "RP");
    return { id: Number(r.player_id), key: String(r.player_id), row: r, role, pt: num(r.ip), ptK: PT_K[role] };
  }),
  // a player at 2+ positions has his whole-player stats (jump, catch%, DRP, arm...) on the card's "All" tab
  // (combined), so they're read from there, with the card's percentiles; the position tab wins where it has the stat
  fielder: (ctx, pos) => [...ctx.fielders.values()].flatMap(f => pos.filter(p => f.positions?.[p])
    .map(p => ({ id: Number(f.player_id), key: `${f.player_id}:${p}`, pos: p,
                 cats: cardCats({ ...(f.combined?.categories || {}), ...f.positions[p].categories }) }))),
};

const IF = ["1B", "2B", "3B", "SS"], MI3 = ["2B", "SS", "3B"], OF = ["LF", "CF", "RF"], CA = ["C"];


// ── variant resolvers ──
// Spray: one badge per direction (and one for balance), each = spread + quality, both from PRODUCTION (run value and
// xRV), like the zone badges. hitter_spray zones are absolute LF / CF / RF; pull is LF for a right-handed batter.
// Switch hitters: both sides, weighted by batted balls. A direction's production = the mean of his RV and xRV
// percentiles there (the file's percentiles, ranked within the batting side's pool).
//   Pull / Middle / Oppo: spread = how much more he produces that way than to the other two fields; quality = RV + xRV there
//   Balanced: spread = how evenly his production is spread (gap between his best and worst field); quality = all three
const DIRS = { pull: "Pull", middle: "Middle", oppo: "Oppo" };
// A hitter's sides are combined first (switch hitters by batted balls; pull / oppo already follow his side), and every
// hitter is ranked in one pool.
function spraySides(sp) {
  const sides = [];
  for (const side of ["R", "L"]) {
    const z = sp?.[side]?.zones, bbe = num(sp?.[side]?.bbe) || 0; if (!z || !bbe) continue;
    const zn = { pull: side === "R" ? "LF" : "RF", middle: "CF", oppo: side === "R" ? "RF" : "LF" };
    const d = Object.fromEntries(Object.entries(zn).map(([k, zk]) => {
      const x = { rv: num(z[zk]?.rv?.value), rvP: num(z[zk]?.rv?.pctile), xrv: num(z[zk]?.xrv?.value), xrvP: num(z[zk]?.xrv?.pctile) };
      x.prod = x.rvP != null && x.xrvP != null ? (x.rvP + x.xrvP) / 2 : x.rvP ?? x.xrvP;
      return [k, x];
    }));
    if (Object.values(d).every(x => x.prod != null)) sides.push({ side, bbe, d });
  }
  return sides.length ? sides : null;
}
const wmean = (sides, f) => { let v = 0, w = 0; for (const s of sides) { const x = f(s); if (x != null && isFinite(x)) { v += x * s.bbe; w += s.bbe; } } return w ? v / w : null; };
function sprayCombined(sp) {
  const sides = spraySides(sp); if (!sides) return null;
  return Object.fromEntries(Object.keys(DIRS).map(k => [k, Object.fromEntries(["rv", "rvP", "xrv", "xrvP", "prod"].map(f => [f, wmean(sides, s => s.d[k][f])]))]));
}
const edgeOf = (d, k) => d[k].prod - Object.keys(DIRS).filter(o => o !== k).reduce((a, o) => a + d[o].prod, 0) / 2;
const gapOf = d => { const p = Object.keys(DIRS).map(k => d[k].prod); return Math.max(...p) - Math.min(...p); };
function prepSpray(ctx, pool) {
  const D = new Map(pool.map(e => [e.id, sprayCombined(ctx.spray.get(e.id))]));
  const all = [...D.values()].filter(Boolean);
  return { D, R: {
    ...Object.fromEntries(Object.keys(DIRS).map(k => [k, ranker(all.map(d => edgeOf(d, k)))])),
    even: ranker(all.map(d => -gapOf(d))),
  } };
}
const sprayDir = k => (ctx, e, P) => {
  const d = P.D.get(e.id); if (!d) return null;
  const edge = edgeOf(d, k), sp = P.R[k](edge);
  return { variant: k, eligible: sp >= DIR_GATE, gate: `needs his ${DIRS[k].toLowerCase()} production edge at the median or better`, comps: [
    { key: "edge", label: `${DIRS[k]} production vs the other fields (pctile pts)`, v: edge, p: sp, dec: 0 },
    { key: "rv", label: `${DIRS[k]} run value`, v: d[k].rv, p: d[k].rvP },
    { key: "xrv", label: `${DIRS[k]} xRV`, v: d[k].xrv, p: d[k].xrvP },
  ] };
};
const sprayBalanced = (ctx, e, P) => {
  const d = P.D.get(e.id); if (!d) return null;
  const gap = gapOf(d), evP = P.R.even(-gap);
  const qm = Object.keys(DIRS).reduce((a, k) => a + d[k].prod, 0) / 3;
  return { variant: "balanced", eligible: evP >= SPREAD_GATE, gate: `needs production spread this evenly (${SPREAD_GATE}th percentile)`, comps: [
    { key: "even", label: "Gap between his best and worst field (production pctile pts)", v: gap, p: evP, dec: 0 },
    { key: "quality", label: "Production to all fields (RV + xRV)", v: qm, p: qm, fmtPct: true },
  ] };
};

// Zone location: one badge per half (and one for both), each = spread + quality. How often he sees a high or inside
// pitch is up to the pitchers, so spread here is how much better he is in that half than in the other one: the gap
// between his two xRV percentiles (above the median is also the gate). "Both" uses evenness (a small gap) plus the
// quality of both halves. Halves from build_hitter_xrv.py ("High half" ...) when present, else the thirds ("Upper" ...).
function zoneSides(ctx, id, a1, a2, b1, b2) {
  const m = ctx.xrv.get(id)?.metrics; if (!m) return null;
  const A = m[a1] ? X(ctx, id, a1) : X(ctx, id, a2), B = m[b1] ? X(ctx, id, b1) : X(ctx, id, b2);
  if (!A || !B || A.p == null || B.p == null) return null;
  return { A, B, labA: m[a1] ? a1 : a2, labB: m[b1] ? b1 : b2 };
}
function zoneBadge(keys, which, names) {
  const [a1, a2, b1, b2] = keys;
  const prepare = (ctx, pool) => {
    const Z = new Map(pool.map(e => [e.id, zoneSides(ctx, e.id, a1, a2, b1, b2)]));
    const all = [...Z.values()].filter(Boolean);
    return { Z, R: { gapA: ranker(all.map(z => z.A.p - z.B.p)), gapB: ranker(all.map(z => z.B.p - z.A.p)),
                     even: ranker(all.map(z => -Math.abs(z.A.p - z.B.p))) } };
  };
  const resolve = (ctx, e, P) => {
    const z = P.Z.get(e.id); if (!z) return null;
    if (which === "both") {
      const ev = -Math.abs(z.A.p - z.B.p), evP = P.R.even(ev), q = (z.A.p + z.B.p) / 2;
      return { variant: "both", eligible: evP >= SPREAD_GATE, gate: `needs halves at least this close (${SPREAD_GATE}th percentile)`, comps: [
        { key: "even", label: `Gap between ${names.a} and ${names.b} (pctile points)`, v: -ev, p: evP, dec: 0 },
        { key: "q", label: `xRV, both halves (mean percentile)`, v: q, p: q, fmtPct: true },
      ] };
    }
    const mine = which === "a" ? z.A : z.B, lab = which === "a" ? z.labA : z.labB;
    const gap = which === "a" ? z.A.p - z.B.p : z.B.p - z.A.p, gapP = which === "a" ? P.R.gapA(gap) : P.R.gapB(gap);
    return { variant: names.variant[which], eligible: gapP >= DIR_GATE, gate: "needs his production edge in that half at the median or better", comps: [
      { key: "q", label: `${lab} xRV`, ...mine },
      { key: "gap", label: `${which === "a" ? names.a : names.b} vs ${which === "a" ? names.b : names.a} (pctile points)`, v: gap, p: gapP, dec: 0 },
    ] };
  };
  return { kind: "hitter", prepare, resolve };
}
const HEIGHT = ["High half", "Upper", "Low half", "Lower"], SIDE = ["Inner half", "Inner", "Outer half", "Outer"];
const HN = { a: "high", b: "low", variant: { a: "high", b: "low" } }, SN = { a: "inner", b: "outer", variant: { a: "inner", b: "outer" } };

// Flawless: the complete hitter. Six pillars, each a mean of percentiles already on the site. Each pillar is weighted by
// how strongly it tracks overall xRV/600 that season (its correlation across qualified hitters; negative = 0). The score
// is the weighted average; "no holes" is the qualifier: every pillar must be at least FLAWLESS_MIN.
const FLAWLESS_MIN = 25;
const MIN_GROUP_PITCHES = 100;
// Pitch-type production: vs fastballs, breaking balls and offspeed, each the mean of his run value per 100 pitches of
// that type (ranked in the pool; MIN_GROUP_PITCHES seen) and his xRV on it.
const PITCH_GROUPS = [["fb", "Fastball"], ["bb", "Breaking"], ["os", "Offspeed"]];
function pitchTypeRankers(ctx, pool) {
  return Object.fromEntries(PITCH_GROUPS.map(([g]) => [g, ranker(pool.map(e => {
    const x = ctx.prv.get(e.id)?.[g]; return x && x.pitches >= MIN_GROUP_PITCHES ? x.rv100 : null; }))]));
}
export function flawlessPillars(ctx, e, rvRank) {
  const c = e.row.categories, P = k => C(c, k)?.p ?? null, xp = k => X(ctx, e.id, k)?.p ?? null;
  const avg = a => { const b = a.filter(v => v != null && isFinite(v)); return b.length >= Math.ceil(a.length / 2) ? b.reduce((s, v) => s + v, 0) / b.length : null; };
  const sides = spraySides(ctx.spray.get(e.id));
  const z = (a1, a2, b1, b2) => { const zz = zoneSides(ctx, e.id, a1, a2, b1, b2); return zz ? (zz.A.p + zz.B.p) / 2 : null; };
  const pillars = [
    ["power", "Power (xwOBAcon, 90th EV, barrel%, contact xRV)", avg([P("xwOBACON"), P("90th % EV"), P("Barrel %"), xp("Contact Quality")])],
    ["contact", "Contact (whiff%, Z-contact%, K%, whiff xRV)", avg([P("Whiff %"), P("Z-Contact%"), P("K%"), xp("Whiff")])],
    ["eye", "Eye (chase%, chase xRV, BB%)", avg([P("Chase %"), xp("Chase"), P("BB%")])],
    ["spray", "Spray production (RV + xRV to all fields)", sides ? wmean(sides, s => (s.d.pull.prod + s.d.middle.prod + s.d.oppo.prod) / 3) : null],
    ["heights", "All heights (high + low half xRV)", z("High half", "Upper", "Low half", "Lower")],
    ["halves", "Both halves (inner + outer half xRV)", z("Inner half", "Inner", "Outer half", "Outer")],
    ["pitches", "Pitch types (RV + xRV vs fastballs, breaking, offspeed)", avg(PITCH_GROUPS.map(([g, key]) => {
      const x = ctx.prv.get(e.id)?.[g], rv = x && x.pitches >= MIN_GROUP_PITCHES && rvRank ? rvRank[g](x.rv100) : null;
      return avg([rv, xp(key)]);
    }))],
  ];
  return pillars.some(([, , v]) => v == null) ? null : pillars;
}
function pearson(a, b) {
  const n = a.length; if (n < 3) return 0;
  const ma = a.reduce((x, v) => x + v, 0) / n, mb = b.reduce((x, v) => x + v, 0) / n;
  let sab = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
  return sa && sb ? sab / Math.sqrt(sa * sb) : 0;
}
function prepFlawless(ctx, pool) {
  const rvRank = pitchTypeRankers(ctx, pool);
  const P = new Map(pool.map(e => [e.id, flawlessPillars(ctx, e, rvRank)]));
  const rows = pool.map(e => ({ p: P.get(e.id), y: num(ctx.xrv.get(e.id)?.metrics?.["xRV/600"]?.value) })).filter(r => r.p && r.y != null);
  const keys = rows[0]?.p.map(x => x[0]) || [];
  const r = Object.fromEntries(keys.map((k, i) => [k, pearson(rows.map(x => x.p[i][2]), rows.map(x => x.y))]));
  const tot = keys.reduce((a, k) => a + Math.max(0, r[k]), 0) || 1;
  return { P, r, w: Object.fromEntries(keys.map(k => [k, Math.max(0, r[k]) / tot])) };
}
function resolveFlawless(ctx, e, F) {
  const pillars = F.P.get(e.id);
  if (!pillars) return null;
  const vals = pillars.map(([, , v]) => v), lo = Math.min(...vals);
  const wavg = pillars.reduce((a, [k, , v]) => a + F.w[k] * v, 0);
  const weakest = pillars[vals.indexOf(lo)][0];
  return {
    variant: null, note: `Weakest area: ${weakest}. Weights: each pillar's correlation with xRV/600 this season.`,
    composite: wavg,
    eligible: lo >= FLAWLESS_MIN, gate: `needs every pillar at the ${FLAWLESS_MIN}th percentile or better`,
    comps: [...pillars.map(([k, label, v]) => ({ key: k, label: `${label} · weight ${Math.round(100 * F.w[k])}% (r ${F.r[k].toFixed(2)})`, v, p: v, fmtPct: true })),
            { key: "wavg", label: "Weighted average (the score)", v: wavg, p: wavg, fmtPct: true }],
  };
}

// Pitch-group hitting (Dead Red, Spin Savant, Changeup Crusher): Savant run value per 100 pitches of that group
// (build_hitter_pitch_rv.py; needs MIN_GROUP_PITCHES seen) and the site's xRV per 600 PA on that group. Both are
// required (needAll); a season without the run-value file falls back to xRV alone.
const pitchGroupComps = (grp, xrvKey, noun) => [
  comp(`rv100_${grp}`, `Run value per 100 ${noun}`, (ctx, e) => { const g = ctx.prv.get(e.id)?.[grp];
    return g && g.pitches >= MIN_GROUP_PITCHES ? raw(g.rv100) : null; }, { dec: 2 }),
  comp(`xrv_${grp}`, `xRV per 600 PA on ${noun}`, (ctx, e) => X(ctx, e.id, xrvKey)),
];

// launch-angle buckets (evla): GB < 10°, LD 10–25°, FB 25°+
const BB_TYPES = { ground: [0, 1, 2, 3, 4], liner: [5, 6, 7], fly: [8, 9, 10, 11] };
function bbProfile(pl) {
  const b = pl?.buckets; if (!b || b.length < 12) return null;
  const n = b.reduce((a, x) => a + (x.count || 0), 0); if (n < 50) return null;
  const out = {};
  for (const [t, idx] of Object.entries(BB_TYPES)) {
    const c = idx.reduce((a, i) => a + (b[i].count || 0), 0);
    const hh = idx.reduce((a, i) => a + (b[i].count || 0) * (b[i].hard_hit_pct || 0) / 100, 0);
    out[t] = { share: 100 * c / n, hard: c ? 100 * hh / c : null };
  }
  return out;
}
function prepBattedBall(ctx, pool) {
  const prof = new Map(pool.map(e => [e.id, bbProfile(ctx.evla.get(e.id))]));
  const R = {};
  for (const t of Object.keys(BB_TYPES)) {
    R[t] = { share: ranker([...prof.values()].map(p => p?.[t]?.share)), hard: ranker([...prof.values()].map(p => p?.[t]?.hard)) };
  }
  return { prof, R };
}
function resolveBattedBall(ctx, e, prep) {
  const p = prep.prof.get(e.id); if (!p) return null;
  const sp = Object.fromEntries(Object.keys(BB_TYPES).map(t => [t, prep.R[t].share(p[t].share)]));
  const t = Object.keys(sp).reduce((a, b) => (sp[b] > sp[a] ? b : a));
  const NAME = { ground: "Ground-ball", liner: "Line-drive", fly: "Fly-ball" };
  const cats = e.row.categories;
  const third = t === "ground" ? { key: "bb3", label: "Avg exit velocity", ...C(cats, "Avg Exit Velocity") }
              : t === "fly" ? { key: "bb3", label: "Barrel%", ...C(cats, "Barrel %") }
              : { key: "bb3", label: "LA sweet spot%", ...C(cats, "LA+SwtSpt%") };
  return { variant: t, comps: [
    { key: "bb_share", label: `${NAME[t]} share`, v: p[t].share, p: sp[t], unit: "%" },
    { key: "bb_hard", label: `Hard-hit% on ${NAME[t].toLowerCase()}s`, v: p[t].hard, p: prep.R[t].hard(p[t].hard), unit: "%" },
    third.v != null ? third : null,
  ].filter(Boolean) };
}

// pitch-type groups for the mastery badges (pitch modeling)
const PGROUP = { fb: ["FF", "SI", "FC"], bb: ["SL", "ST", "CU", "KC", "SV", "CS"], os: ["CH", "FS", "FO", "SC"] };
function mastery(group) {
  const types = PGROUP[group];
  const prep = (ctx, pool) => {
    const rows = new Map();
    for (const e of pool) {
      const sw = ctx.sw.get(e.id)?.types || {}, pp = ctx.pp.get(e.id) || {}, ars = ctx.ars.get(e.id)?.arsenal || [];
      const nAll = Object.values(sw).reduce((a, t) => a + (t.n || 0), 0) || ars.reduce((a, t) => a + (t.n || 0), 0);
      const mine = types.filter(t => sw[t] || pp[t] != null || ars.some(a => a.type === t));
      const nT = t => sw[t]?.n ?? ars.find(a => a.type === t)?.n ?? 0;
      const n = mine.reduce((a, t) => a + nT(t), 0);
      if (!nAll || n / nAll < 0.1) { rows.set(e.id, null); continue; }
      const wavg = f => { let s = 0, w = 0; for (const t of mine) { const v = f(t); if (v != null && isFinite(v)) { s += v * nT(t); w += nT(t); } } return w ? s / w : null; };
      const aT = t => ars.find(a => a.type === t);
      rows.set(e.id, {
        share: 100 * n / nAll, types: mine.join("/"),
        pitchPlus: wavg(t => num(pp[t])), stuffPct: wavg(t => num(sw[t]?.pct)),
        whiff: wavg(t => num(aT(t)?.whiffPct)), xwoba: wavg(t => num(aT(t)?.xwoba)),
      });
    }
    const all = [...rows.values()].filter(Boolean);
    return { rows, R: { pitchPlus: ranker(all.map(r => r.pitchPlus)), whiff: ranker(all.map(r => r.whiff)), xwoba: ranker(all.map(r => r.xwoba), true) } };
  };
  const resolve = (ctx, e, P) => {
    const r = P.rows.get(e.id); if (!r) return null;
    return { variant: null, note: `${r.types} · ${r.share.toFixed(0)}% of pitches`, comps: [
      { key: "pp", label: "Pitch+ (usage-weighted)", v: r.pitchPlus, p: P.R.pitchPlus(r.pitchPlus) },
      { key: "sp", label: "Stuff+ percentile (usage-weighted)", v: r.stuffPct, p: r.stuffPct },
      { key: "wh", label: "Whiff%", v: r.whiff, p: P.R.whiff(r.whiff), unit: "%" },
      { key: "xw", label: "xwOBA allowed", v: r.xwoba, p: P.R.xwoba(r.xwoba), dec: 3 },
    ].filter(c => c.v != null) };
  };
  return { kind: "pitcher", prepare: prep, resolve };
}

// ═══════════════════════════════════════════════════════════
// Spectacular Catch, weighted by opportunity (build_of_catch.py: Savant catch probability, his outfield totals):
//   5-star and 4-star catch rates pulled toward the league rate by CATCH_K chances: (catches + K x league) / (chances + K)
//   hard catches above average: catches on 4- and 5-star chances minus the league rate x his chances (grows with chances)
const CATCH_K = 10;
const catchOf = (ctx, e) => { const p = ctx.ofc.get(e.id), L = ctx.ofcLeague; return p && L && (p["5"][1] + p["4"][1]) > 0 ? { p, L } : null; };
const catchRate = s => (ctx, e) => { const x = catchOf(ctx, e); if (!x) return null; const [c, n] = x.p[s];
  return raw(100 * (c + CATCH_K * x.L[s]) / (n + CATCH_K)); };
const catchComps = [
  comp("c5w", "5-star catch% (weighted by chances)", catchRate("5"), { unit: "%" }),
  comp("c4w", "4-star catch% (weighted by chances)", catchRate("4"), { unit: "%" }),
  comp("hcaa", "Hard catches above average", (ctx, e) => { const x = catchOf(ctx, e); if (!x) return null;
    return raw(["5", "4"].reduce((t, s) => t + x.p[s][0] - x.L[s] * x.p[s][1], 0)); }),
];

// desc: one short sentence on what the badge is; inputs: what goes into it, in plain words (hover card and gallery).
// pt: false = no playing-time pull (counting-stat badges); fielding never has one.
export const BADGES = [
  // ── hitting ──
  { id: "flawless", name: "Flawless", group: "hitting",
    desc: "The complete hitter, with no holes.", inputs: ["Power", "Contact", "Eye", "Spray production", "Production at every height", "Production on both halves", "Production vs fastballs, breaking balls and offspeed"],
    modes: { site: { kind: "hitter", prepare: prepFlawless, resolve: resolveFlawless } } },
  { id: "slugger", name: "Slugger", group: "hitting", desc: "Hits the ball hard and far.", inputs: ["xwOBAcon", "xSLG", "90th-percentile exit velo", "Avg exit velo", "Barrel%", "HR", "Contact-quality xRV"],
    modes: { site: { kind: "hitter", comps: [
      comp("xwobacon", "xwOBAcon", (ctx, e) => C(e.row.categories, "xwOBACON"), { dec: 3 }),
      comp("xslg", "xSLG", (ctx, e) => C(e.row.categories, "xSLG"), { dec: 3 }),
      comp("ev90", "90th pct EV", (ctx, e) => C(e.row.categories, "90th % EV")),
      comp("ev", "Avg EV", (ctx, e) => C(e.row.categories, "Avg Exit Velocity")),
      comp("brl", "Barrel%", (ctx, e) => C(e.row.categories, "Barrel %")),
      comp("hr", "HR", (ctx, e) => raw(ctx.cntH.get(e.id)?.hr), { dec: 0 }),
      comp("cq", "Contact quality xRV", (ctx, e) => X(ctx, e.id, "Contact Quality")),
    ] } } },
  { id: "spray_pull", exclusive: "spray", name: "Pull Hitter", group: "hitting", icon: "spray", iconVariant: "pull",
    desc: "Does his damage to the pull side.", inputs: ["Pull-side run value", "Pull-side xRV", "Edge over the other fields"],
    modes: { site: { kind: "hitter", prepare: prepSpray, resolve: sprayDir("pull") } } },
  { id: "spray_middle", exclusive: "spray", name: "Up the Middle", group: "hitting", icon: "spray", iconVariant: "middle",
    desc: "Does his damage up the middle.", inputs: ["Center-field run value", "Center-field xRV", "Edge over the other fields"],
    modes: { site: { kind: "hitter", prepare: prepSpray, resolve: sprayDir("middle") } } },
  { id: "spray_oppo", exclusive: "spray", name: "Oppo Hitter", group: "hitting", icon: "spray", iconVariant: "oppo",
    desc: "Does his damage the other way.", inputs: ["Opposite-field run value", "Opposite-field xRV", "Edge over the other fields"],
    modes: { site: { kind: "hitter", prepare: prepSpray, resolve: sprayDir("oppo") } } },
  { id: "spray_balanced", exclusive: "spray", name: "Balanced Spray", group: "hitting", icon: "spray", iconVariant: "balanced",
    desc: "Produces to all fields.", inputs: ["Run value and xRV to every field", "How evenly it's spread"],
    modes: { site: { kind: "hitter", prepare: prepSpray, resolve: sprayBalanced } } },
  { id: "bat_to_ball", name: "Bat-to-Ball", group: "hitting", desc: "Puts the bat on the ball.", inputs: ["Whiff%", "Zone contact%", "K%", "Whiff xRV"],
    modes: { site: { kind: "hitter", comps: [
      comp("whiff", "Whiff%", (ctx, e) => C(e.row.categories, "Whiff %")),
      comp("zcon", "Z-Contact%", (ctx, e) => C(e.row.categories, "Z-Contact%")),
      comp("k", "K%", (ctx, e) => C(e.row.categories, "K%")),
      comp("wxrv", "Whiff xRV", (ctx, e) => X(ctx, e.id, "Whiff")),
    ] } } },
  { id: "dead_red", name: "Dead Red", group: "hitting",
    desc: "Hits the fastball.", inputs: ["Run value per 100 fastballs", "xRV on fastballs"],
    modes: { site: { kind: "hitter", needAll: true, comps: pitchGroupComps("fb", "Fastball", "fastballs") } } },
  { id: "spin_savant", name: "Spin Savant", group: "hitting",
    desc: "Hits the breaking ball.", inputs: ["Run value per 100 breaking balls", "xRV on breaking balls"],
    modes: { site: { kind: "hitter", needAll: true, comps: pitchGroupComps("bb", "Breaking", "breaking balls") } } },
  { id: "changeup_crusher", name: "Changeup Crusher", group: "hitting",
    desc: "Hits the changeup and splitter.", inputs: ["Run value per 100 offspeed pitches", "xRV on offspeed pitches"],
    modes: { site: { kind: "hitter", needAll: true, comps: pitchGroupComps("os", "Offspeed", "offspeed pitches") } } },
  { id: "eagle_eye", name: "Eagle Eye", group: "hitting", desc: "Lays off bad pitches.", inputs: ["Chase%", "Chase xRV", "BB%"],
    modes: { site: { kind: "hitter", comps: [
      comp("chase", "Chase%", (ctx, e) => C(e.row.categories, "Chase %")),
      comp("cxrv", "Chase xRV", (ctx, e) => X(ctx, e.id, "Chase")),
      comp("bb", "BB%", (ctx, e) => C(e.row.categories, "BB%")),
    ] } } },
  { id: "batted_ball", name: "Batted Ball", group: "hitting", variants: { liner: "Line-Drive Machine", fly: "Launch Pad", ground: "Ground Force" },
    desc: "Stands out for one kind of batted ball.", inputs: ["Share of that batted-ball type", "Hard-hit% on it", "Avg exit velo"],
    modes: { site: { kind: "hitter", prepare: prepBattedBall, resolve: resolveBattedBall } } },
  { id: "zone_high", exclusive: "height", name: "High-Ball Hitter", group: "hitting", icon: "height", iconVariant: "high",
    desc: "Does damage up in the zone.", inputs: ["xRV on the upper half", "Edge over the lower half"],
    modes: { site: zoneBadge(HEIGHT, "a", HN) } },
  { id: "zone_low", exclusive: "height", name: "Low-Ball Hitter", group: "hitting", icon: "height", iconVariant: "low",
    desc: "Does damage down in the zone.", inputs: ["xRV on the lower half", "Edge over the upper half"],
    modes: { site: zoneBadge(HEIGHT, "b", HN) } },
  { id: "zone_heights", exclusive: "height", name: "All-Heights Hitter", group: "hitting", icon: "height", iconVariant: "both",
    desc: "No hole up or down.", inputs: ["xRV on both halves", "How close the two are"],
    modes: { site: zoneBadge(HEIGHT, "both", HN) } },
  { id: "zone_inner", exclusive: "side", name: "Inner-Half Hitter", group: "hitting", icon: "side", iconVariant: "inner",
    desc: "Handles the inside pitch.", inputs: ["xRV on the inner half", "Edge over the outer half"],
    modes: { site: zoneBadge(SIDE, "a", SN) } },
  { id: "zone_outer", exclusive: "side", name: "Outer-Half Hitter", group: "hitting", icon: "side", iconVariant: "outer",
    desc: "Covers the outside pitch.", inputs: ["xRV on the outer half", "Edge over the inner half"],
    modes: { site: zoneBadge(SIDE, "b", SN) } },
  { id: "zone_halves", exclusive: "side", name: "Both-Halves Hitter", group: "hitting", icon: "side", iconVariant: "both",
    desc: "Covers the whole plate.", inputs: ["xRV on both halves", "How close the two are"],
    modes: { site: zoneBadge(SIDE, "both", SN) } },
  { id: "hitting_mastery", comingSoon: true, name: "Hitting Mastery", group: "hitting", desc: "Elite at the plate.",
    inputs: ["Batting runs", "Batting runs per 600 PA"], modes: {} },

  // ── baserunning ──
  { id: "base_thief", comingSoon: true, name: "Base Thief", group: "baserunning", desc: "Steals bases, and safely.",
    inputs: ["SB", "SB%", "Steal runs"], modes: {} },
  { id: "extra_base", comingSoon: true, name: "Extra-Base Taker", group: "baserunning", desc: "Takes the extra base.",
    inputs: ["Advances on hits", "Advances on outs", "Speed on advances"], modes: {} },

  // ── fielding ──
  { id: "strike_stealer", name: "Strike Stealer", group: "fielding", positions: CA, desc: "Frames pitches into strikes.", inputs: ["Framing runs (Statcast, DRS, BP)", "Shadow-zone strike rate"],
    modes: { site: { kind: "fielder", comps: ["framing", "shadow_strike", "bp_frm", "drs_rsz"].map(fc) } } },
  { id: "rocket_arm", name: "Rocket Arm", group: "fielding", positions: CA, desc: "Shuts down the running game.", inputs: ["Pop time", "Arm strength", "Caught-stealing runs (Statcast, DRS, BP)"],
    modes: { site: { kind: "fielder", comps: ["pop_time", "arm_strength", "csaa", "bp_tr", "bp_sr", "frv_throwing", "drs_rsb"].map(fc) } } },
  { id: "brick_wall", name: "Brick Wall", group: "fielding", positions: CA, desc: "Keeps balls in the dirt in front of him.", inputs: ["Blocks above average", "Blocking runs"],
    modes: { site: { kind: "fielder", comps: ["blocks", "bp_blk"].map(fc) } } },
  { id: "soft_hands", name: "Soft Hands", group: "fielding", positions: ["1B"], desc: "Saves throws at first base.", inputs: ["Receiving runs", "Scoops"],
    modes: { site: { kind: "fielder", comps: ["frv_receiving", "scoops"].map(fc) } } },
  { id: "fielding_drs", name: "SIS Standout", group: "fielding", positions: IF, desc: "A standout by Sports Info Solutions.", inputs: ["DRS", "DRS range", "DRS double plays"],
    modes: { site: { kind: "fielder", comps: ["drs", "drs_rpm", "drs_rgdp"].map(fc) } } },
  { id: "fielding_oaa", name: "Statcast Standout", group: "fielding", positions: IF, desc: "A standout by Statcast.", inputs: ["OAA in every direction", "Fielding run value", "Range, arm and double-play runs"],
    modes: { site: { kind: "fielder", comps: ["oaa", "oaa_in", "oaa_back", "oaa_left", "oaa_right", "frv", "frv_range", "frv_arm", "frv_dp"].map(fc) } } },
  { id: "fielding_drp", name: "Prospectus Standout", group: "fielding", positions: IF, desc: "A standout by Baseball Prospectus.", inputs: ["DRP", "Range defense added", "Throwing runs"],
    modes: { site: { kind: "fielder", comps: ["drp", "rda", "thr"].map(fc) } } },
  { id: "dp_master", name: "Double-Play Master", group: "fielding", positions: MI3, desc: "Turns two.", inputs: ["Double-play runs from every system"],
    modes: { site: { kind: "fielder", comps: ["frv_dp", "drs_rgdp"].map(fc) } } },
  { id: "of_range", name: "Range", group: "fielding", positions: OF, desc: "Covers ground in the outfield.", inputs: ["OAA", "Catch rate", "Range runs (Statcast, DRS, BP)"],
    modes: { site: { kind: "fielder", comps: ["oaa", "frv_range", "drs_rpm", "rda", "oaa_success"].map(fc) } } },
  { id: "of_arm", name: "Cannon", group: "fielding", positions: OF, desc: "Throws runners out from the outfield.", inputs: ["Arm strength", "Arm runs (Statcast, DRS, BP)"],
    modes: { site: { kind: "fielder", comps: ["arm_strength", "frv_arm", "drs_rarm", "thr"].map(fc) } } },
  { id: "jump", name: "Jump", group: "fielding", positions: OF, desc: "Gets a great first step.", inputs: ["Feet covered vs average in the first 3 seconds"],
    modes: { site: { kind: "fielder", comps: [comp("jump", "jump", (ctx, e) => C(e.cats, "jump"))] } } },
  { id: "spectacular", name: "Spectacular Catch", group: "fielding", positions: OF, desc: "Makes the hard catches, and gets the chances.", inputs: ["5-star and 4-star catch rates, weighted by chances", "Hard catches above average"],
    modes: { site: { kind: "fielder", comps: catchComps } } },

  // ── pitching ──
  { id: "contact_suppressor", name: "Contact Suppressor", group: "pitching", desc: "Gives up weak contact.", inputs: ["xwOBAcon allowed", "xSLGcon allowed", "Barrel% allowed", "HR/FB"],
    modes: {
      site: { kind: "pitcher", comps: [
        comp("xwobacon", "xwOBAcon allowed", (ctx, e) => raw(ctx.simV(e.id, "xwobacon_allowed")), { lower: true, dec: 3 }),
        comp("xslgcon", "xSLGcon allowed", (ctx, e) => raw(ctx.simV(e.id, "xslgcon_allowed")), { lower: true, dec: 3 }),
        comp("brl", "Barrel% allowed", (ctx, e) => C(e.row.categories, "Barrel%")),
        comp("hrfb", "HR/FB", (ctx, e) => raw(ctx.cntP.get(e.id)?.hr_fb), { lower: true, unit: "%" }),
      ] } } },
  { id: "whiffs", name: "Whiff Artist", group: "pitching", desc: "Misses bats.", inputs: ["K%", "Whiff%"],
    modes: { site: { kind: "pitcher", comps: [
      comp("k", "K%", (ctx, e) => C(e.row.categories, "K%")),
      comp("whiff", "Whiff%", (ctx, e) => C(e.row.categories, "Whiff%")),
    ] } } },
  { id: "stuff", name: "Stuff", group: "pitching", pm: true, desc: "Nasty raw pitch quality.", inputs: ["Stuff+"],
    modes: { site: { kind: "pitcher", comps: [comp("stuff", "Stuff+", (ctx, e) => raw(ctx.sim.get(e.id)?.grades?.stuff_plus), { dec: 0 })] } } },
  { id: "command", name: "Command", group: "pitching", desc: "Puts the ball where he wants.", inputs: ["Location+", "BB%", "Zone%"],
    modes: { site: { kind: "pitcher", comps: [
      comp("loc", "Location+", (ctx, e) => raw(ctx.sim.get(e.id)?.grades?.loc_plus), { dec: 0 }),
      comp("bb", "BB%", (ctx, e) => C(e.row.categories, "BB%")),
      comp("zone", "Zone%", (ctx, e) => raw(ctx.simV(e.id, "zone_pct")), { unit: "%" }),
    ] } } },
  { id: "deception", name: "Deception", group: "pitching", desc: "Fools hitters.", inputs: ["CSW%", "Tunnel+", "Chase% induced"],
    modes: { site: { kind: "pitcher", comps: [
      comp("csw", "CSW%", (ctx, e) => raw(ctx.simV(e.id, "csw_pct")), { unit: "%" }),
      comp("tun", "Tunnel+", (ctx, e) => raw(ctx.sim.get(e.id)?.grades?.tun_plus), { dec: 0 }),
      comp("chase", "Chase% induced", (ctx, e) => C(e.row.categories, "Chase%")),
    ] } } },
  { id: "fb_mastery", name: "Fastball Mastery", group: "pitching", pm: true, desc: "Elite fastballs (four-seam, sinker, cutter).", inputs: ["Pitch+", "Stuff+", "Whiff%", "xwOBA allowed"],
    modes: { site: mastery("fb") } },
  { id: "bb_mastery", name: "Breaking Ball Mastery", group: "pitching", pm: true, desc: "Elite breaking balls (slider, sweeper, curve).", inputs: ["Pitch+", "Stuff+", "Whiff%", "xwOBA allowed"],
    modes: { site: mastery("bb") } },
  { id: "os_mastery", name: "Offspeed Mastery", group: "pitching", pm: true, desc: "Elite changeups and splitters.", inputs: ["Pitch+", "Stuff+", "Whiff%", "xwOBA allowed"],
    modes: { site: mastery("os") } },
];
export const BADGE = Object.fromEntries(BADGES.map(b => [b.id, b]));

// Which badges each card shows. tab = the sidebar tab that card lives on (badges page: "Tabs found in").
export const CARDS = {
  statcast_hitter: { mode: "site", tab: "Hitters", ids: ["flawless", "slugger", "spray_pull", "spray_middle", "spray_oppo", "spray_balanced", "bat_to_ball", "eagle_eye", "dead_red", "spin_savant", "changeup_crusher", "batted_ball", "zone_high", "zone_low", "zone_heights", "zone_inner", "zone_outer", "zone_halves"] },
  fielder: { mode: "site", tab: "Fielders", ids: ["strike_stealer", "rocket_arm", "brick_wall", "soft_hands", "fielding_drs", "fielding_oaa", "fielding_drp",
                                 "dp_master", "of_range", "of_arm", "jump", "spectacular"] },
  pitcher: { mode: "site", tab: "Pitchers", ids: ["contact_suppressor", "whiffs", "command", "deception"] },
  pitch_modeling: { mode: "site", tab: "Pitchers (Pitch Modeling)", ids: ["stuff", "command", "deception", "fb_mastery", "bb_mastery", "os_mastery"] },
};

export const GROUPS = [["hitting", "Hitting"], ["baserunning", "Baserunning"], ["fielding", "Fielding"], ["pitching", "Pitching"]];


// Does this badge pull toward average for low playing time, and on what (hover card / gallery)?
export function ptLabel(def) {
  if (def.pt === false || def.comingSoon) return null;
  const kind = def.modes.site?.kind;
  return kind === "hitter" ? "Playing time (PA)" : kind === "pitcher" ? "Playing time (IP)" : null;
}
export const inputsOf = def => [...(def.inputs || []), ...(ptLabel(def) ? [ptLabel(def)] : [])];
// The sidebar tabs a badge appears on.
export const tabsOf = id => [...new Set(Object.values(CARDS).filter(c => c.ids.includes(id)).map(c => c.tab))];
