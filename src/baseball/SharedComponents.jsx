import { useState, useEffect, useId, useMemo, useRef } from "react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, ReferenceLine } from "recharts";
import { useTheme } from "./ThemeContext.jsx";
import { pctHex, pctInk, readableOnCard } from "../ui/colorScale.js";
import PercentileBoxes from "../ui/PercentileBoxes.jsx";
import HEADSHOTS from "./headshotMap.json";
import CURRENT_TEAMS from "./currentTeams.json";
import { LATEST_MLB_SEASON } from "../nav/navConfig.js";
import { CHRISTMAS, HolidayHeadshot, HolidayLogo, CardBorderLights } from "../holiday/Christmas.jsx";

// ── Percentile colors ──
// Built on the site-wide scale in src/ui/colorScale.js. `binColor` is smooth (it
// follows the scale exactly); BIN_COLORS keeps the old bin names, each set to the
// scale at its bin's midpoint, for legends and the few places that name a bin.
const BIN_MID = { "0-10": 5, "10-25": 17.5, "25-45": 35, "45-55": 50, "55-75": 65, "75-90": 82.5, "90-100": 95 };
export const BIN_COLORS = Object.fromEntries(Object.entries(BIN_MID).map(([k, p]) => [k, pctHex(p, false)]));
export const pctToBin = (p) => {
  if (p == null || !isFinite(p)) return "NA";
  if (p >= 90) return "90-100"; if (p >= 75) return "75-90";
  if (p >= 55) return "55-75";  if (p >= 45) return "45-55";
  if (p >= 25) return "25-45";  if (p >= 10) return "10-25";
  return "0-10";
};
// Numbers on every card (percentiles, stat values, chart ticks) — the Pliant
// face the Summaries stat bar and pitch table use, always bold.
export const NUM_FONT = "'Pliant', sans-serif";
export const NUM_WEIGHT = 700;

export const binColor = (p) => (p == null || !isFinite(p) ? "#333" : pctHex(p, false));
export const textOnBin = (p) => (p == null || !isFinite(p) ? "#aaa" : pctInk(p, false));

// ── Projection deltas (projected − last season) ──
// Read from the card's display strings so the change carries the stat's own units
// and decimals. Shaded with the percentile bins by how big the change is relative to
// the spread of changes across all projected hitters: red = up, blue = down.
const _deltaNum = (s) => {
  const v = parseFloat(String(s ?? "").replace("\u2212", "-").replace(/[^0-9.+-]/g, ""));
  return isFinite(v) ? v : null;
};
const _rawDelta = (cat) => {
  if (!cat?.last) return null;
  const a = _deltaNum(cat.display), b = _deltaNum(cat.last.display);
  return a == null || b == null ? null : a - b;
};
export function deltaSpread(cats) {
  const ds = cats.map(_rawDelta).filter(d => d != null);
  if (ds.length < 10) return null;
  const rms = Math.sqrt(ds.reduce((acc, d) => acc + d * d, 0) / ds.length);
  return rms > 0 ? rms : null;
}
export function projDelta(cat, spread) {
  const raw = _rawDelta(cat);
  if (raw == null || spread == null) return null;
  const dec = (String(cat.display).split(".")[1] || "").length;
  const d = +raw.toFixed(dec);
  let txt = Math.abs(d).toFixed(dec);
  if (dec === 3 && txt.startsWith("0.")) txt = txt.slice(1);
  const p = Math.max(0, Math.min(100, 50 + 20 * d / spread));
  return {
    text: `${d > 0 ? "+" : d < 0 ? "\u2212" : "\u00b1"}${txt}`,
    color: pctToBin(p) === "45-55" ? null : binColor(p),
  };
}

// ── Projected-card "Show" setting (shared by the cards and the Movers board) ──
// Every projected value is stored as history + age + model ("parts"): history is
// league average plus the regressed blend of the player's own seasons, age is the
// aging curve, model is what iSwing+ / Stuff+ add. Each view builds up from his
// record, so every view stays near the projection (a thin last season never fills
// the card); the bar and percentile rank it against last season's players, and the
// line under it is its change vs last season.
//   Full projection   history + age + model   (the actual projection)
//   History           history                 (his stats alone, no age or model)
//   History + age     history + age
//   History + model   history + model
export const PROJ_VIEWS = [
  { id: "full",    label: "Full projection", short: "2027P",     adds: ["age", "model"] },
  { id: "history", label: "History",         short: "History",   adds: [] },
  { id: "age",     label: "History + age",   short: "+ Age",     adds: ["age"] },
  { id: "model",   label: "History + model", short: "+ Model",   adds: ["model"] },
];
const PROJ_VIEW_KEY = "ptet-proj-view";
const PROJ_VIEW_EVENT = "ptet-proj-view";
const readProjView = (fallback) => {
  try { const v = localStorage.getItem(PROJ_VIEW_KEY); return PROJ_VIEWS.some(x => x.id === v) ? v : fallback; }
  catch { return fallback; }
};

// One remembered setting; changing it on a card also changes the board, and back.
export function useProjView(fallback = "full") {
  const [view, setView] = useState(() => readProjView(fallback));
  useEffect(() => {
    const on = (e) => setView(e.detail);
    window.addEventListener(PROJ_VIEW_EVENT, on);
    return () => window.removeEventListener(PROJ_VIEW_EVENT, on);
  }, []);
  const set = (v) => {
    try { localStorage.setItem(PROJ_VIEW_KEY, v); } catch { /* storage blocked */ }
    window.dispatchEvent(new CustomEvent(PROJ_VIEW_EVENT, { detail: v }));
  };
  return [view, set];
}

export function ProjViewSelect({ value, onChange, style }) {
  const { theme: t } = useTheme();
  return (
    <select value={value} onChange={e => onChange(e.target.value)} title="Which parts of the projection to show"
      style={{ padding: "6px 10px", background: t.inputBg, color: t.textSecondary, border: `1px solid ${t.inputBorder}`,
               borderRadius: 6, fontSize: 12, fontFamily: "inherit", ...style }}>
      {PROJ_VIEWS.map(v => <option key={v.id} value={v.id}>Show: {v.label}</option>)}
    </select>
  );
}

// Percentile pools (last season's values per stat) for a projection season, read
// once from the projection file's meta.
const _poolCache = new Map();
export function useProjPools(season) {
  const isProj = typeof season === "string" && season.endsWith("P");
  const [pools, setPools] = useState(null);
  useEffect(() => {
    if (!isProj) { setPools(null); return; }
    let alive = true;
    if (!_poolCache.has(season)) {
      _poolCache.set(season, fetch(`/baseball_data_${season}.json`).then(r => (r.ok ? r.json() : null))
        .then(d => d && {
          hitters: d.meta?.pools || {}, xrv: d.meta?.xrv_pools || {},
          pitchers: d.pitcher_meta?.pools || {}, grades: d.pitcher_meta?.grade_pools || {},
          hitterLower: new Set(d.meta?.lower_better || []),
          pitcherLower: new Set(d.pitcher_meta?.lower_better || []),
        }).catch(() => null));
    }
    _poolCache.get(season).then(p => { if (alive) setPools(p); });
    return () => { alive = false; };
  }, [season, isProj]);
  return pools;
}

const _scaleOf = (cat) => {
  const shown = _deltaNum(cat.display), raw = Number(cat.value);
  return raw && shown != null && Math.abs(shown / raw) > 50 ? 100 : 1;   // K% etc. stored as fractions
};
const _decOf = (cat) => (String(cat.display).split(".")[1] || "").length;
// A raw value written the way this stat's card value is (".281", "28.0", "+5.2").
function _formatLike(cat, raw) {
  const dec = _decOf(cat);
  let s = (raw * _scaleOf(cat)).toFixed(dec);
  const d = String(cat.display);
  if (d.startsWith(".") || d.startsWith("-.")) s = s.replace(/^(-?)0\./, "$1.");
  if (d.startsWith("+") && !s.startsWith("-")) s = `+${s}`;
  return s;
}

export const projViewDef = (view) => PROJ_VIEWS.find(x => x.id === view) || PROJ_VIEWS[0];

function _ecdf(pool, x, lowerBetter) {
  if (!Array.isArray(pool) || !pool.length || x == null || !isFinite(x)) return null;
  let lo = 0, hi = pool.length;                                  // count of pool values < x
  while (lo < hi) { const m = (lo + hi) >> 1; if (pool[m] < x) lo = m + 1; else hi = m; }
  const p = (lo / pool.length) * 100;
  return Math.round((lowerBetter ? 100 - p : p) * 10) / 10;
}

const _fmtSigned = (cat, x) => {
  const dec = _decOf(cat);
  const d = +x.toFixed(dec);
  let txt = Math.abs(d).toFixed(dec);
  if (dec === 3 && txt.startsWith("0.")) txt = txt.slice(1);
  return `${d > 0 ? "+" : d < 0 ? "−" : "±"}${txt}`;
};

// Last season's value in the stat's raw units (what the parts are stored in).
const _lastRaw = (cat) => {
  if (!cat?.last) return null;
  if (cat.last.value != null && isFinite(Number(cat.last.value))) return Number(cat.last.value);
  const shown = _deltaNum(cat.last.display);
  return shown == null ? null : shown / _scaleOf(cat);
};

// What the card shows for one projected stat under a view:
//   { display, pctile, line, value, added }   value/line/added in display units;
//   line = change vs last season, added = what the view adds on top of his history
// pool = last season's values (raw units) for the percentile.
export function projShow(cat, view, pool, lowerBetter = false) {
  if (!cat) return null;
  const v = projViewDef(view);
  const lastShown = cat.last ? _deltaNum(cat.last.display) : null;
  if (v.id === "full") {
    const shown = _deltaNum(cat.display);
    const pp = cat.parts, histShown = pp ? _deltaNum(_formatLike(cat, Number(pp.history))) : null;
    return { display: cat.display, pctile: cat.pctile, value: shown,
             line: lastShown == null || shown == null ? null : shown - lastShown,
             added: shown == null || histShown == null ? null : shown - histShown };
  }
  const pp = cat.parts;
  if (!pp) return { display: "—", pctile: null, line: null, value: null, added: null };
  const hist = Number(pp.history);
  const raw = hist + v.adds.reduce((a, k) => a + Number(pp[k] || 0), 0);
  const display = _formatLike(cat, raw);
  const shown = _deltaNum(display);
  const histShown = _deltaNum(_formatLike(cat, hist));
  return { display, pctile: _ecdf(pool, raw, lowerBetter), value: shown,
           line: lastShown == null || shown == null ? null : shown - lastShown,
           added: shown == null || histShown == null ? null : shown - histShown };
}

// Spread of a view's change lines across players — sets how deep each line is shaded.
export function adjSpread(cats, view) {
  const ds = cats.map(c => projShow(c, view)?.line).filter(d => d != null && isFinite(d));
  if (ds.length < 10) return null;
  const rms = Math.sqrt(ds.reduce((acc, d) => acc + d * d, 0) / ds.length);
  return rms > 0 ? rms : null;
}

// Fire (up) / ice (down) shade for a number, scaled by `spread`; null near zero.
export function projShade(x, spread) {
  if (x == null || !isFinite(x) || !spread) return null;
  const p = Math.max(0, Math.min(100, 50 + 20 * x / spread));
  return pctToBin(p) === "45-55" ? null : binColor(p);
}

// {text, color} for the small line under a value: its change vs last season.
// Nothing for "Model" on a stat with no model layer.
export function projLine(cat, shown, view, spread) {
  const v = shown?.line;
  if (v == null || !isFinite(v) || spread == null) return null;
  const d = +v.toFixed(_decOf(cat));
  if (view === "model" && d === 0 && !(Number(cat?.parts?.model) || 0)) return null;
  return { text: _fmtSigned(cat, v), color: projShade(d, spread) };
}

// ── MLB team primary colors (all known abbreviation variants) ──
export const MLB_TEAM_PRIMARY = {
  // Standard + Fangraphs/Savant variants
  ARI: "#A71930", AZ:  "#A71930",              // Arizona
  ATL: "#CE1141",                              // Atlanta
  BAL: "#DF4601",                              // Baltimore
  BOS: "#BD3039",                              // Boston
  CHC: "#0E3386",                              // Cubs
  CWS: "#27251F", CHW: "#27251F",              // White Sox
  CIN: "#C6011F",                              // Cincinnati
  CLE: "#00385D",                              // Cleveland
  COL: "#33006F",                              // Colorado
  DET: "#0C2340",                              // Detroit
  HOU: "#002D62",                              // Houston
  KC:  "#004687", KCR: "#004687",              // Kansas City
  LAA: "#BA0021",                              // Angels
  LAD: "#005A9C",                              // Dodgers
  MIA: "#00A3E0",                              // Miami
  MIL: "#FFC52F",                              // Milwaukee
  MIN: "#002B5C",                              // Minnesota
  NYM: "#002D72",                              // Mets
  NYY: "#003087",                              // Yankees
  OAK: "#003831", ATH: "#003831",              // Athletics
  PHI: "#E81828",                              // Philadelphia
  PIT: "#FDB827",                              // Pittsburgh
  SD:  "#2F241D", SDP: "#2F241D",              // San Diego
  SEA: "#0C2C56",                              // Seattle
  SF:  "#FD5A1E", SFG: "#FD5A1E",              // San Francisco
  STL: "#C41E3A",                              // St. Louis
  TB:  "#092C5C", TBR: "#092C5C",              // Tampa Bay
  TEX: "#003278",                              // Texas
  TOR: "#134A8E",                              // Toronto
  WSH: "#AB0003", WSN: "#AB0003",              // Washington

  // AAA affiliates → parent org color
  SWB: "#003087",                              // Scranton/WB RailRiders → NYY
  WOR: "#BD3039",                              // Worcester Red Sox → BOS
  BUF: "#134A8E",                              // Buffalo Bisons → TOR
  DUR: "#092C5C",                              // Durham Bulls → TB
  NOR: "#DF4601",                              // Norfolk Tides → BAL
  CLB: "#00385D",                              // Columbus Clippers → CLE
  STP: "#002B5C",                              // St. Paul Saints → MIN
  CLT: "#27251F",                              // Charlotte Knights → CWS
  TOL: "#0C2340",                              // Toledo Mud Hens → DET
  OMA: "#004687",                              // Omaha Storm Chasers → KC
  SUG: "#002D62", SL:  "#002D62",             // Sugar Land Space Cowboys → HOU
  TAC: "#0C2C56",                              // Tacoma Rainiers → SEA
  SLC: "#BA0021",                              // Salt Lake Bees → LAA
  RR:  "#003278",                              // Round Rock Express → TEX
  LV:  "#003831",                              // Las Vegas Aviators → ATH
  SYR: "#002D72",                              // Syracuse Mets → NYM
  GWN: "#CE1141",                              // Gwinnett Stripers → ATL
  LHV: "#E81828",                              // Lehigh Valley IronPigs → PHI
  JAX: "#00A3E0",                              // Jacksonville Jumbo Shrimp → MIA
  ROC: "#AB0003",                              // Rochester Red Wings → WSH
  IOW: "#0E3386",                              // Iowa Cubs → CHC
  MEM: "#C41E3A",                              // Memphis Redbirds → STL
  NAS: "#FFC52F",                              // Nashville Sounds → MIL
  IND: "#FDB827",                              // Indianapolis Indians → PIT
  LOU: "#C6011F",                              // Louisville Bats → CIN
  OKC: "#005A9C",                              // Oklahoma City Baseball Club → LAD
  RNO: "#A71930",                              // Reno Aces → ARI
  EP:  "#2F241D", ELP: "#2F241D",             // El Paso Chihuahuas → SD
  SAC: "#FD5A1E",                              // Sacramento River Cats → SF
  ABQ: "#33006F",                              // Albuquerque Isotopes → COL
};

// ── MLB team secondary colors — used where a team's primary is black/white ──
export const MLB_TEAM_SECONDARY = {
  ARI: "#E3D4AD", AZ:  "#E3D4AD",
  ATL: "#13274F",
  BAL: "#27251F",
  BOS: "#0C2340",
  CHC: "#CC3433",
  CWS: "#C4CED4", CHW: "#C4CED4",
  CIN: "#27251F",
  CLE: "#E50022",
  COL: "#C4CED4",
  DET: "#FA4616",
  HOU: "#EB6E1F",
  KC:  "#BD9B60", KCR: "#BD9B60",
  LAA: "#003263",
  LAD: "#EF3E42",
  MIA: "#EF3340",
  MIL: "#12284B",
  MIN: "#D31145",
  NYM: "#FF5910",
  NYY: "#C4CED3",
  OAK: "#EFB21E", ATH: "#EFB21E",
  PHI: "#002D72",
  PIT: "#27251F",
  SD:  "#FFC425", SDP: "#FFC425",
  SEA: "#005C5C",
  SF:  "#27251F", SFG: "#27251F",
  STL: "#0C2340",
  TB:  "#8FBCE6", TBR: "#8FBCE6",
  TEX: "#C0111F",
  TOR: "#1D2D5C",
  WSH: "#14225A", WSN: "#14225A",
};

// Near-black (dark AND nearly colorless — so navy stays navy) or near-white.
function isBlackOrWhite(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
  return (hi < 0x40 && hi - lo < 24) || lo > 0xE0;
}

// Team color for chart marks: the primary, unless it's black or white
// (White Sox, Padres brown-black), then the secondary.
export function teamMarkColor(team) {
  const primary = MLB_TEAM_PRIMARY[team];
  if (!primary) return null;
  return isBlackOrWhite(primary) ? (MLB_TEAM_SECONDARY[team] || primary) : primary;
}

export function hexLuminance(hex) {
  return [hex.slice(1,3), hex.slice(3,5), hex.slice(5,7)].reduce((sum, h, i) => {
    const c = parseInt(h, 16) / 255;
    const lin = c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    return sum + lin * [0.2126, 0.7152, 0.0722][i];
  }, 0);
}

// Blend hex toward another hex by w (0..1).
export function mixHex(hex, toward, w) {
  const a = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const b = [1, 3, 5].map(i => parseInt(toward.slice(i, i + 2), 16));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * w).toString(16).padStart(2, "0")).join("");
}

// ── "new" label for everything driven by the current iSwing+ model ──
// Flip to false to retire every iSwing+ "new" label at once.
export const SHOW_ISWING_NEW = true;

export function NewBadge({ style }) {
  const { theme: t } = useTheme();
  return (
    <div style={{
      fontSize: 9, fontWeight: 800, fontStyle: "italic", letterSpacing: "0.04em",
      color: t.accent, lineHeight: 1, marginTop: 2, textTransform: "none", ...style,
    }}>new</div>
  );
}

// public/iswing_meta.json (written by iswing_update.py) lists the seasons scored
// by the current model; the "new" label only shows on those seasons.
let _iswingMetaPromise = null;
function loadISwingMeta() {
  if (!_iswingMetaPromise) {
    _iswingMetaPromise = fetch("/iswing_meta.json")
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return _iswingMetaPromise;
}

export function useISwingNew(season) {
  const [seasons, setSeasons] = useState(null);
  useEffect(() => {
    if (!SHOW_ISWING_NEW) return;
    let alive = true;
    loadISwingMeta().then(m => { if (alive) setSeasons(Array.isArray(m?.seasons) ? m.seasons.map(Number) : []); });
    return () => { alive = false; };
  }, []);
  return SHOW_ISWING_NEW && !!seasons && seasons.includes(Number(season));
}

// ── Player bio hook — fetches age/height/weight/hand/birthplace from MLB API ──
export function useBio(playerId) {
  const [bio, setBio] = useState(null);
  useEffect(() => {
    if (!playerId) return;
    setBio(null);
    fetch(`/mlb-api/api/v1/people/${playerId}?fields=people,id,currentAge,height,weight,batSide,pitchHand,birthCity,birthStateProvince,birthCountry`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { const p = d?.people?.[0]; if (p) setBio(p); })
      .catch(() => {});
  }, [playerId]);
  return bio;
}

export function buildBioSubtitle(bio, hand) {
  if (!bio) return null;
  const parts = [];
  if (bio.currentAge) parts.push(`Age ${bio.currentAge}`);
  if (bio.height) parts.push(bio.height);
  if (bio.weight) parts.push(`${bio.weight} lbs`);
  if (hand === "bats" && bio.batSide?.code) parts.push(`Bats: ${bio.batSide.code}`);
  if (hand === "throws" && bio.pitchHand?.code) parts.push(`Throws: ${bio.pitchHand.code}`);
  const city = bio.birthCity || "";
  const state = bio.birthStateProvince || "";
  const country = bio.birthCountry || "";
  const place = city ? (state ? `${city}, ${state}` : country && country !== "USA" ? `${city}, ${country}` : city) : "";
  if (place) parts.push(place);
  return parts.join(" · ") || null;
}

// ── MLB Team ID mapping (for logos) ──

// Strip diacritics for accent-insensitive matching
export const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Fuzzy name key: strip accents, periods, commas, Jr/Sr suffixes, extra spaces
const nameKey = s => norm(s).replace(/[.\-,]/g, "").replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, " ").trim();

// Fuzzy lookup into an object by normalized name
export function fuzzyLookup(obj, name) {
  if (!obj || !name) return undefined;
  // Try exact match first
  if (obj[name] !== undefined) return obj[name];
  // Normalize and search
  const key = nameKey(name);
  for (const [k, v] of Object.entries(obj)) {
    if (nameKey(k) === key) return v;
  }
  return undefined;
}

// All known abbreviation variants → MLB team ID.
// MLB Stats API, FanGraphs, and Savant don't agree on every code, so we map them all.
export const TEAM_IDS = {
  // AL East
  BAL: 110, BOS: 111, NYY: 147, TB: 139, TBR: 139, TBD: 139, TOR: 141,
  // AL Central
  CHW: 145, CWS: 145, CLE: 114, DET: 116, KC: 118, KCR: 118, MIN: 142,
  // AL West
  HOU: 117, LAA: 108, ANA: 108, OAK: 133, ATH: 133, SEA: 136, TEX: 140,
  // NL East
  ATL: 144, MIA: 146, FLA: 146, NYM: 121, PHI: 143, WSH: 120, WSN: 120, WAS: 120, MON: 120,
  // NL Central
  CHC: 112, CIN: 113, MIL: 158, PIT: 134, STL: 138,
  // NL West
  ARI: 109, AZ: 109, COL: 115, LAD: 119, SD: 135, SDP: 135, SF: 137, SFG: 137,
};

// Normalize: trim, uppercase, strip dots ("S.F." → "SF").
const normAbbr = (s) => (s || "").toString().trim().toUpperCase().replace(/\./g, "");

// MLB's own headshots. During the lockout (from 2026-12-02) img.mlbstatic.com answers
// 200 with the same placeholder for every player, so <img onError> never fires and the
// initials stay hidden. Flip back to true once MLB restores player photos.
const MLB_PHOTOS_LIVE = false;

// `px`: requested image size (213 default; the big card headers ask for 300 so the
// headshot stays sharp on high-DPI screens). Only MLB and ESPN images scale; the
// Baseball-Reference copies are a fixed 120×180.
// Without MLB: FanGraphs' 250×250 headshot (through the /fg-photos rewrite, since that
// host sends no CORS header and the PNG export fetches images), else Baseball-Reference's
// copy of the studio headshot, else ESPN's, else null (callers show initials). The map
// is built by build_headshots.py.
export function getHeadshotUrl(playerId, px = 213) {
  if (!playerId) return null;
  if (MLB_PHOTOS_LIVE) {
    return `/mlb-photos/mlb-photos/image/upload/d_people:generic:headshot:67:current.png/w_${px},h_${px},c_thumb,g_face,q_auto:best/v1/people/${playerId}/headshot/67/current`;
  }
  const id = String(playerId);
  const f = HEADSHOTS.f?.[id];
  // (650×650 "large" for the big holiday headers, which show the photo much bigger)
  if (f) return `/fg-photos/${/^\d+$/.test(f) ? `nobg_${px > 300 ? "large" : "small"}_${f}.png` : f}`;
  const b = HEADSHOTS.b[id];
  if (b) {
    // "hash" | "hash_suffix" | "dir/hash[_suffix]"; the folder is normally the hash's first character
    const [dir, file] = b.includes("/") ? b.split("/") : [b[0], b];
    return `https://www.baseball-reference.com/req/${HEADSHOTS.v}/images/headshots/${dir}/${file.includes("_") ? file : `${file}_mlbam`}.jpg`;
  }
  const e = HEADSHOTS.e[id];
  if (e) return `https://a.espncdn.com/combiner/i?img=/i/headshots/mlb/players/full/${e}.png&w=${px}`;
  return null;
}

// Keeps the face in frame when a portrait (Baseball-Reference) or wide (ESPN) photo
// is cropped into a round avatar.
export const HEADSHOT_IMG_STYLE = { width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 0%" };

// ─── A player's team now ───────────────────────────────────
// Season files carry the team a player finished that season with, so anyone traded or
// signed since then kept his old logo and colors. currentTeams.json (built daily by
// build_current_teams.py from MLB's rosters) has the team each MLB player is on now; it
// replaces the data's team on the projection and newest seasons. Older seasons keep the
// team the player had that year.
const MLB_ABBR_BY_ID = {
  108: "LAA", 109: "AZ", 110: "BAL", 111: "BOS", 112: "CHC", 113: "CIN", 114: "CLE", 115: "COL",
  116: "DET", 117: "HOU", 118: "KC", 119: "LAD", 120: "WSH", 121: "NYM", 133: "ATH", 134: "PIT",
  135: "SD", 136: "SEA", 137: "SF", 138: "STL", 139: "TB", 140: "TEX", 141: "TOR", 142: "MIN",
  143: "PHI", 144: "ATL", 145: "CWS", 146: "MIA", 147: "NYY", 158: "MIL",
};
const isCurrentSeason = (season) => season == null || season === ""
  || String(season).endsWith("P") || parseInt(season, 10) >= parseInt(LATEST_MLB_SEASON, 10);

// → { team, teamId }: the current team for current-season cards, else the one given.
export function currentTeamOf(playerId, team, teamId, season) {
  if (playerId && isCurrentSeason(season)) {
    const id = CURRENT_TEAMS.t?.[String(playerId)];
    if (MLB_ABBR_BY_ID[id] && TEAM_IDS[normAbbr(team)] !== id) return { team: MLB_ABBR_BY_ID[id], teamId: id };
  }
  return { team, teamId };
}

// Logo for a player's current team on current-season lists (search options etc.).
export function getPlayerLogoUrl(playerId, team, teamId, season) {
  const c = currentTeamOf(playerId, team, teamId, season);
  return getLogoUrl(c.team, c.teamId);
}

// Resolve a team logo URL. Tries the abbreviation map first, then falls back
// to teamId — which works for ANY team id (MLB, AAA, WBC) since the logo
// endpoint is just /mlb-logos/v1/team/{id}/spots/128.
// Pass teamId whenever you have it; it makes the lookup bulletproof.
export function getLogoUrl(teamAbbr, teamId) {
  const tid = TEAM_IDS[normAbbr(teamAbbr)] ?? (teamId || null);
  if (!tid) return null;
  return `/mlb-logos/v1/team/${tid}/spots/128`;
}


// ═══════════════════════════════════════════════════════════
// PERCENTILE BOX ROW (the MLB cards' percentile rows)
// ═══════════════════════════════════════════════════════════
// The NHL-style 100-box strip (src/ui/PercentileBoxes.jsx) with the same props as
// BubblePercentileBar, so either can be dropped in.
export function PercentileBoxRow({ badge = false, ...props }) {
  return <PercentileBoxes {...props} badge={badge ? <NewBadge /> : null} />;
}

// ═══════════════════════════════════════════════════════════
// BUBBLE PERCENTILE BAR (kept for the NHL "Bars" switch and the soccer tab)
// ═══════════════════════════════════════════════════════════

export function BubblePercentileBar({ label, pctile, display, labelWidth = 110, badge = false, delta = null }) {
  const { theme: t } = useTheme();
  const hasValue = pctile != null && isFinite(pctile);
  const barWidth = hasValue ? Math.max(3, pctile) : 0;
  const bubbleSize = 26;
  const barHeight = 22;
  const color = binColor(pctile);
  const txtColor = textOnBin(pctile);

  return (
    <div style={{
      display: "flex", alignItems: "center", marginBottom: 6, width: "100%", gap: 8,
    }}>
      {/* Label */}
      <div style={{
        width: labelWidth, textAlign: "right", fontSize: 11, fontWeight: 500,
        color: t.text, flexShrink: 0, lineHeight: 1.2,
      }}>
        {label}
        {badge && <NewBadge />}
      </div>

      {/* Bar track + bubble */}
      <div style={{
        flex: 1, position: "relative", height: bubbleSize + 2,
        display: "flex", alignItems: "center",
      }}>
        {/* Track background */}
        <div style={{
          position: "absolute", left: 0, right: 0,
          top: "50%", transform: "translateY(-50%)",
          height: barHeight, background: t.inputBg,
          borderRadius: 4, border: `1px solid ${t.inputBorder}`,
        }} />

        {/* Filled bar */}
        {hasValue && (
          <div style={{
            position: "absolute", left: 0,
            top: "50%", transform: "translateY(-50%)",
            width: `${barWidth}%`, height: barHeight,
            background: `linear-gradient(90deg, ${color}cc, ${color})`,
            borderRadius: 4,
            transition: "width 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94)",
          }} />
        )}

        {/* Bubble */}
        {hasValue && (
          <div style={{
            position: "absolute",
            left: `${barWidth}%`,
            top: "50%",
            transform: "translate(-50%, -50%)",
            width: bubbleSize, height: bubbleSize,
            borderRadius: "50%",
            background: color,
            border: `2px solid ${t.bg}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: "0 1px 4px rgba(0,0,0,0.5)",
            transition: "left 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94)",
            zIndex: 2,
          }}>
            <span style={{
              fontSize: 10, fontWeight: 800,
              color: txtColor,
              fontFamily: NUM_FONT,
              lineHeight: 1,
            }}>
              {Math.round(pctile)}
            </span>
          </div>
        )}

        {/* N/A state */}
        {!hasValue && (
          <div style={{
            position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)",
            fontSize: 10, color: t.textFaintest, fontStyle: "italic",
          }}>
            N/A
          </div>
        )}
      </div>

      {/* Raw value */}
      <div style={{
        width: 48, textAlign: "right", fontSize: 11, fontWeight: NUM_WEIGHT,
        color: hasValue ? t.textSecondary : t.textFaintest,
        fontFamily: NUM_FONT, whiteSpace: "nowrap",
        flexShrink: 0,
      }}>
        {display || "—"}
        {delta && (
          <div style={{
            fontSize: 8.5, fontStyle: "italic", fontWeight: 600, lineHeight: 1, marginTop: 1,
            // the deepest blue bin is unreadable as text on a dark card — lift it there
            color: readableOnCard(delta.color, t),
          }}>
            {delta.text}
          </div>
        )}
      </div>
    </div>
  );
}


// ═══════════════════════════════════════════════════════════
// PLAYER HEADER
// ═══════════════════════════════════════════════════════════

// player_id → resolved team id (or null), cached for the session so each
// player is looked up at most once.
const _fallbackTeamIdCache = new Map();

// Resolve a player's current team id from the MLB Stats API. Used only as a
// fallback when the pipeline data carries no team (IL stints / AAA options
// strip the abbreviation), so the card still shows a logo. Prefers the MLB
// parent org when the player is on a minor-league roster.
export function useFallbackTeamId(playerId, needed) {
  const [tid, setTid] = useState(() => _fallbackTeamIdCache.get(playerId) ?? null);
  useEffect(() => {
    if (!needed || !playerId) return;
    if (_fallbackTeamIdCache.has(playerId)) { setTid(_fallbackTeamIdCache.get(playerId)); return; }
    setTid(null); // clear any prior player's value while we resolve
    let alive = true;
    fetch(`/mlb-api/api/v1/people/${playerId}?hydrate=currentTeam`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        const ct = d?.people?.[0]?.currentTeam;
        const id = ct?.parentOrgId || ct?.id || null;
        _fallbackTeamIdCache.set(playerId, id);
        if (alive) setTid(id);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [playerId, needed]);
  return tid;
}

// Card / Summary banner: headshot · name + subtitle · team logo (or WBC flag).
// size "lg" (default) for full cards and Summaries, "md" for the narrow 460 px panels.
// Optional: bgColor (e.g. a minor leaguer's parent-org color), logo (a URL to use, or
// null for none; omitted = the team's logo), flag (an emoji shown when there's no logo).
const HEADER_SIZES = {
  lg: { img: 100, logo: 100, name: 35, sub: 16, init: 30, pad: "18px 24px 16px", gap: 20, px: 300 },
  md: { img: 80,  logo: 80,  name: 26, sub: 13.5, init: 24, pad: "14px 18px 12px", gap: 14, px: 213 },
};

export function PlayerHeader({ name, team: dataTeam, teamId: dataTeamId, season, playerId, subtitle, size = "lg", bgColor: bgOverride, logo: logoProp, flag = null }) {
  const S = HEADER_SIZES[size] || HEADER_SIZES.lg;
  // A logo passed in (game Summaries: the team in that game) keeps its team; otherwise
  // the player's current team on current-season cards.
  const { team, teamId } = logoProp !== undefined ? { team: dataTeam, teamId: dataTeamId }
    : currentTeamOf(playerId, dataTeam, dataTeamId, season);
  const headshot = getHeadshotUrl(playerId, CHRISTMAS ? 650 : S.px);
  const directLogo = logoProp !== undefined ? logoProp : getLogoUrl(team, teamId);
  const fallbackTeamId = useFallbackTeamId(playerId, logoProp === undefined && !directLogo);
  const logo = directLogo || (logoProp === undefined ? getLogoUrl(null, fallbackTeamId) : null);

  const bgColor = bgOverride || MLB_TEAM_PRIMARY[team] || "#1e293b";
  const light = hexLuminance(bgColor) > 0.179;
  const textColor = light ? "#111111" : "#ffffff";
  const subColor = light ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.75)";
  const ringColor = light ? "rgba(0,0,0,0.2)" : "rgba(255,255,255,0.25)";
  const initColor = light ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.2)";
  const initials = name ? name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2) : "";

  // Christmas season: big headshot standing on the header's bottom edge, Santa hats on
  // the player and the logo, lights around the logo and the card (src/holiday/Christmas.jsx).
  if (CHRISTMAS) {
    const [pt, , pb] = S.pad.split(" ").map(parseFloat);
    return (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: S.pad, gap: S.gap, background: bgColor, position: "relative",
      }}>
        <CardBorderLights />
        <div style={{ alignSelf: "flex-end", marginBottom: -pb, marginTop: -pt + 6, display: "flex", alignItems: "flex-end" }}>
          <HolidayHeadshot key={headshot || "none"} src={headshot} height={Math.round(S.img * 1.75)} initials={initials} ring={ringColor}
            hatColor={MLB_TEAM_PRIMARY[team] || bgOverride} hatTrim={MLB_TEAM_SECONDARY[team]} />
        </div>
        <div style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
          <div style={{ fontSize: S.name, fontWeight: 800, color: textColor, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
            {name}
          </div>
          <div style={{ fontSize: S.sub, color: subColor, marginTop: Math.round(S.sub * 0.5), letterSpacing: "0.05em", fontStyle: "italic", fontWeight: 600, textTransform: "uppercase" }}>
            {subtitle || `${team ? `${team} | ` : ""}${season} Season`}
          </div>
        </div>
        {logo ? (
          <HolidayLogo src={logo} alt={team} size={S.logo} onError={e => { e.target.style.display = "none"; }}
            hatColor={MLB_TEAM_PRIMARY[team] || bgOverride} hatTrim={MLB_TEAM_SECONDARY[team]} />
        ) : (
          <div style={{ width: S.logo, height: S.logo, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {flag ? <span style={{ fontSize: Math.round(S.logo * 0.62), lineHeight: 1 }}>{flag}</span> : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: S.pad, gap: S.gap, background: bgColor,
    }}>
      {/* Headshot */}
      <div style={{
        width: S.img, height: S.img, borderRadius: "50%", background: ringColor,
        overflow: "hidden", border: `3px solid ${ringColor}`, flexShrink: 0, position: "relative",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <span style={{ fontSize: S.init, fontWeight: 700, color: initColor, position: "absolute" }}>
          {name ? name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2) : ""}
        </span>
        {headshot && (
          // key: a new <img> per player, so the previous player's photo never lingers
          // while the next one loads (the initials show instead)
          <img key={headshot} src={headshot} alt=""
            style={{ ...HEADSHOT_IMG_STYLE, position: "relative", zIndex: 1 }}
            onError={e => { e.target.style.display = "none"; }}
          />
        )}
      </div>

      {/* Name + subtitle */}
      <div style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
        <div style={{ fontSize: S.name, fontWeight: 800, color: textColor, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
          {name}
        </div>
        <div style={{ fontSize: S.sub, color: subColor, marginTop: Math.round(S.sub * 0.5), letterSpacing: "0.05em", fontStyle: "italic", fontWeight: 600, textTransform: "uppercase" }}>
          {subtitle || `${team ? `${team} | ` : ""}${season} Season`}
        </div>
      </div>

      {/* Logo (or flag) */}
      <div style={{ width: S.logo, height: S.logo, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {logo ? (
          <img src={logo} alt={team}
            style={{ width: S.logo, height: S.logo, objectFit: "contain", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.4))" }}
            onError={e => { e.target.style.display = "none"; }}
          />
        ) : flag ? (
          <span style={{ fontSize: Math.round(S.logo * 0.62), lineHeight: 1 }}>{flag}</span>
        ) : null}
      </div>
    </div>
  );
}


// ═══════════════════════════════════════════════════════════
// TREND CHART
// ═══════════════════════════════════════════════════════════

export function TrendChart({ data, metricLabel, metricKey }) {
  const { theme: t } = useTheme();
  if (!data || data.length < 2) return null;

  const sorted = [...data]
    .filter(d => d[metricKey] != null)
    .sort((a, b) => a.season - b.season);

  if (sorted.length < 2) return null;

  return (
    <div style={{ padding: "8px 12px 0" }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: t.textMuted, textAlign: "center", marginBottom: 4 }}>
        {metricLabel} — 3-Year Trend
      </div>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={sorted} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={t.cardBorder} />
          <XAxis
            dataKey="season" tick={{ fill: t.textMuted, fontSize: 11, fontFamily: NUM_FONT, fontWeight: NUM_WEIGHT }}
            tickLine={false} axisLine={{ stroke: t.divider }}
          />
          <YAxis
            tick={{ fill: t.textFaint, fontSize: 10, fontFamily: NUM_FONT, fontWeight: NUM_WEIGHT }} tickLine={false}
            axisLine={false} width={36}
          />
          <Line
            type="monotone" dataKey={metricKey}
            stroke="#f59e0b" strokeWidth={2.5}
            dot={{ r: 4, fill: "#f59e0b", stroke: t.headerBg, strokeWidth: 2 }}
          />
          <ReferenceLine y={0} stroke={t.textFaintest} strokeDasharray="4 4" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}


// ═══════════════════════════════════════════════════════════
// METRIC SELECTOR (for trend chart)
// ═══════════════════════════════════════════════════════════

export function MetricSelector({ metrics, selected, onChange }) {
  const { theme: t } = useTheme();
  return (
    <div style={{ padding: "4px 16px 8px", display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ fontSize: 10, color: t.textFaint }}>Trend:</span>
      <select
        value={selected}
        onChange={e => onChange(e.target.value)}
        style={{
          padding: "3px 8px", background: t.inputBg, border: `1px solid ${t.inputBorder}`,
          borderRadius: 4, color: t.textSecondary, fontSize: 11, outline: "none",
          fontFamily: "inherit",
        }}
      >
        {metrics.map(m => (
          <option key={m.label} value={m.label}>{m.label}</option>
        ))}
      </select>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// PNG EXPORT HELPERS
// ═══════════════════════════════════════════════════════════

export async function convertImagesForCapture(container) {
  const imgs = [...container.querySelectorAll("img")];
  const originals = [];
  await Promise.allSettled(imgs.map(async (img) => {
    if (!img.src || img.src.startsWith("data:") || !img.naturalWidth) return;
    try {
      const resp = await fetch(img.src);
      const blob = await resp.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      originals.push({ img, orig: img.src });
      img.src = dataUrl;
    } catch (e) { /* skip failed images */ }
  }));
  await new Promise(r => setTimeout(r, 150));
  return originals;
}

export function restoreImages(originals) {
  originals.forEach(({ img, orig }) => { img.src = orig; });
}

// True for phones/tablets, where a programmatic <a download> is ignored and we
// must hand the PNG to the OS share sheet instead. iPadOS 13+ reports as desktop
// Safari on "MacIntel", so detect it via touch points.
export function isMobileDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  if (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

// Deliver a finished canvas to the user as a PNG. Desktop browsers get a normal
// file download; mobile browsers (where <a download> silently does nothing) get
// the Web Share sheet with the image file, so the user can "Save Image" to
// Photos or share it. Falls back to a download if sharing isn't available.
export async function exportCanvasAsPng(canvas, filename) {
  const blob = await new Promise(res => { try { canvas.toBlob(res, "image/png"); } catch { res(null); } });
  const triggerDownload = (href, revoke) => {
    const link = document.createElement("a");
    link.download = filename;
    link.href = href;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(href), 10000);
  };

  if (blob && isMobileDevice() && typeof navigator !== "undefined" && navigator.canShare) {
    const file = new File([blob], filename, { type: "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;                       // shared/saved successfully
      } catch (e) {
        if (e && e.name === "AbortError") return;   // user dismissed the sheet
        // otherwise fall through to a download attempt
      }
    }
  }

  if (blob) {
    triggerDownload(URL.createObjectURL(blob), true);
  } else {
    // Oversized canvases can make toBlob return null — last-ditch data URL.
    triggerDownload(canvas.toDataURL("image/png"), false);
  }
}

// Escape one CSV cell (RFC 4180): quote if it contains a comma, quote, CR or LF.
function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Deliver a table as a CSV file. `rows` is an array of arrays; the first row is
// the header. Same mobile/desktop delivery as exportCanvasAsPng: desktop gets a
// download, mobile (where <a download> is ignored) gets the OS share sheet.
export async function exportRowsAsCsv(rows, filename) {
  const csv = "﻿" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");  // BOM so Excel reads UTF-8
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const triggerDownload = () => {
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = filename; link.href = href;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  };
  if (isMobileDevice() && typeof navigator !== "undefined" && navigator.canShare) {
    const file = new File([blob], filename, { type: "text/csv" });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }  // else fall through to download
    }
  }
  triggerDownload();
}

export async function saveCardAsPng(cardRef, filename) {
  if (!cardRef.current) return;
  const originals = await convertImagesForCapture(cardRef.current);
  // If the card is wrapped in a <FitToWidth> scaler (so it fits mobile without
  // clipping), neutralize that ancestor's transform for the capture only.
  // html2canvas sizes its output from the element's on-screen (post-transform)
  // rect, so a scaled ancestor would otherwise shrink the PNG. Restored in finally.
  const fit = cardRef.current.closest("[data-ptet-fit]");
  const prevTransform = fit ? fit.style.transform : "";
  if (fit) fit.style.transform = "none";
  let canvas = null;
  try {
    const html2canvas = (await import("html2canvas")).default;
    canvas = await html2canvas(cardRef.current, {
      backgroundColor: "#0d0d0d", scale: 2, logging: false,
      // The site-wide body letter-spacing (-0.01em) makes html2canvas split every
      // text node into single characters and place each from the browser's
      // per-character rects, which iOS Safari reports unreliably (letters spread
      // apart, spaces dropped). Zero it in the capture clone so ordinary text is
      // drawn word by word; labels with their own tracking keep it.
      onclone: (doc) => {
        doc.body.style.letterSpacing = "0px";
        // Elements marked capture-only (e.g. a player header a side panel hides on
        // the site) are revealed in the clone so they appear in the PNG only.
        doc.querySelectorAll("[data-ptet-capture-only]").forEach(el => { el.style.display = ""; });
      },
    });
  } catch (e) {
    console.error("Capture failed:", e);
  } finally {
    if (fit) fit.style.transform = prevTransform;
    restoreImages(originals);
  }
  if (canvas) await exportCanvasAsPng(canvas, filename);
}


// ═══════════════════════════════════════════════════════════
// SEARCHABLE PLAYER SELECT — one search box for every tab
// Options: string[] or {value, label, sublabel?, image?, logo?}[]. onChange(value, opt).
// A styled list (headshot · name · sub-label · team logo) opens under the box; typing
// filters it (accent-insensitive, prefix matches first, sub-label/team too), ↑/↓ move,
// Enter picks, Esc closes, and leaving the box without a valid pick reverts it. Always
// in the site font, and it fills the free space in its row.
// ═══════════════════════════════════════════════════════════
const SITE_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const MAX_SHOWN = 50;

function initialsOf(label) {
  const parts = String(label).replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function OptionAvatar({ src, label, t }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [src]);
  const box = { width: 28, height: 28, borderRadius: "50%", flexShrink: 0, overflow: "hidden",
                background: t.inputBg, border: `1px solid ${t.cardBorder}`, display: "flex",
                alignItems: "center", justifyContent: "center" };
  return (
    <span style={box}>
      {src && !bad
        ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)}
            style={HEADSHOT_IMG_STYLE} />
        : <span style={{ fontSize: 10, fontWeight: 700, color: t.textMuted }}>{initialsOf(label)}</span>}
    </span>
  );
}

function HighlightMatch({ text, q }) {
  if (!q) return text;
  const i = norm(text).indexOf(q);
  if (i < 0) return text;
  return <>{text.slice(0, i)}<strong>{text.slice(i, i + q.length)}</strong>{text.slice(i + q.length)}</>;
}

export function SearchableSelect({
  value, options = [], onChange, style, placeholder = "Search…",
  panelMinWidth = 0, panelAlign = "left",   // e.g. a narrow box in the nav bar opens a wider list to its left
}) {
  const { theme: t } = useTheme();
  const isObjOpts = options.length > 0 && typeof options[0] === "object";
  const opts = useMemo(() => options.map(o => (isObjOpts
    ? { ...o, label: String(o.label), n: norm(String(o.label)), ns: norm(String(o.sublabel || "")) }
    : { value: o, label: String(o), n: norm(String(o)), ns: "" })), [options, isObjOpts]);
  const byLabel = useMemo(() => new Map(opts.map(o => [o.label, o])), [opts]);
  const currentLabel = isObjOpts ? (opts.find(o => o.value === value)?.label || "") : (value || "");

  const [draft, setDraft] = useState(currentLabel);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listRef = useRef(null);
  const listId = useId();
  useEffect(() => { setDraft(currentLabel); }, [currentLabel]);

  const q = draft === currentLabel ? "" : norm(draft.trim());
  const matches = useMemo(() => {
    if (!q) return opts.slice(0, MAX_SHOWN);
    const starts = [], words = [], rest = [];
    for (const o of opts) {
      if (o.n.startsWith(q)) starts.push(o);
      else if (o.n.includes(" " + q)) words.push(o);
      else if (o.n.includes(q) || o.ns.includes(q)) rest.push(o);
      if (starts.length >= MAX_SHOWN) break;
    }
    return [...starts, ...words, ...rest].slice(0, MAX_SHOWN);
  }, [opts, q]);
  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => {
    const el = listRef.current?.children?.[hi];
    if (open && el?.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }, [hi, open]);

  const commit = (o) => {
    if (!o) return false;
    setDraft(o.label);
    setOpen(false);
    if (isObjOpts) onChange?.(o.value, o); else onChange?.(o.label);
    return true;
  };

  // Width/flex sizing goes on the wrapper so the box can fill its row; the rest styles the input.
  const { minWidth, maxWidth, width, flex, fontFamily: _ignoredFont, ...inputStyle } = style || {};
  const anyImages = opts.some(o => o.image || o.logo);

  return (
    <div style={{ position: "relative", flex: flex || "1 1 280px", minWidth: minWidth ?? 220,
                  maxWidth: maxWidth ?? "100%", width: width ?? "auto", fontFamily: SITE_FONT }}>
      <input
        role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={open && matches[hi] ? `${listId}-${hi}` : undefined}
        value={draft}
        onFocus={e => { setOpen(true); e.target.select(); }}
        onChange={e => {
          const v = e.target.value;
          setDraft(v); setOpen(true);
          if (byLabel.has(v)) commit(byLabel.get(v));
        }}
        onBlur={() => {
          setOpen(false);
          if (!byLabel.has(draft)) setDraft(currentLabel);
        }}
        onKeyDown={e => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") {
            e.preventDefault();
            if (byLabel.has(draft) && !open) { commit(byLabel.get(draft)); return; }
            if (commit(matches[hi] || matches[0])) e.currentTarget.blur();
          } else if (e.key === "Escape") { setOpen(false); setDraft(currentLabel); e.currentTarget.blur(); }
        }}
        placeholder={placeholder}
        style={{ outline: "none", ...inputStyle, width: "100%", boxSizing: "border-box", fontFamily: SITE_FONT }}
      />
      {open && matches.length > 0 && (
        <div ref={listRef} id={listId} role="listbox"
          style={{ position: "absolute", top: "calc(100% + 4px)", zIndex: 1000, minWidth: panelMinWidth,
                   ...(panelAlign === "right" ? { right: 0, left: panelMinWidth ? "auto" : 0 } : { left: 0, right: panelMinWidth ? "auto" : 0 }),
                   width: panelMinWidth ? "max(100%, " + panelMinWidth + "px)" : undefined,
                   maxHeight: 8 * 44, overflowY: "auto", background: t.cardBg, color: t.text,
                   border: `1px solid ${t.cardBorder}`, borderRadius: 8, boxShadow: `0 10px 28px ${t.shadow || "rgba(0,0,0,0.35)"}`,
                   padding: 4, fontFamily: SITE_FONT, textAlign: "left" }}>
          {matches.map((o, i) => (
            <div key={`${o.value}-${i}`} id={`${listId}-${i}`} role="option" aria-selected={i === hi}
              onMouseDown={e => { e.preventDefault(); commit(o); }}
              onMouseEnter={() => setHi(i)}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: anyImages ? "6px 10px" : "7px 10px",
                       borderRadius: 6, cursor: "pointer", minHeight: anyImages ? 40 : 28,
                       background: i === hi ? `${t.accent}26` : "transparent" }}>
              {anyImages && <OptionAvatar src={o.image} label={o.label} t={t} />}
              <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: t.text, whiteSpace: "nowrap",
                              overflow: "hidden", textOverflow: "ellipsis" }}>
                  <HighlightMatch text={o.label} q={q} />
                </div>
                {o.sublabel && (
                  <div style={{ fontSize: 11, color: t.textMuted, whiteSpace: "nowrap", overflow: "hidden",
                                textOverflow: "ellipsis" }}>{o.sublabel}</div>
                )}
              </div>
              {o.logo && <img src={o.logo} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = "none"; }}
                style={{ width: 22, height: 22, objectFit: "contain", flexShrink: 0 }} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
