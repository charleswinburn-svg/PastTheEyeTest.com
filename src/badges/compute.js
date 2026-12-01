import { BADGE, CARDS, PCT, POOLS, ranker } from "./catalog.js";
import { MIN_POOL, TIER_ORDER, tierFor } from "./tiers.js";
import { POOL_LABEL } from "./catalog.js";

// ═══════════════════════════════════════════════════════════
// SCORING: for one badge in one season and data mode, every player's composite score (the mean of his component
// percentiles), re-ranked within the pool, and his tier. Pools and percentile formulas are the cards' own (catalog.js).
//   - a component with an existing percentile uses the card's; otherwise its raw value is ranked within the pool with
//     the card's formula
//   - a component nobody in the pool has (e.g. a 2026-only metric in 2024) is left out of that season's badge
//   - a player needs at least half of the remaining components to be scored
//   - pitchers are ranked within their role (starters / relievers); fielders within their position
//   - playing time: hitter and pitcher composites are pulled toward 50 by K / (PA or IP + K) (catalog.js PT_K)
// Results are cached per season and badge.
// ═══════════════════════════════════════════════════════════

const cache = new Map();
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

export function specFor(def) {
  return def.modes?.site ? ["site", def.modes.site] : [null, null];
}

export function scoreBadge(ctx, def) {
  const [m, spec] = specFor(def);
  if (!spec) return new Map();
  const ck = `${ctx.season}|${def.id}`;
  if (cache.has(ck)) return cache.get(ck);
  const fielding = spec.kind === "fielder";
  const method = fielding ? "fld" : "site";      // the card's percentile formula
  let pool = POOLS[spec.kind](ctx, def.positions);
  if (spec.filter) pool = pool.filter(e => spec.filter(ctx, e));        // a badge with its own qualifier (Base Thief)
  // pitchers rank within their role, fielders within their position (like the fielder card)
  const groupKey = spec.groupBy || (fielding ? (e => e.pos) : spec.kind === "pitcher" ? (e => e.role) : null);
  const groups = groupKey ? Object.values(pool.reduce((g, e) => ((g[groupKey(e)] ||= []).push(e), g), {})) : [pool];
  const out = new Map();

  for (const grp of groups) {
    const prep = spec.prepare ? spec.prepare(ctx, grp) : null;
    const rows = [];
    for (const e of grp) {
      let r;
      if (spec.resolve) r = spec.resolve(ctx, e, prep);
      else {
        r = { variant: null, comps: spec.comps.map(c => {
          const g = c.get(ctx, e);
          const label = c.label === c.key && ctx.fieldLabels?.[c.key] ? ctx.fieldLabels[c.key] : c.label;
          return { key: c.key, label, lower: !!c.lower, dec: c.dec, unit: c.unit, ...(g || { v: null, p: null, missing: true }) };
        }) };
      }
      if (r && r.comps?.length) rows.push({ e, ...r });
    }
    // rank raw values component by component within the pool, with the card's formula
    const keys = [...new Set(rows.flatMap(r => r.comps.filter(c => c.p == null && c.v != null).map(c => c.key)))];
    for (const k of keys) {
      const lower = rows.find(r => r.comps.find(c => c.key === k))?.comps.find(c => c.key === k)?.lower;
      const rk = ranker(rows.map(r => r.comps.find(c => c.key === k && c.p == null)?.v), lower, method);
      for (const r of rows) for (const c of r.comps) if (c.key === k && c.p == null && c.v != null) { c.p = rk(c.v); c.ranked = true; }
    }
    const avail = new Set(rows.flatMap(r => r.comps.filter(c => c.p != null).map(c => c.key)));
    for (const r of rows) {
      const usable = r.comps.filter(c => avail.has(c.key));
      const ps = usable.filter(c => c.p != null).map(c => c.p);
      r.comps = usable;
      r.composite = r.composite != null ? r.composite
        : usable.length && ps.length >= (spec.needAll ? usable.length : Math.ceil(usable.length / 2)) ? mean(ps) : null;
      // playing time: less of it pulls the score toward average (fielding and counting-stat badges skip this)
      if (r.composite != null && !fielding && def.pt !== false && r.e.pt != null && r.e.ptK) {
        r.ptWeight = r.e.pt / (r.e.pt + r.e.ptK);
        r.composite = 50 + (r.composite - 50) * r.ptWeight;
      }
    }
    const valid = rows.filter(r => r.composite != null);
    const n = valid.length;
    if (n < MIN_POOL) continue;
    const sorted = valid.map(r => r.composite).sort((a, b) => a - b);
    // Legendary goes to the top players who can earn the badge (a gated player can't take a Legendary slot)
    const okSorted = valid.filter(r => r.eligible !== false).map(r => r.composite).sort((a, b) => b - a);
    const okRank = c => okSorted.filter(v => v > c).length + 1;
    for (const r of valid) {
      let lo = 0, hi = n; while (lo < hi) { const md = (lo + hi) >> 1; if (sorted[md] < r.composite) lo = md + 1; else hi = md; }
      let eq = lo; while (eq < n && sorted[eq] === r.composite) eq++;
      // one stat and no playing-time pull: the badge percentile is the card's own number for it
      const pct = r.comps.length === 1 && r.ptWeight == null && r.composite === r.comps[0].p ? r.comps[0].p : PCT[method](lo, eq, n, false);
      const rank = n - eq + 1;
      // a badge can gate on one of its parts (spray: his share that way must be above the median)
      out.set(r.e.key, { id: def.id, playerId: r.e.id, pos: r.e.pos || null, variant: r.variant || null, note: r.note || null,
                         tier: r.eligible === false ? null : tierFor(pct, okRank(r.composite), n), pct, rank, n, composite: r.composite, comps: r.comps, mode: m,
                         pool: fielding ? `fielders at ${r.e.pos}` : groupKey ? POOL_LABEL[groupKey(r.e)] || "qualified players" : "qualified players",
                         role: r.e.role || null,
                         gated: r.eligible === false ? r.gate : null });
    }
  }
  cache.set(ck, out);
  return out;
}

// Every badge one player earns on one card (best position per fielding badge), best tier first.
export function badgesFor(ctx, card, playerId) {
  const cfg = CARDS[card];
  if (!cfg || !ctx) return [];
  const id = Number(playerId), out = [];
  for (const bid of cfg.ids) {
    const def = BADGE[bid];
    const res = scoreBadge(ctx, def);
    let best = null;
    for (const r of res.values()) {
      if (r.playerId !== id || !r.tier) continue;
      if (!best || TIER_ORDER.indexOf(r.tier) < TIER_ORDER.indexOf(best.tier) || (r.tier === best.tier && r.pct > best.pct)) best = r;
    }
    if (best) out.push(best);
  }
  out.sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || b.pct - a.pct);
  // one badge per exclusive group on a card (spray; zone height; zone side): his strongest by tier, then percentile
  const seen = new Set();
  return out.filter(b => { const g = BADGE[b.id].exclusive; if (!g) return true; if (seen.has(g)) return false; seen.add(g); return true; });
}

// Holders of one badge at one tier (gallery).
export function holders(ctx, def, tiers) {
  return [...scoreBadge(ctx, def).values()].filter(r => tiers.includes(r.tier)).sort((a, b) => a.rank - b.rank || b.pct - a.pct);
}
