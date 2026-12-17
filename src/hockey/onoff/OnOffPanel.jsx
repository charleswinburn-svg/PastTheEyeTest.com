import { ChartBox, Txt, MONTHS, dateText } from "../gamescore/common.jsx";
import { seasonLabel } from "../nhlData.js";
import { fmt } from "./metrics.js";

// ═══════════════════════════════════════════════════════════
// ONE ON/OFF PANEL: a metric over time, one solid line a player for his team with him on the ice and a dashed one
// for it without him. The x axis is every date any of the players' teams played, evenly spaced, so a date sits at
// the same spot in every panel. Ticks along the bottom mark games a player missed. Shapes are SVG and text is HTML
// over it (common.jsx), so the numbers keep the site's font in the saved PNG.
// ═══════════════════════════════════════════════════════════

const PAD = { left: 50, right: 14, top: 10, bottom: 24 };

function ticks(lo, hi, want) {
  const raw = (hi - lo) / want, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  const decimals = (String(+step.toPrecision(3)).split(".")[1] || "").length;     // 0.25 → 2, 0.5 → 1, 5 → 0
  return { ticks: out, decimals };
}

// axis: { dates, seasonStart: [[index, season]], months: [[index, label]] }
export default function OnOffPanel({ metric, lines, axis, width, height, fs, t, hover, setHover, panelKey, names }) {
  const n = axis.dates.length;
  const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
  const x = i => PAD.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  let lo = Infinity, hi = -Infinity;
  for (const l of lines) for (const side of ["on", "off"]) for (const p of l[side]) if (p.v != null) { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (metric.fifty) { lo = Math.min(lo, 50); hi = Math.max(hi, 50); }
  const span = Math.max(hi - lo, metric.format === "xgs" ? 0.02 : metric.format === "per60" ? 0.5 : 5);
  const mid = (hi + lo) / 2;
  lo = mid - span * 0.56; hi = mid + span * 0.56;
  if (metric.format !== "pct" && lo < 0 && (hi - lo) * 0.2 > -lo) lo = 0;     // rates can't go below zero
  const tk = ticks(lo, hi, 4);
  const y = v => PAD.top + (1 - (v - lo) / (hi - lo)) * plotH;
  const path = pts => {
    let d = "", pen = false;
    for (const p of pts) {
      if (p.v == null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  const pick = px => (n ? Math.max(0, Math.min(n - 1, Math.round(((px - PAD.left) / plotW) * (n - 1)))) : null);
  const hi_ = hover?.i;
  // a line's value at the hovered date: its last game on or before it
  const at = (pts, i) => { let v = null; for (const p of pts) { if (p.i > i) break; v = p.v; } return v; };

  return (
    <ChartBox width={width} height={height} hover={hi_} setHover={i => setHover(i == null ? null : { i, p: panelKey })} pick={pick}>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        {tk.ticks.map(v => <line key={v} x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={t.cardBorder} strokeWidth={1} />)}
        {metric.fifty && <line x1={PAD.left} x2={width - PAD.right} y1={y(50)} y2={y(50)} stroke={t.textMuted} strokeWidth={1} strokeDasharray="4 4" />}
        {axis.seasonStart.slice(1).map(([i]) => <line key={i} x1={x(i - 0.5)} x2={x(i - 0.5)} y1={PAD.top} y2={PAD.top + plotH} stroke={t.textFaint} strokeWidth={1} />)}
        {lines.map((l, k) => l.missed.map(i => (
          <line key={`${k}-${i}`} x1={x(i)} x2={x(i)} y1={PAD.top + plotH - 3 - 4 * k} y2={PAD.top + plotH - 4 * k} stroke={l.color} strokeOpacity={0.55} strokeWidth={Math.max(1.5, plotW / Math.max(n, 1) * 0.7)} />
        )))}
        {lines.map((l, k) => <path key={`off${k}`} d={path(l.off)} fill="none" stroke={l.color} strokeOpacity={0.75} strokeWidth={1.8} strokeDasharray="5 4" strokeLinejoin="round" />)}
        {lines.map((l, k) => <path key={`on${k}`} d={path(l.on)} fill="none" stroke={l.color} strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />)}
        {hi_ != null && <line x1={x(hi_)} x2={x(hi_)} y1={PAD.top} y2={PAD.top + plotH} stroke={t.textMuted} strokeWidth={1} />}
        <line x1={PAD.left} x2={width - PAD.right} y1={PAD.top + plotH} y2={PAD.top + plotH} stroke={t.textFaint} strokeWidth={1} />
      </svg>
      {tk.ticks.map(v => (
        <Txt key={v} x={PAD.left - 7} y={y(v)} align="right" size={fs.tick} color={t.textMuted}>
          {v.toFixed(tk.decimals)}{metric.format === "pct" || metric.format === "rate" ? "%" : ""}
        </Txt>
      ))}
      {axis.months.map(([i, label]) => <Txt key={i} x={x(i)} y={height - PAD.bottom / 2 + 2} align="left" size={fs.tick} color={t.textMuted} weight={600}>{label}</Txt>)}
      {axis.seasonStart.length > 1 && axis.seasonStart.map(([i, s]) => (
        <Txt key={`s${i}`} x={x(i) + 4} y={PAD.top + 8} align="left" size={fs.tick} color={t.textMuted} weight={700} halo={t.cardBg}>{seasonLabel(s)}</Txt>
      ))}
      {hi_ != null && hover.p === panelKey && (
        <div data-html2canvas-ignore="" style={{
          position: "absolute", pointerEvents: "none", zIndex: 5, top: PAD.top + 4,
          ...(x(hi_) > width / 2 ? { right: width - x(hi_) + 10 } : { left: x(hi_) + 10 }),
          background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 8, padding: "7px 10px", boxShadow: `0 6px 18px ${t.shadow}`,
          fontSize: fs.tip, lineHeight: 1.5, color: t.textSecondary, whiteSpace: "nowrap" }}>
          <div style={{ fontWeight: 800, color: t.text }}>{dateText(axis.dates[hi_])}</div>
          {lines.map((l, k) => (
            <div key={k} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: l.color }} />
              {names.length > 1 && <span>{names[k]}</span>}
              <span>on <b style={{ color: t.text }}>{fmt(metric, at(l.on, hi_))}</b></span>
              <span>off <b style={{ color: t.text }}>{fmt(metric, at(l.off, hi_))}</b></span>
            </div>
          ))}
        </div>
      )}
    </ChartBox>
  );
}

// the shared x axis for a set of timelines
export function axisOf(timelines) {
  const dates = [...new Set(timelines.flatMap(tl => tl.map(g => g.date)))].sort();
  const seasonOf = new Map(timelines.flatMap(tl => tl.map(g => [g.date, g.season])));
  const seasonStart = [], monthsAll = [];
  dates.forEach((d, i) => {
    const s = seasonOf.get(d);
    if (!seasonStart.length || seasonStart[seasonStart.length - 1][1] !== s) seasonStart.push([i, s]);
    const m = d.slice(0, 7);
    if (!monthsAll.length || monthsAll[monthsAll.length - 1][2] !== m) monthsAll.push([i, MONTHS[+d.slice(5, 7) - 1], m]);
  });
  // a season's opening few days in September get no label of their own (it would sit on October's)
  const count = m => dates.filter(d => d.startsWith(m)).length;
  for (let k = monthsAll.length - 2; k >= 0; k--) {
    if (seasonStart.some(([i]) => i === monthsAll[k][0]) && count(monthsAll[k][2]) < 5) monthsAll.splice(k, 1);
  }
  const every = Math.max(1, Math.ceil(monthsAll.length / 8));
  const months = monthsAll.filter((_, k) => k % every === 0).map(([i, label]) => [i, label]);
  return { dates, seasonStart, months, index: new Map(dates.map((d, i) => [d, i])) };
}
