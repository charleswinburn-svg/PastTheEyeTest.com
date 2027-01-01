// Data for the NHL tab: the JSON files the droplet's nightly run writes to public/nhl/
// (see nhl/README.md). Season files are column-oriented; toObjects() turns them into rows.
import { useEffect, useState } from "react";

export const BASE = (import.meta.env.VITE_NHL_DATA_BASE || "/nhl").replace(/\/$/, "");
const cache = new Map();

export function fetchNhl(name) {
  if (!cache.has(name)) {
    const p = fetch(`${BASE}/${name}`)
      .then(r => { if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return r.json(); })
      .catch(e => { cache.delete(name); throw e; });
    cache.set(name, p);
  }
  return cache.get(name);
}

// { data, error } for one file; `name` may be null while the caller is not ready.
export function useNhl(name) {
  const [state, setState] = useState({ name: null, data: null, error: null });
  useEffect(() => {
    if (!name) return;
    let live = true;
    fetchNhl(name)
      .then(data => { if (live) setState({ name, data, error: null }); })
      .catch(error => { if (live) setState({ name, data: null, error: error.message }); });
    return () => { live = false; };
  }, [name]);
  return state.name === name ? state : { name, data: null, error: null };
}

export function toObjects(file) {
  if (!file) return [];
  const cols = file.columns;
  return file.rows.map(r => {
    const o = {};
    for (let i = 0; i < cols.length; i++) o[cols[i]] = r[i];
    return o;
  });
}

// Games in a full regular season: 82, and 84 from 2026-27 on. Per-game views scale to this.
export const seasonGames = y => (y >= 2026 ? 84 : 82);

export const seasonLabel = y => `${y}-${String(y + 1).slice(2)}`;
export const seasonShort = y => `${String(y).slice(2)}-${String(y + 1).slice(2)}`;

// How the selected season is named on the page. A 3-year rating for the season under way is
// mostly last season's games with this season's blended in, so it reads as the two together
// ("2025-27"). Everything else is the season itself, marked while it is still being played.
export function periodLabel(y, v, inProgressSeason) {
  if (y !== inProgressSeason) return seasonLabel(y);
  return v === "3y" ? `${y - 1}-${String(y + 1).slice(2)}` : `${seasonLabel(y)} (in progress)`;
}

// ── NHL assets, through the site's existing proxies ──
// "light" = the logo for light backgrounds, "dark" = for dark ones (white outlines, so a
// navy logo doesn't vanish on a navy header).
export const logoUrl = (team, variant = "light") => (team ? `/nhl-assets/logos/nhl/svg/${team}_${variant}.svg` : null);
export const headshotUrl = (id, team, season) =>
  (id && team ? `/nhl-assets/mugs/nhl/${season}${season + 1}/${team}/${id}.png` : null);
export const headshotFallback = id => `/nhl-assets/mugs/nhl/latest/${id}.png`;
export const flagUrl = code => (code ? `/flag-assets/w80/${code}.png` : null);

export const TEAM_NAMES = {
  ANA: "Anaheim Ducks", ARI: "Arizona Coyotes", BOS: "Boston Bruins", BUF: "Buffalo Sabres", CAR: "Carolina Hurricanes",
  CBJ: "Columbus Blue Jackets", CGY: "Calgary Flames", CHI: "Chicago Blackhawks", COL: "Colorado Avalanche",
  DAL: "Dallas Stars", DET: "Detroit Red Wings", EDM: "Edmonton Oilers", FLA: "Florida Panthers",
  LAK: "Los Angeles Kings", MIN: "Minnesota Wild", MTL: "Montreal Canadiens", NJD: "New Jersey Devils",
  NSH: "Nashville Predators", NYI: "New York Islanders", NYR: "New York Rangers", OTT: "Ottawa Senators",
  PHI: "Philadelphia Flyers", PIT: "Pittsburgh Penguins", SEA: "Seattle Kraken", SJS: "San Jose Sharks",
  STL: "St. Louis Blues", TBL: "Tampa Bay Lightning", TOR: "Toronto Maple Leafs", UTA: "Utah Mammoth",
  VAN: "Vancouver Canucks", VGK: "Vegas Golden Knights", WPG: "Winnipeg Jets", WSH: "Washington Capitals",
};

// Utah played its first season, 2024-25, as the Utah Hockey Club.
export const teamName = (team, season) => (team === "UTA" && season === 2024 ? "Utah Hockey Club" : TEAM_NAMES[team] || team);

export const NHL_TEAM_PRIMARY = {
  ANA: "#F47A38", ARI: "#8C2633", BOS: "#FFB81C", BUF: "#003087", CAR: "#CC0000",
  CBJ: "#002654", CGY: "#C8102E", CHI: "#CF0A2C", COL: "#6F263D",
  DAL: "#006847", DET: "#CE1126", EDM: "#FF4C00", FLA: "#041E42",
  LAK: "#111111", MIN: "#154734", MTL: "#AF1E2D", NJD: "#CE1126",
  NSH: "#FFB81C", NYI: "#003087", NYR: "#0038A8", OTT: "#E31837",
  PHI: "#F74902", PIT: "#FCB514", SEA: "#001628", SJS: "#006D75",
  STL: "#002F87", TBL: "#002868", TOR: "#00205B", UTA: "#71B2C9",
  VAN: "#00205B", VGK: "#B4975A", WPG: "#041E42", WSH: "#C8102E",
};

// Secondary colors (the Christmas Santa hats' fur trim; src/holiday/Christmas.jsx).
export const NHL_TEAM_SECONDARY = {
  ANA: "#B9975B", ARI: "#E2D6B5", BOS: "#000000", BUF: "#FFB81C", CAR: "#A2AAAD",
  CBJ: "#CE1126", CGY: "#F1BE48", CHI: "#000000", COL: "#236192",
  DAL: "#8F8F8C", DET: "#FFFFFF", EDM: "#041E42", FLA: "#C8102E",
  LAK: "#A2AAAD", MIN: "#A6192E", MTL: "#192168", NJD: "#000000",
  NSH: "#041E42", NYI: "#FC4C02", NYR: "#CE1126", OTT: "#C2912C",
  PHI: "#000000", PIT: "#000000", SEA: "#99D9D9", SJS: "#EA7200",
  STL: "#FCB514", TBL: "#FFFFFF", TOR: "#FFFFFF", UTA: "#090909",
  VAN: "#00843D", VGK: "#333F42", WPG: "#AC162C", WSH: "#041E42",
};
