import { useId, useMemo, useState } from "react";
import { niceTicks } from "../rows.js";
import { seasonGames } from "../nhlData.js";
import { TIER_COLORS } from "../nhlColors.js";
import { PAD, ChartBox, GameTip, Key, Legend, Note, Txt, YTicks, GROUP_WORD, MONTHS, dateOf, hexInk, signed } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 3. SEASON RACE: his running total of goals above replacement, game by game, over the impact chart's tiers. A tier's
// edge is the pace of the last player at his position to make that tier (that player's GAR from these games over the
// games the average team has played), so each edge is a straight line from zero and the tiers fan out as wedges.
// ═══════════════════════════════════════════════════════════
const GUTTER = 50;                                           // room after the last game for his total

export default function RaceChart({ games, league, group, season, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const clip = "gs-race-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const info = league.tiers[group] || { tiers: [], last: "" };
  const g = useMemo(() => {
    const n = games.length, rates = info.tiers.map(x => x.rate);
    let run = 0;
    const cum = [0, ...games.map(d => (run += d.gar))];
    const ends = rates.map(r => r * n);
    const lo0 = Math.min(0, ...cum, ...ends), hi0 = Math.max(0, ...cum, ...ends), span = hi0 - lo0 || 1;
    const lo = lo0 - 0.1 * span, hi = hi0 + 0.14 * span;
    const plotH = height - PAD.top - PAD.bottom, plotW = width - PAD.left - PAD.right - GUTTER, xEnd = width - PAD.right;
    const x = k => PAD.left + k / n * plotW, y = v => PAD.top + (hi - v) / (hi - lo) * plotH;
    const nEnd = n * (xEnd - PAD.left) / plotW;               // the game count at the plot's right edge
    const clampY = v => Math.max(lo, Math.min(hi, v));
    // a tier's band runs from the edge above it (or the top) to its own edge (or the bottom); goalies' last tier is banded too
    const names = [...info.tiers.map(x => x.name), info.last];
    const banded = group === "G" ? names : names.slice(0, -1);
    const edge = j => (j < 0 ? [hi, hi] : j >= rates.length ? [lo, lo] : [clampY(0), clampY(rates[j] * nEnd)]);
    const bands = banded.map((name, j) => {
      const [a0, a1] = edge(j - 1), [b0, b1] = edge(j);
      return { name, color: TIER_COLORS[group]?.[name] || "#888888",
               d: `M${PAD.left},${y(a0)} L${xEnd},${y(a1)} L${xEnd},${y(b1)} L${PAD.left},${y(b0)} Z` };
    });
    // edge labels at the right, where there is room
    let lastY = -99;
    const labels = info.tiers.map((tier, j) => {
      const ly = y(clampY(tier.rate * nEnd)) - fs.tick * 0.9;
      if (ly - lastY < fs.tick + 3 || ly < PAD.top + fs.tick || ly > height - PAD.bottom - 4) return null;
      lastY = ly;
      return { name: tier.name, y: ly, ink: hexInk(TIER_COLORS[group]?.[tier.name] || "#888888") };
    }).filter(Boolean);
    const line = cum.map((v, k) => `${k ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const total = cum[n], rate = total / n;
    const k = rates.findIndex(q => rate >= q);
    return { n, cum, x, y, plotH, plotW, xEnd, bands, labels, line, total, rate, names, banded,
             ticks: niceTicks(lo, hi, 6), pace: k === -1 ? info.last : info.tiers[k].name };
  }, [games, info, group, width, height, fs.tick]);
  const { x, y } = g, L = seasonGames(season);
  const h = hover == null ? null : games[hover];

  // month names at each month's first game
  let lm = -1, lx = -99;
  const months = [];
  games.forEach(d => {
    const m = dateOf(d.date).getMonth(), px = x(d.n);
    if (m === lm) return;
    lm = m;
    if (px - lx < fs.tick * 3) months.pop();                // a month of only a game or two: the next month's name wins
    lx = px;
    months.push(<Txt key={d.date} x={px} y={height - PAD.bottom + 12} align="left" size={fs.tick} color={t.textMuted}>{MONTHS[m]}</Txt>);
  });

  return (
    <div>
      <Legend fs={fs} t={t}>
        {g.names.map(name => <Key key={name} fs={fs} t={t} color={TIER_COLORS[group]?.[name]} dashed={!g.banded.includes(name)}>{name}</Key>)}
      </Legend>
      <ChartBox width={width} height={height} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))}
        pick={px => (px < PAD.left || px > x(g.n) + 8 ? null : Math.max(0, Math.min(g.n - 1, Math.round((px - PAD.left) / g.plotW * g.n) - 1)))}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs><clipPath id={clip}><rect x={PAD.left} y={PAD.top} width={g.xEnd - PAD.left} height={g.plotH} rx="6" /></clipPath></defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={PAD.left} y={PAD.top} width={g.xEnd - PAD.left} height={g.plotH} fill={t.inputBg} />
            {g.bands.map(b => <path key={b.name} d={b.d} fill={b.color} stroke={t.cardBg} strokeWidth="1.5" />)}
            <line x1={PAD.left} x2={g.xEnd} y1={y(0)} y2={y(0)} stroke={t.cardBg} strokeOpacity="0.55" strokeDasharray="4 4" />
            {hover != null && <line x1={x(hover + 1)} x2={x(hover + 1)} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.text} strokeOpacity="0.55" />}
          </g>
          <path d={g.line} fill="none" stroke={t.cardBg} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <path d={g.line} fill="none" stroke={t.text} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {hover != null && <circle cx={x(hover + 1)} cy={y(g.cum[hover + 1])} r="5" fill={t.text} stroke={t.cardBg} strokeWidth="2" />}
          <circle cx={x(g.n)} cy={y(g.total)} r="5.5" fill={t.text} stroke={t.cardBg} strokeWidth="2.5" />
        </svg>
        {g.labels.map(l => <Txt key={l.name} x={g.xEnd - 6} y={l.y} align="right" size={fs.tick} weight={800} color={l.ink} style={{ opacity: 0.85 }}>{l.name} pace</Txt>)}
        <Txt x={x(g.n) + 9} y={y(g.total)} align="left" size={fs.point} weight={800} color={t.text} halo={t.cardBg}>{signed(g.total, 1)}</Txt>
        <YTicks ticks={g.ticks} y={y} fs={fs} t={t} />
        {months}
        <Txt x={g.xEnd} y={height - PAD.bottom + 12} align="right" size={fs.tick} color={t.textFaint}>{g.n} GP</Txt>
        {h && <GameTip g={h} group={group} x={x(h.n)} y={y(g.cum[h.n])} width={width} height={height} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
      <Note fs={fs} t={t}>
        {signed(g.total, 1)} GAR in {g.n} games: a {g.pace} pace, {signed(g.rate * L, 1)} per {L} games. Each tier's edge is the pace of the last {GROUP_WORD[group]} to
        make that tier (that player's GAR from these games ÷ {league.avg_team_games.toFixed(1)} team games).
      </Note>
    </div>
  );
}
