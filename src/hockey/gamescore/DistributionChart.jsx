import { useId, useMemo, useState } from "react";
import { niceTicks } from "../rows.js";
import { spectrum } from "../nhlColors.js";
import { PAD, ChartBox, GameTip, GradientKey, Legend, Txt, GROUP_WORD, pctColor, signed } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 5. HIS GAMES VS THE LEAGUE: the curve is every single-game goals above replacement at his position this season,
// shaded from ice to fire by percentile. His games
// hang directly under it as dots, one per game, in their "better than" color. His median game is marked on the curve with
// its percentile among the other players' median games at his position, and the arrow above it runs from the league
// average to his median, labeled with the gap between them.
// ═══════════════════════════════════════════════════════════
const PLURAL = { F: "forwards", D: "defensemen", G: "goalies" };
const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;

export default function DistributionChart({ games, league, group, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, ""), clip = `gs-dist-${uid}`, grad = `gs-grad-${uid}`;
  const L = league.dist[group];
  const g = useMemo(() => {
    const { bins, step } = L, vals = games.map(d => d.gar);
    const avg = L.mean ?? bins.reduce((a, b, i) => a + b * (L.lo + (i + 0.5) * step), 0) / L.n;   // older files: from the histogram
    // x range: where the league's games are (0.4% to 99.6%), widened to take in his best and worst
    const total = bins.reduce((a, b) => a + b, 0);
    let acc = 0, qlo = L.lo, qhi = L.hi;
    bins.forEach((b, i) => { acc += b; if (acc / total < 0.004) qlo = L.lo + (i + 1) * step; if (acc / total <= 0.996) qhi = L.lo + (i + 1) * step; });
    const lo = Math.min(qlo, ...vals) - 2 * step, hi = Math.max(qhi, ...vals) + 2 * step;
    const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom, bottom = PAD.top + plotH;
    const x = v => PAD.left + (v - lo) / (hi - lo) * plotW;
    // rows from the top: the gap label, the arrow, then the curve down to its base line, then his dots
    const gapY = PAD.top + fs.tick * 0.7 + 7, arrowY = gapY + fs.tick + 11;
    const curveTop = arrowY + fs.tick + 10, base = PAD.top + Math.round(plotH * 0.58);
    // the league curve: the histogram, lightly smoothed
    const sm = bins.map((_, i) => {
      let s = 0, w = 0;
      for (let k = -3; k <= 3; k++) { const j = i + k; if (j < 0 || j >= bins.length) continue; const q = Math.exp(-k * k / 4.5); s += bins[j] * q; w += q; }
      return s / w;
    });
    const peak = Math.max(...sm), dy = v => base - v / peak * (base - curveTop);
    // the end bins hold every game past the histogram's range, so they are left off the curve
    const pts = sm.map((v, i) => [x(L.lo + (i + 0.5) * step), dy(v), i])
      .filter(p => p[2] > 0 && p[2] < sm.length - 1 && p[0] >= PAD.left - 4 && p[0] <= width - PAD.right + 4);
    const area = `M${pts[0][0].toFixed(1)},${base} ${pts.map(p => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")} L${pts[pts.length - 1][0].toFixed(1)},${base} Z`;
    const curveAt = v => {                                     // the curve's height at a value
      const f = (v - L.lo) / step - 0.5, i = Math.max(0, Math.min(sm.length - 2, Math.floor(f))), u = Math.max(0, Math.min(1, f - i));
      return dy(sm[i] + (sm[i + 1] - sm[i]) * u);
    };
    const stops = [[0, lo], [10, L.q[10]], [25, L.q[25]], [50, L.q[50]], [75, L.q[75]], [90, L.q[90]], [100, hi]]
      .map(([p, v]) => ({ p, at: Math.max(0, Math.min(1, (x(v) - PAD.left) / plotW)) }));
    // his games: dots hanging from the curve's base line, each dropped until it clears the ones above it, squeezed
    // if the pile would run past the bottom
    const r = Math.max(2.8, Math.min(6, 140 / Math.sqrt(games.length * 6)));
    const top = base + r + 6, placed = [];
    [...games].sort((a, b) => Math.abs(a.gar - avg) - Math.abs(b.gar - avg)).forEach(d => {
      const cx = x(d.gar);
      let cy = top;
      for (let k = 0; k < 120; k++) {
        cy = top + k * (2 * r + 1.8) * 0.5;
        if (!placed.some(p => (p.cx - cx) ** 2 + (p.cy - cy) ** 2 < (2 * r + 1.6) ** 2)) break;
      }
      placed.push({ cx, cy, d });
    });
    const deepest = Math.max(...placed.map(p => p.cy)), room = bottom - 4 - r - top;
    const squash = deepest - top > room ? room / (deepest - top) : 1;
    const dots = placed.map(p => ({ ...p, cy: top + (p.cy - top) * squash }));
    const byGame = Object.fromEntries(dots.map(p => [p.d.i, p]));
    const sorted = [...vals].sort((a, b) => a - b), n = sorted.length;
    const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    // his median game's percentile among the other qualified players' median games at his position (the pool is
    // every player with enough games, nhl_live/game_logs.py; he is taken out of it when he is in it)
    let pool = L.medians || [];
    const mine = Math.round(median * 1e4) / 1e4;
    if (n >= (L.median_min_gp ?? Infinity)) { const k = pool.indexOf(mine); if (k >= 0) pool = [...pool.slice(0, k), ...pool.slice(k + 1)]; }
    const below = pool.filter(v => v < mine).length, ties = pool.filter(v => v === mine).length;
    const medianPct = pool.length ? 100 * (below + ties / 2) / pool.length : null;
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    return { x, lo, hi, plotW, plotH, base, bottom, gapY, arrowY, area, curveAt, stops, dots, byGame, r, median, medianPct, mean, avg,
             ticks: niceTicks(lo, hi, 7), above: games.filter(d => d.gar > avg).length };
  }, [games, L, width, height, fs.tick]);
  const { x } = g, h = hover == null ? null : games[hover], hp = h ? g.byGame[h.i] : null;
  const xAvg = x(g.avg), xMed = x(g.median), gap = g.median - g.avg, ahead = gap >= 0;
  const xl = Math.min(xAvg, xMed), xr = Math.max(xAvg, xMed), longArrow = xr - xl > 14;
  const gapColor = pctColor(ahead ? 85 : 15, isDark);
  const pick = (px, py) => {
    if (py < g.base) return null;
    let best = null, bd = (g.r + 4) ** 2;
    g.dots.forEach(p => { const dd = (p.cx - px) ** 2 + (p.cy - py) ** 2; if (dd < bd) { bd = dd; best = p.d.i; } });
    return best;
  };
  const inside = (px, w) => Math.max(PAD.left + w / 2 + 4, Math.min(width - PAD.right - w / 2 - 4, px));
  const word = GROUP_WORD[group];
  const yMedDot = g.curveAt(g.median), pctRight = xMed < width - PAD.right - fs.tick * 16;

  return (
    <div>
      <Legend fs={fs} t={t} gap={14}>
        <GradientKey fs={fs} isDark={isDark}>Better than % of {word} games</GradientKey>
      </Legend>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))} pick={pick}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs>
            <clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} rx="6" /></clipPath>
            <linearGradient id={grad} x1={PAD.left} x2={width - PAD.right} gradientUnits="userSpaceOnUse">
              {g.stops.map(s => <stop key={s.p} offset={s.at} stopColor={spectrum(s.p, isDark)} />)}
            </linearGradient>
            <marker id={`${clip}-head`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 Z" fill={gapColor} />
            </marker>
          </defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill={t.inputBg} />
            <path d={g.area} fill={`url(#${grad})`} fillOpacity="0.45" />
            <path d={g.area} fill="none" stroke={t.textMuted} strokeWidth="1.2" />
            <line x1={PAD.left} x2={width - PAD.right} y1={g.base} y2={g.base} stroke={t.textFaint} />
            {/* the league average: from the arrow down through the curve */}
            <line x1={xAvg} x2={xAvg} y1={g.arrowY} y2={g.base} stroke={t.textMuted} strokeWidth="1.5" />
            {/* his median: from the arrow to the curve, then on through his dots */}
            <line x1={xMed} x2={xMed} y1={g.arrowY} y2={g.curveAt(g.median)} stroke={t.text} strokeWidth="2" strokeDasharray="2 3" />
            <line x1={xMed} x2={xMed} y1={g.curveAt(g.median)} y2={g.bottom - 2} stroke={t.text} strokeWidth="2.5" />
            {g.dots.map(p => <circle key={p.d.i} cx={p.cx} cy={p.cy} r={hover === p.d.i ? g.r + 1.5 : g.r} fill={pctColor(p.d.pct, isDark)} stroke={hover === p.d.i ? t.text : t.cardBg} strokeWidth="1.3" />)}
          </g>
          {longArrow && <line x1={xAvg} x2={xMed + (ahead ? -2 : 2)} y1={g.arrowY} y2={g.arrowY} stroke={gapColor} strokeWidth="2.5" markerEnd={`url(#${clip}-head)`} />}
          <circle cx={xAvg} cy={g.arrowY} r="3" fill={t.textMuted} />
          <circle cx={xMed} cy={g.curveAt(g.median)} r="5.5" fill={t.text} stroke={t.cardBg} strokeWidth="2.5" />
        </svg>
        {/* the gap, over the arrow; then each end named outward */}
        <Txt x={inside((xl + xr) / 2, fs.tick * 10)} y={g.gapY} size={fs.tick + 1} weight={800} color={t.text} halo={t.inputBg}>
          {Math.abs(gap).toFixed(2)} {ahead ? "above" : "below"} league average
        </Txt>
        <Txt x={xl - 7} y={g.arrowY} align="right" size={fs.tick} weight={xl === xMed ? 800 : 700} color={xl === xMed ? t.text : t.textMuted} halo={t.inputBg}>
          {xl === xMed ? `his median ${signed(g.median, 2)}` : `league average ${signed(g.avg, 2)}`}
        </Txt>
        <Txt x={xr + 7} y={g.arrowY} align="left" size={fs.tick} weight={xr === xMed && xl !== xr ? 800 : 700} color={xr === xMed && xl !== xr ? t.text : t.textMuted} halo={t.inputBg}>
          {xr === xMed && xl !== xr ? `his median ${signed(g.median, 2)}` : `league average ${signed(g.avg, 2)}`}
        </Txt>
        {g.medianPct != null && (
          <Txt x={xMed + (pctRight ? 10 : -10)} y={yMedDot - 1} align={pctRight ? "left" : "right"} size={fs.tick} weight={800} color={t.text} halo={t.inputBg}
            style={{ textAlign: pctRight ? "left" : "right", lineHeight: 1.25 }}>
            <div>{ordinal(Math.round(g.medianPct))} percentile</div>
            <div style={{ fontWeight: 600, color: t.textSecondary }}>among {PLURAL[group]}' median games</div>
          </Txt>
        )}
        {g.ticks.ticks.map(v => <Txt key={v} x={x(v)} y={height - PAD.bottom + 12} size={fs.tick} color={t.textMuted}>{v === 0 ? "0" : signed(v, g.ticks.decimals)}</Txt>)}
        {h && hp && <GameTip g={h} group={group} x={hp.cx} y={hp.cy} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
    </div>
  );
}
