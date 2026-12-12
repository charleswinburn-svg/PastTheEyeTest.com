import { useId, useMemo, useState } from "react";
import { niceTicks } from "../rows.js";
import { spectrum } from "../nhlColors.js";
import { PAD, ChartBox, GameTip, GradientKey, Legend, Note, Txt, GROUP_WORD, pctColor, signed } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 5. HIS GAMES VS THE LEAGUE: the curve is every single-game goals above replacement at his position this season
// (shaded from ice to fire by percentile), with the league's 10th, 50th and 90th percentile games marked. His games
// sit under it as dots, one per game, in their "better than" color, and the bold line is his median game.
// ═══════════════════════════════════════════════════════════
export default function DistributionChart({ games, league, group, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, ""), clip = `gs-dist-${uid}`, grad = `gs-grad-${uid}`;
  const L = league.dist[group];
  const g = useMemo(() => {
    const { bins, step } = L, vals = games.map(d => d.gar);
    // x range: where the league's games are (0.4% to 99.6%), widened to take in his best and worst
    const total = bins.reduce((a, b) => a + b, 0);
    let acc = 0, qlo = L.lo, qhi = L.hi;
    bins.forEach((b, i) => { acc += b; if (acc / total < 0.004) qlo = L.lo + (i + 1) * step; if (acc / total <= 0.996) qhi = L.lo + (i + 1) * step; });
    const lo = Math.min(qlo, ...vals) - 2 * step, hi = Math.max(qhi, ...vals) + 2 * step;
    const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
    const x = v => PAD.left + (v - lo) / (hi - lo) * plotW;
    const densH = Math.round(plotH * 0.4), base = PAD.top + densH, swarmTop = base + fs.tick + 10, swarmBot = PAD.top + plotH - 6;
    // the league curve: the histogram, lightly smoothed
    const sm = bins.map((_, i) => {
      let s = 0, w = 0;
      for (let k = -3; k <= 3; k++) { const j = i + k; if (j < 0 || j >= bins.length) continue; const q = Math.exp(-k * k / 4.5); s += bins[j] * q; w += q; }
      return s / w;
    });
    const top = Math.max(...sm), dy = v => base - v / top * (densH - fs.tick - 8);
    const pts = sm.map((v, i) => [x(L.lo + (i + 0.5) * step), dy(v)]).filter(p => p[0] >= PAD.left - 4 && p[0] <= width - PAD.right + 4);
    const area = `M${pts[0][0].toFixed(1)},${base} ${pts.map(p => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")} L${pts[pts.length - 1][0].toFixed(1)},${base} Z`;
    const stops = [[0, lo], [10, L.q[10]], [25, L.q[25]], [50, L.q[50]], [75, L.q[75]], [90, L.q[90]], [100, hi]]
      .map(([p, v]) => ({ p, at: Math.max(0, Math.min(1, (x(v) - PAD.left) / plotW)) }));
    // his games: a beeswarm, each dot lifted until it clears the ones already placed, then squeezed to fit
    const r = Math.max(3, Math.min(6.5, 150 / Math.sqrt(games.length * 6)));
    const mid = (swarmTop + swarmBot) / 2, placed = [];
    [...games].sort((a, b) => a.gar - b.gar).forEach(d => {
      const cx = x(d.gar);
      let cy = mid;
      for (let k = 0; k < 80; k++) {
        cy = mid + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (2 * r + 1) * 0.9;
        if (!placed.some(p => (p.cx - cx) ** 2 + (p.cy - cy) ** 2 < (2 * r + 0.8) ** 2)) break;
      }
      placed.push({ cx, cy, d });
    });
    const yMin = Math.min(...placed.map(p => p.cy)), yMax = Math.max(...placed.map(p => p.cy));
    const room = swarmBot - swarmTop - 2 * r, squash = yMax - yMin > room ? room / (yMax - yMin) : 1;
    const dots = placed.map(p => ({ ...p, cy: mid + (p.cy - (yMin + yMax) / 2) * squash }));
    const byGame = Object.fromEntries(dots.map(p => [p.d.i, p]));
    const sorted = [...vals].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
    return { x, lo, hi, plotW, plotH, base, swarmTop, area, stops, dots, byGame, r, median, ticks: niceTicks(lo, hi, 7),
             above: games.filter(d => d.gar > L.q[50]).length };
  }, [games, L, width, height, fs.tick]);
  const { x } = g, h = hover == null ? null : games[hover], hp = h ? g.byGame[h.i] : null;

  // league marks, their labels stepped down when two are close
  let lastX = -99, row = 0;
  const marks = [[10, "10th"], [50, "median"], [90, "90th"]].map(([p, name]) => {
    const px = x(L.q[p]);
    row = px - lastX < fs.tick * 5 ? row + 1 : 0;
    lastX = px;
    return { p, name, px, y: PAD.top + fs.tick * 0.8 + 3 + row * (fs.tick + 2) };
  });
  const pick = (px, py) => {
    if (py < g.swarmTop - g.r - 4) return null;
    let best = null, bd = (g.r + 4) ** 2;
    g.dots.forEach(p => { const dd = (p.cx - px) ** 2 + (p.cy - py) ** 2; if (dd < bd) { bd = dd; best = p.d.i; } });
    return best;
  };

  return (
    <div>
      <Legend fs={fs} t={t}>
        <span>Curve: all {L.n.toLocaleString("en-US")} {GROUP_WORD[group]} games this season</span>
        <GradientKey fs={fs} isDark={isDark}>Dot: one of his games, by better than %</GradientKey>
      </Legend>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))} pick={pick}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs>
            <clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} rx="6" /></clipPath>
            <linearGradient id={grad} x1={PAD.left} x2={width - PAD.right} gradientUnits="userSpaceOnUse">
              {g.stops.map(s => <stop key={s.p} offset={s.at} stopColor={spectrum(s.p, isDark)} />)}
            </linearGradient>
          </defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill={t.inputBg} />
            <path d={g.area} fill={`url(#${grad})`} fillOpacity="0.45" />
            <path d={g.area} fill="none" stroke={t.textMuted} strokeWidth="1.2" />
            <line x1={PAD.left} x2={width - PAD.right} y1={g.base} y2={g.base} stroke={t.textFaint} />
            <line x1={x(0)} x2={x(0)} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.text} strokeOpacity="0.3" />
            {marks.map(m => <line key={m.p} x1={m.px} x2={m.px} y1={m.y + fs.tick * 0.7} y2={PAD.top + g.plotH} stroke={t.textFaint} strokeDasharray="3 3" />)}
            <line x1={x(g.median)} x2={x(g.median)} y1={g.swarmTop - 6} y2={PAD.top + g.plotH - 2} stroke={t.text} strokeWidth="2.5" />
            {g.dots.map(p => <circle key={p.d.i} cx={p.cx} cy={p.cy} r={hover === p.d.i ? g.r + 1.5 : g.r} fill={pctColor(p.d.pct, isDark)} stroke={hover === p.d.i ? t.text : t.cardBg} strokeWidth="1.3" />)}
          </g>
        </svg>
        {marks.map(m => <Txt key={m.p} x={m.px} y={m.y} size={fs.tick} color={t.textMuted} halo={t.inputBg}>{m.name}</Txt>)}
        <Txt x={x(g.median)} y={g.base + fs.tick * 0.5 + 4} size={fs.tick} weight={800} color={t.text} halo={t.inputBg}>his median {signed(g.median, 2)}</Txt>
        <Txt x={PAD.left + 8} y={PAD.top + fs.tick * 0.8 + 3} align="left" size={fs.tick} weight={800} color={t.textMuted} halo={t.inputBg}>League</Txt>
        <Txt x={PAD.left + 8} y={g.base + fs.tick * 0.5 + 4} align="left" size={fs.tick} weight={800} color={t.textMuted} halo={t.inputBg}>His games</Txt>
        {g.ticks.ticks.map(v => <Txt key={v} x={x(v)} y={height - PAD.bottom + 12} size={fs.tick} color={t.textMuted}>{v === 0 ? "0" : signed(v, g.ticks.decimals)}</Txt>)}
        {h && hp && <GameTip g={h} group={group} x={hp.cx} y={hp.cy} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
      <Note fs={fs} t={t}>
        {Math.round(100 * g.above / games.length)}% of his games beat the median {GROUP_WORD[group]} game ({signed(L.q[50], 2)} GAR). A 90th-percentile game is {signed(L.q[90], 2)}.
      </Note>
    </div>
  );
}
