import { useId, useMemo } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { readableOnCard } from "../ui/colorScale.js";
import { spectrum } from "./nhlColors.js";
import { fixed } from "./rows.js";

// ═══════════════════════════════════════════════════════════
// AGAINST THE LEAGUE AVERAGE: one hill per z-score row. The hill is the spread of every ranked player at his position
// (a kernel density of their z-scores), colored from ice to fire by percentile and lit up to him. Rows marked `sub`
// are the context behind the row above them and are drawn smaller. Shapes are SVG and text is HTML laid over it, so
// the saved PNG keeps the site's fonts (html2canvas draws an <svg> as a picture, without web fonts).
// ═══════════════════════════════════════════════════════════
const N = 150, LO = -7.6;
const SIZE = {
  wide:   { top: 58, row: 60, afterSub: 64, sub: 43, firstSub: 45, h: 112, subH: 74, label: 14, subLabel: 12.5, z: 20, subZ: 15.5, top_: 14.5, subTop: 12.5, zCol: 64, right: 156 },
  narrow: { top: 60, row: 64, afterSub: 68, sub: 46, firstSub: 48, h: 118, subH: 78, label: 15, subLabel: 13.5, z: 21, subZ: 16.5, top_: 15, subTop: 13, zCol: 70, right: 174 },
};

export default function ZHills({ rows, peers, width, wide }) {
  const { theme: t, isDark } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, ""), k = wide ? SIZE.wide : SIZE.narrow, plot = width - k.right;
  const g = useMemo(() => {
    const hi = Math.max(4.4, ...rows.map(r => (r.z == null ? 0 : r.z + 0.2))), x = z => (Math.max(LO, z) - LO) / (hi - LO) * plot;
    const roomy = !rows.some(r => r.sub);
    let y = k.top + (roomy ? 6 : 0);
    const hills = rows.map((r, i) => {
      const above = y;
      if (i) y += r.sub ? (rows[i - 1].sub ? k.sub : k.firstSub) : (rows[i - 1].sub ? k.afterSub : k.row + (roomy ? 6 : 0));
      const a = peers[r.col] || [], n = a.length, base = y;
      // Silverman's bandwidth; z-scores have a spread of 1 by construction
      const q = p => a[Math.min(n - 1, Math.floor(p * n))] ?? 0, bw = Math.max(0.05, 0.9 * Math.min(1, (q(0.75) - q(0.25)) / 1.34 || 1) * Math.pow(Math.max(n, 1), -0.2));
      const dens = v => a.reduce((s, z) => s + Math.exp(-0.5 * ((v - z) / bw) ** 2), 0) / (Math.max(n, 1) * bw * 2.5066);
      const pct = v => { let lo = 0, eq = 0; for (const z of a) { if (z < v - 1e-9) lo++; else if (z <= v + 1e-9) eq++; } return n ? 100 * (lo + eq / 2) / n : 50; };
      // tall, narrow hills are scaled down so that every hill, and the dot on it, stops short of the line above
      // (for the first one, of the <svg>'s edge: html2canvas clips whatever spills out)
      const cap = (i ? base - above : base) - (r.sub ? 11 : 13), peak = Math.max(...Array.from({ length: N + 1 }, (_, j) => dens(LO + (hi - LO) * j / N)), 1e-9);
      const H = Math.min(r.sub ? k.subH : k.h * (roomy ? 1.15 : 1), cap / peak);
      const pts = Array.from({ length: N + 1 }, (_, j) => { const v = LO + (hi - LO) * j / N; return `${x(v).toFixed(1)},${(base - dens(v) * H).toFixed(1)}`; });
      const stops = Array.from({ length: 41 }, (_, j) => pct(LO + (hi - LO) * j / 40));
      const p = r.z == null ? null : pct(r.z);
      return { ...r, base, path: `M0,${base}L${pts.join("L")}L${plot},${base}Z`, stops, pct: p, cx: r.z == null ? 0 : x(r.z),
               pinY: r.z == null ? base : Math.min(base - (r.sub ? 10 : 13), base - dens(r.z) * H),
               share: p == null ? null : `${p >= 50 ? "Top" : "Bottom"} ${Math.max(1, Math.ceil((p >= 50 ? 100 - p : p) - 1e-9))}%` };
    });
    return { hills, x, bottom: y };
  }, [rows, peers, plot, k]);
  const text = (key, style, children) => <div key={key} style={{ position: "absolute", lineHeight: 1, whiteSpace: "nowrap", transform: "translateY(-50%)", ...style }}>{children}</div>;
  return (
    <div style={{ position: "relative", width, height: g.bottom + 24 }}>
      <svg width={width} height={g.bottom + 6} style={{ position: "absolute", left: 0, top: 0, display: "block", overflow: "visible" }}>
        <defs>
          {g.hills.map((r, i) => [
            <linearGradient key={"g" + i} id={`zg-${uid}-${i}`} gradientUnits="userSpaceOnUse" x1="0" x2={plot}>
              {r.stops.map((p, j) => <stop key={j} offset={j / 40} stopColor={spectrum(p, isDark)} />)}
            </linearGradient>,
            <clipPath key={"c" + i} id={`zc-${uid}-${i}`}><rect x="0" y="-50" width={r.cx} height={g.bottom + 100} /></clipPath>,
          ])}
        </defs>
        {g.hills.map((r, i) => (
          <g key={r.col}>
            <title>{r.tip}</title>
            <path d={r.path} fill={t.cardBg} />
            <path d={r.path} fill={`url(#zg-${uid}-${i})`} opacity={isDark ? 0.2 : 0.28} />
            {r.z != null && <path d={r.path} fill={`url(#zg-${uid}-${i})`} opacity="0.92" clipPath={`url(#zc-${uid}-${i})`} />}
            <line x1={r.sub ? 14 : 0} x2={plot} y1={r.base} y2={r.base} stroke={t.divider} />
            {r.z != null && <line x1={r.cx} x2={r.cx} y1={r.base} y2={r.pinY} stroke={t.text} strokeWidth={r.sub ? 1.5 : 2} />}
            {r.z != null && <circle cx={r.cx} cy={r.pinY} r={r.sub ? 3.5 : 4.5} fill={t.text} stroke={t.cardBg} strokeWidth={r.sub ? 1.5 : 2} />}
          </g>
        ))}
      </svg>
      {g.hills.map((r, i) => [
        text("l" + i, { left: r.sub ? 14 : 0, top: r.base - (r.sub ? 25 : 29), fontSize: r.sub ? k.subLabel : k.label, fontWeight: 600, color: r.sub ? t.textMuted : t.textSecondary }, r.label),
        r.z == null
          ? text("n" + i, { right: 0, top: r.base - 11, fontSize: k.subTop, fontWeight: 600, color: t.textFaint }, "not ranked")
          : text("t" + i, { right: k.zCol, top: r.base - (r.sub ? 10 : 12), fontSize: r.sub ? k.subTop : k.top_, fontWeight: r.sub ? 600 : 700, color: r.sub ? t.textMuted : t.textSecondary }, r.share),
        r.z != null && text("z" + i, { right: 0, top: r.base - (r.sub ? 10 : 12.5), fontSize: r.sub ? k.subZ : k.z, fontWeight: 800, color: readableOnCard(spectrum(r.pct, isDark), t) }, fixed(r.z, 2)),
      ])}
      {[[-2, "−2"], [0, "avg"], [2, "+2"], [4, "+4"]].map(([v, s]) => text("a" + v, { left: g.x(v), top: g.bottom + 16, transform: "translate(-50%, -50%)", fontSize: 12, fontWeight: 600, color: t.textMuted }, s))}
    </div>
  );
}

// Every ranked peer's z-score per row, sorted: { column: [z, …] }.
export function peerZ(players, group, rows, ref) {
  const out = {};
  for (const [, col] of rows) {
    const r = ref?.[col];
    out[col] = r ? players.filter(p => p.pos_group === group && p[col] != null && p[r.ranked] != null).map(p => r.sign * (p[col] - r.mean) / r.sd).sort((a, b) => a - b) : [];
  }
  return out;
}

// The section's two views, and the one the reader last chose.
export const Z_VIEWS = [["bars", "Bars"], ["dist", "Dist"]];
const STORE = "ptet.nhl.zView";
export function savedZView() {
  try { return localStorage.getItem(STORE) === "bars" ? "bars" : "dist"; } catch { return "dist"; }
}
export function saveZView(v) {
  try { localStorage.setItem(STORE, v); } catch { /* private mode: the choice lasts for this visit */ }
}
