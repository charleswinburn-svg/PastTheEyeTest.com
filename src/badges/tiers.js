// ═══════════════════════════════════════════════════════════
// BADGE TIERS
// A badge is earned from a composite score: the mean of its component percentiles, re-ranked within a
// qualified pool. Below the 50th percentile there is no badge. The top 5 players in a pool are Legendary.
// Each tier has its own frame shape and metal (src/badges/Emblem.jsx).
// ═══════════════════════════════════════════════════════════

export const TIERS = [
  { id: "legendary", name: "Legendary", min: null, rank: 5, ink: "#fff4e6",
    stops: ["#5c0606", "#c8160c", "#ff4a1c", "#ffb020"], inner: "#2a0606", rim: "#ffcf6b", label: "#ff5a2a", glow: "#ff6a1a" },
  { id: "master", name: "Master", min: 90, ink: "#f3ecff",
    stops: ["#2c0b5e", "#5b25b8", "#a77bff", "#e2d3ff"], inner: "#1b0b3a", rim: "#d9c7ff", label: "#a77bff", glow: "#9b6bff" },
  { id: "gold", name: "Gold", min: 80, ink: "#fff8e1",
    stops: ["#6b4a06", "#b8860b", "#f5d061", "#fff1b8"], inner: "#2e2204", rim: "#ffe58a", label: "#e0b23a" },
  { id: "silver", name: "Silver", min: 60, ink: "#ffffff",
    stops: ["#4e5864", "#8c97a5", "#dfe5ec", "#ffffff"], inner: "#232a33", rim: "#f2f5f8", label: "#a9b4c1" },
  { id: "bronze", name: "Bronze", min: 50, ink: "#fff1e4",
    stops: ["#4a2810", "#8a5427", "#c98a4b", "#f0c08e"], inner: "#2a1608", rim: "#f0c08e", label: "#c98a4b" },
];
export const TIER = Object.fromEntries(TIERS.map(t => [t.id, t]));
export const TIER_ORDER = TIERS.map(t => t.id);          // best first

export const MIN_POOL = 10;                              // a pool smaller than this awards nothing

// Legendary = the top 5; in a pool under 150 it shrinks with the pool (about the top 3%, at least 1), so a small pool
// (catchers, first basemen) keeps room for Master. 150+ players: exactly 5.
export const LEGENDARY_TOP = 5, LEGENDARY_FULL_POOL = 150;
export const legendaryCount = n => Math.min(LEGENDARY_TOP, Math.max(1, Math.round(n * LEGENDARY_TOP / LEGENDARY_FULL_POOL)));

// pct: composite percentile within the pool (0 = lowest, 100 = highest); rank: 1 = best; n: pool size.
export function tierFor(pct, rank, n = LEGENDARY_FULL_POOL) {
  if (pct == null || !isFinite(pct)) return null;
  if (rank != null && rank <= legendaryCount(n) && pct >= 50) return "legendary";
  if (pct >= 90) return "master";
  if (pct >= 80) return "gold";
  if (pct >= 60) return "silver";
  if (pct >= 50) return "bronze";
  return null;
}
