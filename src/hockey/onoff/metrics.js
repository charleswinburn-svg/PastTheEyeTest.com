import { useEffect, useState } from "react";
import { fetchNhl, useNhl } from "../nhlData.js";

// ═══════════════════════════════════════════════════════════
// ON/OFF DATA AND METRICS for the NHL On/Off page. The files are written by nhl_live/onoff.py into public/nhl/game_cards/onoff/:
// index.json (the seasons), <season>_index.json (each skater's teams, games and 5v5 minutes) and <season>_<TEAM>.json
// (the team's 5v5 totals in every game and each skater's 5v5 totals with him on the ice). Everything here is 5v5.
// Off ice is the team's totals less his, in every game the team played (the ones he missed included); a player who
// changed teams in a season counts each team from the game after his last with the one before.
// ═══════════════════════════════════════════════════════════

const DIR = "game_cards/onoff";
export const KEYS = ["toi", "xgf", "xga", "gf", "ga", "cf", "ca", "ff", "fa", "sf", "sa", "hdf", "hda"];
const K = Object.fromEntries(KEYS.map((k, i) => [k, i]));

const per60 = (n, s) => (s[K.toi] > 0 ? (s[K[n]] / s[K.toi]) * 3600 : null);
const share = (f, a) => (f != null && a != null && f + a > 0 ? (100 * f) / (f + a) : null);
const ratio = (n, d) => (d > 0 ? n / d : null);
const shF = s => ratio(s[K.gf], s[K.sf]), shA = s => ratio(s[K.ga], s[K.sa]);
const qF = s => ratio(s[K.xgf], s[K.ff]), qA = s => ratio(s[K.xga], s[K.fa]);

// [id, name, group, value(sums), format, higher is better, a 50% line]
const P60 = "per60", PCT = "pct", RATE = "rate", XGS = "xgs";
export const METRICS = [
  ["xgf60", "Expected goals for/60", "Expected goals", s => per60("xgf", s), P60, true],
  ["xga60", "Expected goals against/60", "Expected goals", s => per60("xga", s), P60, false],
  ["xgpct", "Expected goals share", "Expected goals", s => share(s[K.xgf], s[K.xga]), PCT, true, true],
  ["gf60", "Goals for/60", "Goals", s => per60("gf", s), P60, true],
  ["ga60", "Goals against/60", "Goals", s => per60("ga", s), P60, false],
  ["gpct", "Goals share", "Goals", s => share(s[K.gf], s[K.ga]), PCT, true, true],
  ["cf60", "Corsi for/60", "Corsi", s => per60("cf", s), P60, true],
  ["ca60", "Corsi against/60", "Corsi", s => per60("ca", s), P60, false],
  ["cpct", "Corsi share", "Corsi", s => share(s[K.cf], s[K.ca]), PCT, true, true],
  ["hdf60", "High-danger chances for/60", "High-danger chances", s => per60("hdf", s), P60, true],
  ["hda60", "High-danger chances against/60", "High-danger chances", s => per60("hda", s), P60, false],
  ["hdpct", "High-danger chances share", "High-danger chances", s => share(s[K.hdf], s[K.hda]), PCT, true, true],
  ["shf", "Shooting % for", "Shooting %", s => pctOf(shF(s)), RATE, true],
  ["sha", "Shooting % against", "Shooting %", s => pctOf(shA(s)), RATE, false],
  ["shpct", "Shooting % share", "Shooting %", s => share(shF(s), shA(s)), PCT, true, true],
  ["xgsf", "Expected goals per shot for", "Shot quality", s => qF(s), XGS, true],
  ["xgsa", "Expected goals per shot against", "Shot quality", s => qA(s), XGS, false],
  ["xgspct", "Shot quality share", "Shot quality", s => share(qF(s), qA(s)), PCT, true, true],
  ["svf", "Save % for", "Save %", s => pctOf(shA(s) == null ? null : 1 - shA(s)), RATE, true],
  ["sva", "Save % against", "Save %", s => pctOf(shF(s) == null ? null : 1 - shF(s)), RATE, false],
].map(([id, name, group, value, format, higher, fifty]) => ({
  id, name, group, value, format, higher, fifty: !!fifty,
  short: / share$/.test(name) ? "share" : `${/ against/.test(name) ? "against" : "for"}${format === P60 ? "/60" : ""}`,     // its chip
}));
function pctOf(x) { return x == null ? null : 100 * x; }
export const METRIC = Object.fromEntries(METRICS.map(m => [m.id, m]));
export const GROUPS = [...new Set(METRICS.map(m => m.group))];
export const DEFAULT_METRICS = ["xgf60", "xga60", "xgpct", "hdf60", "hda60", "hdpct"];
export const MAX_PANELS = 6, MAX_PLAYERS = 3;

const DIGITS = { [P60]: 2, [PCT]: 1, [RATE]: 1, [XGS]: 3 };
export const fmt = (m, v) => (v == null || !isFinite(v) ? "–" : `${v.toFixed(DIGITS[m.format])}${m.format === PCT || m.format === RATE ? "%" : ""}`);
export const fmtDiff = (m, v) => (v == null || !isFinite(v) ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(DIGITS[m.format])}`);

// ── files ──
export function useOnOffSeasons() {
  const ix = useNhl(`${DIR}/index.json`);
  return ix.error ? [] : ix.data?.seasons ?? null;
}

// { data: { name: file }, error } once every file in `names` has loaded (data null while loading)
export function useFiles(names) {
  const key = names.join("|");
  const [state, setState] = useState({ key: null, data: null, error: null });
  useEffect(() => {
    if (!key) return;
    let live = true;
    Promise.all(key.split("|").map(n => fetchNhl(`${DIR}/${n}`)))
      .then(files => { if (live) setState({ key, data: Object.fromEntries(key.split("|").map((n, i) => [n, files[i]])), error: null }); })
      .catch(e => { if (live) setState({ key, data: null, error: e.message }); });
    return () => { live = false; };
  }, [key]);
  if (!key) return { data: {}, error: null };
  return state.key === key ? state : { data: null, error: null };
}

// Every skater in the seasons asked for: { id: { id, name, pos, team (his latest), seasons: { season: teams }, gp, toi } }
export function rosterOf(indexes, seasons) {
  const out = {};
  for (const s of seasons) {
    const ix = indexes[`${s}_index.json`];
    for (const [id, p] of Object.entries(ix?.players || {})) {
      const r = out[id] || (out[id] = { id: +id, name: p.name, pos: p.pos, seasons: {}, gp: 0, toi: 0 });
      r.name = p.name || r.name; r.pos = p.pos || r.pos;
      r.seasons[s] = p.teams; r.team = p.teams[p.teams.length - 1]; r.last = s;
      r.gp += p.gp || 0; r.toi += p.toi || 0;
    }
  }
  return out;
}

// only: one team (when several players are compared), or null for every team he played for
const teamsOf = (who, s, only) => (who?.seasons[s] || []).filter(t => !only || t === only);
export const playedFor = (who, team, seasons) => seasons.some(s => teamsOf(who, s, team).length);
export const teamFilesFor = (who, seasons, only = null) =>
  seasons.flatMap(s => teamsOf(who, s, only).map(t => `${s}_${t}.json`));

// One player's games over the seasons asked for, in order: every game of the teams he played for (each team counted
// over his time with it), { date, season, team, opp, home, played, on: totals, team: totals }.
export function timelineOf(who, seasons, files, only = null) {
  const out = [];
  for (const s of seasons) {
    const teams = teamsOf(who, s, only);
    const spans = teams.map(t => {
      const f = files[`${s}_${t}.json`];
      const mine = f?.players?.[String(who.id)]?.games || [];
      return { t, f, mine, first: mine.length ? f.games[mine[0][0]][0] : null, last: mine.length ? f.games[mine[mine.length - 1][0]][0] : null };
    }).filter(x => x.f && x.mine.length);
    spans.forEach((sp, j) => {
      const after = j > 0 ? spans[j - 1].last : null, before = j < spans.length - 1 ? spans[j + 1].first : null;
      const byIndex = new Map(sp.mine.map(r => [r[0], r.slice(1)]));
      sp.f.games.forEach((g, gi) => {
        const date = g[0];
        if ((after && date <= after) || (before && date >= before)) return;
        const on = byIndex.get(gi);
        out.push({ date, game: g[1], season: s, team: sp.t, opp: g[2], home: g[3], played: !!on, on: on || ZERO, tm: g.slice(4) });
      });
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.game - b.game));
}
const ZERO = KEYS.map(() => 0);

// sums over games [i, j] of his timeline, on and off ice; pre: prefix sums from prefixes()
export function prefixes(tl) {
  const n = KEYS.length, on = [new Float64Array(n)], tm = [new Float64Array(n)];
  for (const g of tl) {
    const a = new Float64Array(on[on.length - 1]), b = new Float64Array(tm[tm.length - 1]);
    for (let k = 0; k < n; k++) { a[k] += g.on[k]; b[k] += g.tm[k]; }
    on.push(a); tm.push(b);
  }
  return { on, tm };
}
export function sums(pre, i, j) {           // games i..j inclusive (0-based)
  const n = KEYS.length, on = new Array(n), off = new Array(n);
  for (let k = 0; k < n; k++) {
    on[k] = pre.on[j + 1][k] - pre.on[i][k];
    off[k] = pre.tm[j + 1][k] - pre.tm[i][k] - on[k];
  }
  return { on, off };
}

// the window: null (cumulative) or { n, unit: "g" | "d" }. Returns, for each game j, the first game i it covers.
export function windowStarts(tl, win) {
  const out = new Array(tl.length);
  if (!win) { out.fill(0); return out; }
  let i = 0;
  for (let j = 0; j < tl.length; j++) {
    if (win.unit === "g") i = Math.max(0, j - win.n + 1);
    else {
      const from = new Date(`${tl[j].date}T12:00:00`); from.setDate(from.getDate() - win.n + 1);
      const f = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`;
      while (tl[i].date < f) i++;
    }
    out[j] = i;
  }
  return out;
}

// a line starts once both sides have this many 5v5 minutes in it
export const minMinutes = win => (win ? 20 : 60);

// for each game of his timeline: { on, off } values of every metric asked for (null until there are enough minutes)
export function seriesOf(tl, win, metrics) {
  const pre = prefixes(tl), starts = windowStarts(tl, win), need = minMinutes(win) * 60;
  return tl.map((g, j) => {
    const { on, off } = sums(pre, starts[j], j);
    const ok = on[0] >= need, okOff = off[0] >= need;
    return Object.fromEntries(metrics.map(m => [m.id, { on: ok ? m.value(on) : null, off: okOff ? m.value(off) : null }]));
  });
}

export function totalsOf(tl) {
  const pre = prefixes(tl);
  return tl.length ? sums(pre, 0, tl.length - 1) : { on: ZERO, off: ZERO };
}

