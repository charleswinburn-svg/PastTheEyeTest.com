import { useId, useMemo, useState } from "react";
import { niceTicks } from "../rows.js";
import { PAD, ChartBox, GameTip, GradientKey, Key, Legend, MonthAxis, Note, YTicks, GROUP_WORD, ROLLING, gameSlots, pctColor, signed, smoothPath, trailing } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 1. GAME LOG: one bar per game, its goals above replacement, colored by how it ranked among his position's games
// ("better than", as on the game card), with his rolling 10-game average over it.
// ═══════════════════════════════════════════════════════════
export default function GameLogChart({ games, group, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const clip = "gs-log-" + useId().replace(/[^a-zA-Z0-9]/g, "");     // two cards can be on the page while saving
  const g = useMemo(() => {
    const vals = games.map(d => d.gar), roll = trailing(vals);
    const lo0 = Math.min(0, ...vals), hi0 = Math.max(0, ...vals), span = hi0 - lo0 || 1;
    const lo = lo0 - 0.06 * span, hi = hi0 + 0.12 * span, plotH = height - PAD.top - PAD.bottom;
    const y = v => PAD.top + (hi - v) / (hi - lo) * plotH;
    const s = gameSlots(games.length, width), w = Math.max(2, Math.min(22, s.bw * 0.72));
    return { roll, y, plotH, ...s, w, ticks: niceTicks(lo, hi, 6), line: smoothPath(games.map((d, k) => [s.x(d.i), y(roll[k])])) };
  }, [games, width, height]);
  const { x, y, w } = g;
  const h = hover == null ? null : games[hover];
  const avg = games.reduce((a, d) => a + d.gar, 0) / games.length;

  return (
    <div>
      <Legend fs={fs} t={t}>
        <GradientKey fs={fs} isDark={isDark}>Bar color: better than % of {GROUP_WORD[group]} games</GradientKey>
        <Key fs={fs} t={t} line color={t.text}>{ROLLING}-game average</Key>
      </Legend>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))}
        pick={px => (px < PAD.left || px > width - PAD.right ? null : g.at(px))}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs><clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} rx="6" /></clipPath></defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill={t.inputBg} />
            {g.ticks.ticks.map(v => <line key={v} x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={t.divider} strokeOpacity="0.6" />)}
            {hover != null && <rect x={x(hover) - g.bw / 2} y={PAD.top} width={g.bw} height={g.plotH} fill={t.text} fillOpacity="0.07" />}
            {games.map(d => {
              const y0 = y(0), y1 = y(d.gar);
              return <rect key={d.i} x={x(d.i) - w / 2} y={Math.min(y0, y1)} width={w} height={Math.max(1.5, Math.abs(y1 - y0))} rx={Math.min(3, w / 3)}
                fill={pctColor(d.pct, isDark)} stroke={hover === d.i ? t.text : "none"} strokeWidth="1.5" />;
            })}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke={t.textFaint} strokeWidth="1.5" />
          </g>
          <path d={g.line} fill="none" stroke={t.cardBg} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <path d={g.line} fill="none" stroke={t.text} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <YTicks ticks={g.ticks} y={y} fs={fs} t={t} />
        <MonthAxis games={games} x={d => x(d.i)} y={height - PAD.bottom + 12} fs={fs} t={t} width={width} />
        {h && <GameTip g={h} group={group} x={x(h.i)} y={y(h.gar)} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
      <Note fs={fs} t={t}>
        Last {Math.min(ROLLING, games.length)} games: {signed(g.roll[g.roll.length - 1], 2)} GAR a game. Season: {signed(avg, 2)} a game over {games.length} games.
      </Note>
    </div>
  );
}
