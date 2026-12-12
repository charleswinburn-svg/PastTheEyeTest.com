import { useRef } from "react";
import { spectrum, spectrumRgb, inkOn } from "../nhlColors.js";
import { COLORS as PART_COLOR, PART_NAME } from "../game/config.js";

// ═══════════════════════════════════════════════════════════
// Pieces the game score charts share: sizes, number and date formats, the hover box, the game tooltip, the legend
// key and the axis labels. As on the impact chart, shapes are SVG and every piece of text is HTML laid over
// it, so the numbers stay in the site's number font on screen and in the saved PNG (html2canvas draws an <svg> as a
// picture, where web fonts are not available).
// ═══════════════════════════════════════════════════════════

export const PAD = { left: 46, right: 14, top: 12, bottom: 24 };
export const fontSizes = big => (big
  ? { tick: 12, point: 15, legend: 14, note: 12, sw: 14, tip: 12.5, cal: 12 }
  : { tick: 10, point: 12, legend: 11, note: 10, sw: 12, tip: 11, cal: 10 });
export const GROUP_WORD = { F: "forward", D: "defenseman", G: "goalie" };

const MINUS = "−";
export const signed = (v, d = 2) => (v == null || !isFinite(v) ? "–" : `${v >= 0 ? "+" : MINUS}${Math.abs(v).toFixed(d)}`);
export const pctColor = (pct, isDark) => (pct == null ? "#888888" : spectrum(pct, isDark));
export const pctInk = (pct, isDark) => inkOn(spectrumRgb(pct ?? 50, isDark));
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const dateOf = s => new Date(`${s}T12:00:00`);
export const dateText = s => { const d = dateOf(s); return `${WEEKDAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}`; };

// the chart's box: turns the pointer into chart coordinates (the card may be scaled to fit a phone) and asks `pick`
// which game is under it. A mouse click on a game opens its game card.
export function ChartBox({ width, height, pick, setHover, onOpen, hover, children }) {
  const ref = useRef(null), kind = useRef("mouse");
  const at = e => {
    const r = ref.current.getBoundingClientRect(), s = width / r.width;
    return pick((e.clientX - r.left) * s, (e.clientY - r.top) * s);
  };
  return (
    <div ref={ref} style={{ position: "relative", width, height, touchAction: "pan-y", cursor: hover != null && onOpen ? "pointer" : "default" }}
      onPointerMove={e => { kind.current = e.pointerType; setHover(at(e)); }}
      onPointerDown={e => { kind.current = e.pointerType; setHover(at(e)); }}
      onPointerLeave={() => setHover(null)}
      onClick={e => { const i = at(e); if (kind.current === "mouse" && i != null && onOpen) onOpen(i); }}>
      {children}
    </div>
  );
}

// text laid over the chart; (x, y) is the anchor, `align` the side of the text it is on
export function Txt({ x, y, align = "center", size, color, weight = 700, halo, children, style }) {
  const tx = align === "left" ? "0" : align === "right" ? "-100%" : "-50%";
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: `translate(${tx}, -50%)`, fontSize: size, fontWeight: weight, color,
                  lineHeight: 1, whiteSpace: "nowrap", pointerEvents: "none", textShadow: halo ? `0 0 3px ${halo}, 0 0 3px ${halo}, 0 0 2px ${halo}` : undefined, ...style }}>
      {children}
    </div>
  );
}

// y-axis labels on the left
export function YTicks({ ticks, y, fs, t, format }) {
  return ticks.ticks.map(v => (
    <Txt key={v} x={PAD.left - 8} y={y(v)} align="right" size={fs.tick} color={t.textMuted}>{format ? format(v) : signedAxis(v, ticks.decimals)}</Txt>
  ));
}
const signedAxis = (v, d) => (v === 0 ? "0" : `${v < 0 ? MINUS : ""}${Math.abs(v).toFixed(d)}`);

// ── legend keys ──
export function Legend({ fs, t, children, gap = 10 }) {
  return <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 14px", marginBottom: gap, fontSize: fs.legend, fontWeight: 600, color: t.textSecondary }}>{children}</div>;
}
export function GradientKey({ fs, isDark, children }) {
  const stops = [0, 15, 30, 45, 50, 55, 70, 85, 100].map(p => spectrum(p, isDark)).join(", ");
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span style={{ width: fs.sw * 6, height: fs.sw * 0.8, borderRadius: 3, background: `linear-gradient(90deg, ${stops})` }} />
      {children}
    </span>
  );
}
// ── the tooltip: one game, as its game card tells it ──
const mmss = m => `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, "0")}`;
export function GameTip({ g, group, x, y, width, height, t, isDark, fs, multiTeam, canOpen, extra }) {
  if (!g) return null;
  const parts = Object.keys(g.parts).filter(k => Math.abs(g.parts[k]) > 0.004)
    .sort((a, b) => Math.abs(g.parts[b]) - Math.abs(g.parts[a])).slice(0, 4);
  const line = group === "G"
    ? `${g.sv ?? "–"} saves on ${g.sa ?? "–"} shots · GSAx ${signed(g.gsax, 2)}`
    : `${g.g} G · ${g.a1 + g.a2} A · ${g.sog} SOG · ${mmss(g.toi)} TOI${g.xgf_pct != null ? ` · ${Math.round(g.xgf_pct)}% xG share` : ""}`;
  const result = g.res.startsWith("W") ? "Won" : g.res === "OTL" ? "Lost in OT" : "Lost";
  const ot = g.res.includes("-") ? ` (${g.res.split("-")[1]})` : "";
  return (
    <div data-html2canvas-ignore="" style={{
      position: "absolute", pointerEvents: "none", zIndex: 5, top: Math.max(4, Math.min(height - 4, y)), transform: "translateY(-50%)",
      ...(x > width / 2 ? { right: width - x + 14 } : { left: x + 14 }),
      background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 8, padding: "8px 10px", boxShadow: `0 6px 18px ${t.shadow}`,
      fontSize: fs.tip, lineHeight: 1.5, color: t.textSecondary, whiteSpace: "nowrap" }}>
      <div style={{ fontWeight: 800, color: t.text }}>Game {g.n} · {dateText(g.date)} · {g.home ? "vs" : "@"} {g.opp}</div>
      <div>{result} {g.gf}–{g.ga}{ot}{multiTeam ? ` · with ${g.team}` : ""}</div>
      {extra && <div style={{ color: t.text, fontWeight: 700 }}>{extra}</div>}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        GAR <b style={{ color: t.text }}>{signed(g.gar, 2)}</b>
        {g.pct != null && <span style={{ padding: "0 7px", borderRadius: 999, fontWeight: 800, background: pctColor(g.pct, isDark), color: pctInk(g.pct, isDark) }}>{Math.round(g.pct)}%</span>}
        <span>better than {GROUP_WORD[group]} games</span>
      </div>
      <div style={{ color: t.textMuted }}>{line}</div>
      {parts.map(k => (
        <div key={k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 9, height: 9, borderRadius: 2, background: PART_COLOR[k] }} />{PART_NAME[k]}
          <b style={{ marginLeft: "auto", paddingLeft: 14, color: t.text }}>{signed(g.parts[k], 2)}</b>
        </div>
      ))}
      {canOpen && <div style={{ color: t.textFaint, marginTop: 2 }}>Click for the game card</div>}
    </div>
  );
}
