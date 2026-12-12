import { useRef } from "react";
import { spectrum, spectrumRgb, inkOn } from "../nhlColors.js";
import { COLORS as PART_COLOR, PART_NAME } from "../game/config.js";

// ═══════════════════════════════════════════════════════════
// Pieces the six game score charts share: sizes, number and date formats, the hover box, the game tooltip, the
// legend keys and the axis labels. As on the impact chart, shapes are SVG and every piece of text is HTML laid over
// it, so the numbers stay in the site's number font on screen and in the saved PNG (html2canvas draws an <svg> as a
// picture, where web fonts are not available).
// ═══════════════════════════════════════════════════════════

export { PART_COLOR, PART_NAME };
export const PAD = { left: 46, right: 14, top: 12, bottom: 24 };
export const fontSizes = big => (big
  ? { tick: 12, point: 15, legend: 14, note: 12, sw: 14, tip: 12.5, cal: 12 }
  : { tick: 10, point: 12, legend: 11, note: 10, sw: 12, tip: 11, cal: 10 });
export const GROUP_WORD = { F: "forward", D: "defenseman", G: "goalie" };
export const ROLLING = 10;                                   // games in the rolling average

const MINUS = "−";
export const signed = (v, d = 2) => (v == null || !isFinite(v) ? "–" : `${v >= 0 ? "+" : MINUS}${Math.abs(v).toFixed(d)}`);
// a short signed value for a small tile: +.42, −.18, +1.6
export const signedShort = v => (Math.abs(v) >= 0.995 ? signed(v, 1) : signed(v, 2).replace(/^([+−])0\./, "$1."));

export const pctColor = (pct, isDark) => (pct == null ? "#888888" : spectrum(pct, isDark));
export const pctInk = (pct, isDark) => inkOn(spectrumRgb(pct ?? 50, isDark));
export const hexInk = hex => inkOn([1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const dateOf = s => new Date(`${s}T12:00:00`);
export const dateText = s => { const d = dateOf(s); return `${WEEKDAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}`; };

// the mean of each game and the ones before it, up to k games
export function trailing(vals, k = ROLLING) {
  return vals.map((_, i) => { const s = vals.slice(Math.max(0, i - k + 1), i + 1); return s.reduce((a, b) => a + b, 0) / s.length; });
}

// a monotone cubic through the points (never overshoots a value), as the impact chart draws its line
export function smoothPath(pts) {
  const n = pts.length;
  if (n < 2) return "";
  const f = v => v.toFixed(1);
  if (n === 2) return `M${f(pts[0][0])},${f(pts[0][1])} L${f(pts[1][0])},${f(pts[1][1])}`;
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); m.push((pts[i + 1][1] - pts[i][1]) / dx[i]); }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) {
    t.push(m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
  }
  t.push(m[n - 2]);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${f(pts[i][0] + h)},${f(pts[i][1] + t[i] * h)} ${f(pts[i + 1][0] - h)},${f(pts[i + 1][1] - t[i + 1] * h)} ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
  }
  return d;
}

// x positions for charts with one slot per game
export function gameSlots(n, width, right = PAD.right) {
  const plotW = width - PAD.left - right, bw = plotW / n;
  return { bw, plotW, x: i => PAD.left + (i + 0.5) * bw, at: px => Math.max(0, Math.min(n - 1, Math.floor((px - PAD.left) / bw))) };
}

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

// month names under a game-numbered axis, at each month's first game, and the games played at the right
export function MonthAxis({ games, x, y, fs, t, right = PAD.right, width }) {
  let last = -1, lastX = -99;
  const marks = [];
  for (const g of games) {
    const m = dateOf(g.date).getMonth(), px = x(g);
    if (m === last) continue;
    last = m;
    if (px - lastX < fs.tick * 3) marks.pop();                 // a month of only a game or two: the next month's name wins
    lastX = px;
    marks.push(<Txt key={g.date} x={px} y={y} align="left" size={fs.tick} color={t.textMuted}>{MONTHS[m]}</Txt>);
  }
  return <>{marks}<Txt x={width - right} y={y} align="right" size={fs.tick} color={t.textFaint}>{games.length} GP</Txt></>;
}

// ── legend keys ──
export function Legend({ fs, t, children, gap = 10 }) {
  return <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 14px", marginBottom: gap, fontSize: fs.legend, fontWeight: 600, color: t.textSecondary }}>{children}</div>;
}
export function Key({ fs, color, dashed, line, t, children, title }) {
  return (
    <span title={title} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <span style={line
        ? { width: fs.sw + 6, height: 3, borderRadius: 2, background: color }
        : { width: fs.sw, height: fs.sw, borderRadius: 3, background: dashed ? "transparent" : color, border: dashed ? `1.5px dashed ${t.textFaint}` : "none", boxSizing: "border-box" }} />
      {children}
    </span>
  );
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
export const Note = ({ fs, t, children }) => <div style={{ fontSize: fs.note, color: t.textFaint, marginTop: 6, lineHeight: 1.45 }}>{children}</div>;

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
