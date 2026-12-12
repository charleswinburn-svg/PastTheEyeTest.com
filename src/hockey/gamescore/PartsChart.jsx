import { useId, useMemo, useState } from "react";
import { niceTicks } from "../rows.js";
import { PAD, ChartBox, GameTip, Key, Legend, MonthAxis, Note, YTicks, PART_COLOR, PART_NAME, gameSlots, signed } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 2. WHERE IT CAME FROM: each game's goals above replacement split into the game card's parts, in its colors and
// stacking order. Parts that added value stack up from zero, parts that cost him stack down; the dot is the net, the
// number on his game card.
// ═══════════════════════════════════════════════════════════
export default function PartsChart({ games, group, stack, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const clip = "gs-parts-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const g = useMemo(() => {
    const used = stack.filter(k => games.some(d => Math.abs(d.parts[k]) > 0.004));
    let lo0 = 0, hi0 = 0;
    const cols = games.map(d => {
      let up = 0, down = 0;
      const segs = used.map(k => {
        const v = d.parts[k];
        if (Math.abs(v) < 1e-4) return null;
        const a = v > 0 ? up : down, b = a + v;
        if (v > 0) up = b; else down = b;
        return { k, a, b };
      }).filter(Boolean);
      hi0 = Math.max(hi0, up, d.gar); lo0 = Math.min(lo0, down, d.gar);
      return segs;
    });
    const span = hi0 - lo0 || 1, lo = lo0 - 0.05 * span, hi = hi0 + 0.08 * span, plotH = height - PAD.top - PAD.bottom;
    const y = v => PAD.top + (hi - v) / (hi - lo) * plotH;
    const s = gameSlots(games.length, width);
    const totals = Object.fromEntries(used.map(k => [k, games.reduce((a, d) => a + d.parts[k], 0)]));
    return { used, cols, y, plotH, ...s, w: Math.max(2, Math.min(20, s.bw * 0.7)), ticks: niceTicks(lo, hi, 6), totals };
  }, [games, stack, width, height]);
  const { x, y, w } = g, r = Math.max(2.5, Math.min(5, w / 3.2));
  const h = hover == null ? null : games[hover];

  return (
    <div>
      <Legend fs={fs} t={t}>
        {g.used.map(k => (
          <Key key={k} fs={fs} t={t} color={PART_COLOR[k]} title={`${PART_NAME[k]}: ${signed(g.totals[k], 2)} GAR this season`}>
            {PART_NAME[k]} <span style={{ color: t.textFaint }}>{signed(g.totals[k], 1)}</span>
          </Key>
        ))}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: fs.sw - 2, height: fs.sw - 2, borderRadius: "50%", background: t.text, border: `2px solid ${t.cardBg}`, boxShadow: `0 0 0 1px ${t.textFaint}` }} />
          Net GAR
        </span>
      </Legend>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))}
        pick={px => (px < PAD.left || px > width - PAD.right ? null : g.at(px))}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs><clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} rx="6" /></clipPath></defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill={t.inputBg} />
            {g.ticks.ticks.map(v => <line key={v} x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={t.divider} strokeOpacity="0.6" />)}
            {hover != null && <rect x={x(hover) - g.bw / 2} y={PAD.top} width={g.bw} height={g.plotH} fill={t.text} fillOpacity="0.07" />}
            {g.cols.map((segs, i) => segs.map(s => (
              <rect key={`${i}${s.k}`} x={x(i) - w / 2} y={Math.min(y(s.a), y(s.b))} width={w} height={Math.max(0.6, Math.abs(y(s.b) - y(s.a)))}
                fill={PART_COLOR[s.k]} stroke={t.cardBg} strokeWidth={w > 6 ? 0.6 : 0} opacity={hover == null || hover === i ? 1 : 0.55} />
            )))}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke={t.textFaint} strokeWidth="1.5" />
          </g>
          {games.map(d => <circle key={d.i} cx={x(d.i)} cy={y(d.gar)} r={hover === d.i ? r + 1.5 : r} fill={t.text} stroke={t.cardBg} strokeWidth="1.8" />)}
        </svg>
        <YTicks ticks={g.ticks} y={y} fs={fs} t={t} />
        <MonthAxis games={games} x={d => x(d.i)} y={height - PAD.bottom + 12} fs={fs} t={t} width={width} />
        {h && <GameTip g={h} group={group} x={x(h.i)} y={y(h.gar)} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
      <Note fs={fs} t={t}>Above zero added value, below zero cost him; the dot is the net. The legend shows each part's season total.</Note>
    </div>
  );
}
