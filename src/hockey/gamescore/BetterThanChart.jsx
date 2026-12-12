import { useId, useMemo, useState } from "react";
import { PAD, ChartBox, GameTip, Key, Legend, MonthAxis, Note, Txt, YTicks, GROUP_WORD, ROLLING, gameSlots, pctColor, smoothPath, trailing } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 6. BETTER THAN: the game card's "better than" percentile for each game (how his goals above replacement ranked among
// every game at his position this season), as a stem from the median, with his rolling 10-game average. Named bands
// sort the nights; every position reads on the same 0-100 scale.
// ═══════════════════════════════════════════════════════════
const BANDS = [[90, 100, "Elite"], [75, 90, "Strong"], [50, 75, "Above median"], [25, 50, "Below median"], [10, 25, "Poor"], [0, 10, "Rough"]];

export default function BetterThanChart({ games, group, width, height, fs, t, isDark, big, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const clip = "gs-pct-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const right = big ? 104 : 84;                              // a gutter for the band names
  const g = useMemo(() => {
    const plotH = height - PAD.top - PAD.bottom, y = v => PAD.top + (100 - v) / 100 * plotH;
    const s = gameSlots(games.length, width, right), roll = trailing(games.map(d => d.pct ?? 50));
    return { plotH, y, ...s, roll, line: smoothPath(games.map((d, k) => [s.x(d.i), y(roll[k])])) };
  }, [games, width, height, right]);
  const { x, y } = g, r = Math.max(2.6, Math.min(5.5, g.bw * 0.3)), stem = Math.max(1.2, Math.min(3, g.bw * 0.18));
  const h = hover == null ? null : games[hover];
  const elite = games.filter(d => d.pct >= 90).length, above = games.filter(d => d.pct >= 50).length;
  const avg = games.reduce((a, d) => a + (d.pct ?? 50), 0) / games.length;

  return (
    <div>
      <Legend fs={fs} t={t}>
        <span>Dot: better than % of {GROUP_WORD[group]} games that night</span>
        <Key fs={fs} t={t} line color={t.text}>{ROLLING}-game average</Key>
      </Legend>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))}
        pick={px => (px < PAD.left || px > width - right ? null : g.at(px))}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs><clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} rx="6" /></clipPath></defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill={t.inputBg} />
            {BANDS.map(([a, b]) => <rect key={a} x={PAD.left} y={y(b)} width={g.plotW} height={y(a) - y(b)} fill={pctColor((a + b) / 2, isDark)} fillOpacity={isDark ? 0.13 : 0.2} />)}
            {hover != null && <rect x={x(hover) - g.bw / 2} y={PAD.top} width={g.bw} height={g.plotH} fill={t.text} fillOpacity="0.08" />}
            <line x1={PAD.left} x2={width - right} y1={y(50)} y2={y(50)} stroke={t.textFaint} strokeWidth="1.5" />
            {games.map(d => <line key={d.i} x1={x(d.i)} x2={x(d.i)} y1={y(50)} y2={y(d.pct ?? 50)} stroke={pctColor(d.pct, isDark)} strokeWidth={stem} strokeOpacity="0.85" />)}
          </g>
          <path d={g.line} fill="none" stroke={t.cardBg} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <path d={g.line} fill="none" stroke={t.text} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {games.map(d => <circle key={d.i} cx={x(d.i)} cy={y(d.pct ?? 50)} r={hover === d.i ? r + 1.5 : r} fill={pctColor(d.pct, isDark)} stroke={hover === d.i ? t.text : t.cardBg} strokeWidth="1.4" />)}
          {BANDS.map(([a, b]) => <rect key={a} x={width - right + 8} y={y(b) + 1} width="3" height={y(a) - y(b) - 2} rx="1.5" fill={pctColor((a + b) / 2, isDark)} />)}
        </svg>
        {BANDS.map(([a, b, name]) => (
          <Txt key={a} x={width - right + 16} y={(y(a) + y(b)) / 2} align="left" size={fs.tick} weight={800} color={t.textSecondary}>{name}</Txt>
        ))}
        <YTicks ticks={{ ticks: [0, 25, 50, 75, 100], decimals: 0 }} y={y} fs={fs} t={t} format={v => `${v}%`} />
        <MonthAxis games={games} x={d => x(d.i)} y={height - PAD.bottom + 12} fs={fs} t={t} width={width} right={right} />
        {h && <GameTip g={h} group={group} x={x(h.i)} y={y(h.pct ?? 50)} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
      <Note fs={fs} t={t}>
        {elite} elite game{elite === 1 ? "" : "s"} (90% or better), {above} of {games.length} above the median. On average, better than {Math.round(avg)}% of {GROUP_WORD[group]} games.
      </Note>
    </div>
  );
}
