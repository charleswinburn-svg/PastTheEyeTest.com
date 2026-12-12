import { useId, useMemo, useState } from "react";
import { niceTicks } from "../rows.js";
import { PAD, ChartBox, GameTip, Txt, YTicks, MONTHS, dateOf, pctColor, signed } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// ROLLING 14-DAY AVERAGE: on each date he played, his average goals above replacement per game over the 14 days
// ending that day, on a date axis against the league average game at his position. Above the average is shaded fire,
// below it ice. The line breaks where he went more than 14 days without a game.
// ═══════════════════════════════════════════════════════════
const WINDOW = 14, DAY = 864e5;

export default function Rolling14Chart({ games, league, group, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, ""), above = `gs-r14a-${uid}`, below = `gs-r14b-${uid}`, clip = `gs-r14-${uid}`;
  const avg = league.dist[group]?.mean ?? 0;
  const g = useMemo(() => {
    const day = d => Math.round((dateOf(d) - dateOf(games[0].date)) / DAY);
    const pts = games.map((d, k) => {
      const now = day(d.date), win = games.slice(0, k + 1).filter(e => now - day(e.date) < WINDOW);
      return { d, day: now, v: win.reduce((a, e) => a + e.gar, 0) / win.length, n: win.length };
    });
    const span = Math.max(day(league.updated), pts[pts.length - 1].day, 1);
    const vals = [...pts.map(p => p.v), avg];
    const lo0 = Math.min(...vals), hi0 = Math.max(...vals), pad = (hi0 - lo0 || 0.2) * 0.14;
    const lo = lo0 - pad, hi = hi0 + pad, plotW = width - PAD.left - PAD.right - 34, plotH = height - PAD.top - PAD.bottom;
    const x = dd => PAD.left + 8 + dd / span * (plotW - 8), y = v => PAD.top + (hi - v) / (hi - lo) * plotH;
    // runs of games no more than 14 days apart, each drawn as its own line and shaded area
    const runs = [];
    pts.forEach((p, k) => { if (!k || p.day - pts[k - 1].day > WINDOW) runs.push([]); runs[runs.length - 1].push(p); });
    const lineOf = run => run.map((p, k) => `${k ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    const areaOf = run => run.length < 2 ? "" : `${lineOf(run)} L${x(run[run.length - 1].day).toFixed(1)},${y(avg).toFixed(1)} L${x(run[0].day).toFixed(1)},${y(avg).toFixed(1)} Z`;
    // month names at each month's first day in range
    const months = [];
    for (let dd = 0; dd <= span; dd++) {
      const date = new Date(dateOf(games[0].date).getTime() + dd * DAY);
      if (dd === 0 || date.getDate() === 1) {
        if (months.length && x(dd) - months[months.length - 1].x < fs.tick * 3) months.pop();
        months.push({ x: x(dd), name: MONTHS[date.getMonth()] });
      }
    }
    return { pts, runs: runs.map(r => ({ line: lineOf(r), area: areaOf(r), one: r.length === 1 ? r[0] : null })), x, y, plotW, plotH,
             ticks: niceTicks(lo, hi, 4), months, xEnd: PAD.left + plotW };
  }, [games, league.updated, avg, width, height, fs.tick]);
  const { x, y } = g, last = g.pts[g.pts.length - 1], hp = hover == null ? null : g.pts[hover];
  const yAvg = y(avg), plotR = width - PAD.right;
  const pick = px => {
    if (px < PAD.left || px > plotR) return null;
    let best = 0;
    g.pts.forEach((p, k) => { if (Math.abs(x(p.day) - px) < Math.abs(x(g.pts[best].day) - px)) best = k; });
    return best;
  };

  return (
    <div style={{ marginTop: fs.legend + 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
        <div style={{ fontSize: fs.legend, fontWeight: 800, color: t.text, letterSpacing: "0.06em", textTransform: "uppercase" }}>
          14-day average <span style={{ color: t.textFaint, fontWeight: 700 }}>· GAR per game</span>
        </div>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: fs.legend, fontWeight: 600, color: t.textSecondary }}>
          <span style={{ width: fs.sw + 8, borderTop: `2px dashed ${t.textMuted}` }} />League average {signed(avg, 2)}
        </span>
      </div>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))} pick={pick}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs>
            <clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={plotR - PAD.left} height={g.plotH} rx="6" /></clipPath>
            <clipPath id={above}><rect x={PAD.left} y={PAD.top} width={plotR - PAD.left} height={Math.max(0, yAvg - PAD.top)} /></clipPath>
            <clipPath id={below}><rect x={PAD.left} y={yAvg} width={plotR - PAD.left} height={Math.max(0, PAD.top + g.plotH - yAvg)} /></clipPath>
          </defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={plotR - PAD.left} height={g.plotH} fill={t.inputBg} />
            {g.ticks.ticks.map(v => <line key={v} x1={PAD.left} x2={plotR} y1={y(v)} y2={y(v)} stroke={t.divider} strokeOpacity="0.6" />)}
            {g.runs.map((r, k) => r.area && (
              <g key={k}>
                <path d={r.area} fill={pctColor(88, isDark)} fillOpacity="0.4" clipPath={`url(#${above})`} />
                <path d={r.area} fill={pctColor(12, isDark)} fillOpacity="0.4" clipPath={`url(#${below})`} />
              </g>
            ))}
            <line x1={PAD.left} x2={plotR} y1={yAvg} y2={yAvg} stroke={t.textMuted} strokeWidth="1.5" strokeDasharray="5 4" />
            {hp && <line x1={x(hp.day)} x2={x(hp.day)} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.text} strokeOpacity="0.5" />}
          </g>
          {g.runs.map((r, k) => (
            <g key={k}>
              <path d={r.line} fill="none" stroke={t.cardBg} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
              <path d={r.line} fill="none" stroke={t.text} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            </g>
          ))}
          {g.pts.map((p, k) => <circle key={k} cx={x(p.day)} cy={y(p.v)} r={hover === k ? 4.5 : 2.2} fill={t.text} stroke={hover === k ? t.cardBg : "none"} strokeWidth="2" />)}
          <circle cx={x(last.day)} cy={y(last.v)} r="5" fill={t.text} stroke={t.cardBg} strokeWidth="2.5" />
        </svg>
        <YTicks ticks={g.ticks} y={y} fs={fs} t={t} />
        <Txt x={x(last.day) + 9} y={y(last.v)} align="left" size={fs.point} weight={800} color={t.text} halo={t.cardBg}>{signed(last.v, 2)}</Txt>
        {g.months.map(m => <Txt key={m.name + m.x} x={m.x} y={height - PAD.bottom + 12} align="left" size={fs.tick} color={t.textMuted}>{m.name}</Txt>)}
        {hp && <GameTip g={hp.d} group={group} x={x(hp.day)} y={y(hp.v)} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam}
          canOpen={!!onOpen} extra={`14-day average ${signed(hp.v, 2)} (${hp.n} game${hp.n === 1 ? "" : "s"})`} />}
      </ChartBox>
    </div>
  );
}
