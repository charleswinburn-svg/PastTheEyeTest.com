import { useEffect, useRef, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import Emblem from "./Emblem.jsx";
import { BADGE, inputsOf } from "./catalog.js";
import { badgesFor } from "./compute.js";
import { loadSeason, peekSeason } from "./data.js";
import { TIER } from "./tiers.js";

// ═══════════════════════════════════════════════════════════
// BADGE ROW: the badges a player earned that season, in a row right under the player header.
// It sits inside the card's capture area, so saved PNGs include it; the hover card is left out.
// card: a key of CARDS (src/badges/catalog.js). pos: limit fielding badges to one position (fielder card tab).
// ═══════════════════════════════════════════════════════════

function listFor(ctx, card, playerId, pos) {
  const list = badgesFor(ctx, card, playerId);
  return pos ? list.filter(b => !b.pos || b.pos === pos) : list;
}

export function useBadges(card, season, playerId, pos = null) {
  const [state, setState] = useState(() => {
    const ctx = playerId && season ? peekSeason(season) : null;
    return ctx ? { list: listFor(ctx, card, playerId, pos), ready: true } : { list: [], ready: false };
  });
  useEffect(() => {
    let live = true;
    if (!playerId || !season || String(season).endsWith("P")) { setState({ list: [], ready: true }); return undefined; }
    loadSeason(season).then(ctx => {
      if (!live) return;
      setState({ list: listFor(ctx, card, playerId, pos), ready: true });
    }).catch(() => live && setState({ list: [], ready: true }));
    return () => { live = false; };
  }, [card, season, playerId, pos]);
  return state;
}

export const ordinal = n => { n = Math.round(n); return `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th")}`; };
export const badgeTitle = (b) => {
  const def = BADGE[b.id];
  return (b.variant && def.variants?.[b.variant]) || def.name;
};
const TIP_W = 240;
// hover card: name, tier and rank, one sentence on what the badge is, and what goes into it
export function BadgeTip({ b, t, style }) {
  const T = TIER[b.tier];
  const def = BADGE[b.id];
  return (
    <div data-html2canvas-ignore="" style={{ position: "absolute", zIndex: 30, width: TIP_W, boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, background: t.cardBg,
      border: `1px solid ${t.cardBorder}`, boxShadow: `0 8px 24px ${t.shadow}`, fontSize: 12, color: t.textSecondary, lineHeight: 1.45,
      textAlign: "left", pointerEvents: "none", fontFamily: "Inter, sans-serif", ...style }}>
      <div style={{ fontWeight: 800, color: t.text, fontSize: 13 }}>{badgeTitle(b)}{b.pos ? ` · ${b.pos}` : ""}</div>
      <div style={{ fontWeight: 700, color: T.label }}>{T.name} · {ordinal(b.rank)} of {b.n}</div>
      <div style={{ margin: "5px 0", color: t.textSecondary }}>{def.desc}</div>
      <div style={{ color: t.textMuted, fontSize: 11.5 }}>
        <span style={{ fontWeight: 700 }}>What goes into it:</span> {inputsOf(def).join(", ")}
      </div>
    </div>
  );
}

export function BadgeChip({ b, size = 64, t, still, showPos = true }) {
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const T = TIER[b.tier];
  // keep the hover card inside the badge row (the card clips anything past its edges)
  const enter = () => {
    const el = ref.current, row = el?.closest("[data-badge-row]");
    if (!el || !row) return setHover({ left: "50%", transform: "translateX(-50%)" });
    const c = el.getBoundingClientRect(), r = row.getBoundingClientRect(), mid = c.left + c.width / 2;
    const left = Math.min(Math.max(mid - TIP_W / 2, r.left + 6), r.right - 6 - TIP_W) - c.left;
    setHover({ left });
  };
  return (
    <div ref={ref} onPointerEnter={enter} onPointerLeave={() => setHover(null)}
      style={{ position: "relative", width: size + 30, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "default" }}>
      <Emblem badge={BADGE[b.id].icon || b.id} tier={b.tier} variant={b.variant} size={size} still={still} title={`${badgeTitle(b)} (${T.name})`} />
      <div style={{ fontSize: Math.max(10.5, size * .18), fontWeight: 800, color: t.text, textAlign: "center", lineHeight: 1.15, letterSpacing: "-0.01em" }}>{badgeTitle(b)}</div>
      <div style={{ fontSize: 9.5, fontWeight: 800, color: T.label, textTransform: "uppercase", letterSpacing: "0.06em", lineHeight: 1 }}>
        {T.name}{showPos && b.pos ? ` · ${b.pos}` : ""}
      </div>
      {hover && <BadgeTip b={b} t={t} style={{ top: size + 38, ...hover }} />}
    </div>
  );
}

export default function BadgeRow({ card, season, playerId, pos = null, size = 64, style }) {
  const { theme: t } = useTheme();
  const { list } = useBadges(card, season, playerId, pos);
  if (!list.length) return null;
  const multiPos = new Set(list.map(b => b.pos).filter(Boolean)).size > 1;   // name the position only when it varies
  return (
    <div data-badge-row="" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "8px 6px", padding: "12px 14px 10px",
                  borderBottom: `1px solid ${t.divider}`, background: t.id === "dark" ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.015)", ...style }}>
      {list.map(b => <BadgeChip key={b.id} b={b} size={size} t={t} showPos={multiPos} />)}
    </div>
  );
}
