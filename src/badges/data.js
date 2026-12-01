// ═══════════════════════════════════════════════════════════
// BADGE DATA: the season files already in public/, fetched once per season and indexed by MLBAM id.
// A missing file just leaves that part empty (its badges score nobody that season).
// ═══════════════════════════════════════════════════════════

const FILES = {
  bd: s => `/baseball_data_${s}.json`,            // Statcast / FanGraphs categories with percentiles
  xrv: s => `/hitter_xrv_${s}.json`,              // hitter xRV by kind of pitch and location
  spray: s => `/hitter_spray_${s}.json`,          // hitter rv / xrv by LF / CF / RF and side
  cnt: s => `/counting_stats_${s}.json`,          // HR, SB, HR/FB
  evla: s => `/evla_${s}.json`,                   // launch-angle buckets (GB / LD / FB)
  fld: s => `/fielding_data_${s}.json`,           // fielding metrics by position, with percentiles
  sim: s => `/similarity_pitchers_${s}.json`,     // pitcher features (contact allowed, zone%, CSW%) and grades
  sw: s => `/stuff_waterfall_${s}.json`,          // Stuff+ by pitch type
  pp: s => `/pitch_plus_${s}.json`,               // Pitch+ by pitch type
  ars: s => `/pitcher_arsenal_${s}.json`,         // results by pitch type
  prv: s => `/hitter_pitch_rv_${s}.json`,         // hitter run value by pitch group (build_hitter_pitch_rv.py)
  ofc: s => `/of_catch_${s}.json`,                // outfield catches and chances by star bucket (build_of_catch.py)
};

const isJson = r => r.ok && (r.headers.get("content-type") || "").includes("json");
const cache = new Map();

function get(file) {
  if (!cache.has(file)) {
    cache.set(file, fetch(file).then(r => (isJson(r) ? r.json() : null)).catch(() => null));
  }
  return cache.get(file);
}

const seasonCache = new Map(), ready = new Map();

export function loadSeason(season) {
  const key = String(season);
  if (!seasonCache.has(key)) seasonCache.set(key, build(key).then(ctx => { ready.set(key, ctx); return ctx; }));
  return seasonCache.get(key);
}

// The season's data if it has already loaded (so a second copy of a card, e.g. the off-screen one drawn
// for a phone's PNG, has its badges on the first render).
export const peekSeason = season => ready.get(String(season)) || null;

async function build(s) {
  const names = Object.keys(FILES);
  const raw = await Promise.all(names.map(n => get(FILES[n](s))));
  const R = Object.fromEntries(names.map((n, i) => [n, raw[i]]));
  return indexSeason(s, R);
}

// R: the parsed files by FILES key.
export function indexSeason(s, R) {
  const names = Object.keys(FILES);

  const byId = (list, k = "player_id") => new Map((list || []).map(r => [Number(r[k]), r]));
  const obj = o => new Map(Object.entries(o || {}).filter(([k]) => /^\d+$/.test(k)).map(([k, v]) => [Number(k), v]));
  const sim = R.sim;
  const simIdx = Object.fromEntries((sim?.meta?.feature_keys || []).map((k, i) => [k, i]));
  const season = Number(s);

  return {
    season,
    hitters: byId(R.bd?.hitters), pitchers: byId(R.bd?.pitchers),
    xrv: obj(R.xrv), spray: obj(R.spray?.players), evla: byId(R.evla?.players), evlaLeague: R.evla?.league_avg || null,
    cntH: obj(R.cnt?.hitters), cntP: obj(R.cnt?.pitchers),
    fielders: byId(R.fld?.fielders),
    fieldLabels: Object.fromEntries((R.fld?.all_metrics || [...(R.fld?.catcher_metrics || []), ...(R.fld?.infielder_metrics || []),
      ...(R.fld?.outfielder_metrics || [])]).map(m => [m.key, m.label])),
    sim: obj(sim?.players), simIdx, simV: (id, key) => { const p = sim?.players?.[String(id)]; const i = simIdx[key]; return p && i != null ? p.v?.[i] : undefined; },
    sw: obj(R.sw), pp: obj(R.pp), ars: obj(R.ars), prv: obj(R.prv?.players), ofc: obj(R.ofc?.players), ofcLeague: R.ofc?.league || null,
    // the cards' own pool minimums (for the gallery's text; the pools themselves are the files' players)
    poolMin: { pa: R.bd?.meta?.min_pa ?? null, ip: R.bd?.meta?.min_ip ?? null, inn: R.fld?.meta?.min_innings ?? null },
    has: Object.fromEntries(names.map(n => [n, !!R[n]])),
  };
}
