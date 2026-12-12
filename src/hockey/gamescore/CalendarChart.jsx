import { useMemo, useState } from "react";
import { ChartBox, GameTip, GradientKey, Key, Legend, Note, Txt, GROUP_WORD, MONTHS, dateOf, pctColor, pctInk, signed, signedShort } from "./common.jsx";

// ═══════════════════════════════════════════════════════════
// 4. CALENDAR: the season as a schedule, one column per week and one row per weekday. Each game he played is a tile
// in its "better than" color with his goals above replacement on it; a date his team played without him is a dashed
// tile.
// ═══════════════════════════════════════════════════════════
const LABEL = 30, HEAD = 20, GAP = 3, DAY = 864e5;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function CalendarChart({ games, league, player, group, width, height, fs, t, isDark, onOpen, multiTeam }) {
  const [hover, setHover] = useState(null);
  const g = useMemo(() => {
    const byDate = new Map(games.map(d => [d.date, d]));
    // the dates he could have played: each of his teams' games while he was with them (from his first game there to
    // his last), and his latest team's games after his last one
    const missed = new Map();
    const teams = player.teams || [games[0].team];
    teams.forEach((tm, k) => {
      const mine = games.filter(d => d.team === tm);
      const a = mine[0].date, b = k === teams.length - 1 ? league.updated : mine[mine.length - 1].date;
      (league.teams[tm] || []).forEach(d => { if (d >= a && d <= b && !byDate.has(d)) missed.set(d, tm); });
    });
    const seasonStart = Math.min(...teams.map(tm => dateOf((league.teams[tm] || [games[0].date])[0]).getTime()), dateOf(games[0].date).getTime());
    const first = new Date(seasonStart - new Date(seasonStart).getDay() * DAY);       // the Sunday on or before it
    const last = dateOf(league.updated);
    const weeks = Math.floor((last - first) / DAY / 7) + 1;
    const cell = Math.max(10, Math.min(46, Math.floor((width - LABEL - (weeks - 1) * GAP) / weeks), Math.floor((height - HEAD - 6 * GAP) / 7)));
    const cells = [], months = [];
    let lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      for (let wd = 0; wd < 7; wd++) {
        const d = new Date(first.getTime() + (w * 7 + wd) * DAY);
        if (d > last) break;
        const date = iso(d), x = LABEL + w * (cell + GAP), y = HEAD + wd * (cell + GAP);
        if (d.getMonth() !== lastMonth && d.getTime() >= seasonStart - 6 * DAY) {
          lastMonth = d.getMonth();
          if (months.length && x - months[months.length - 1].x < 30) months.pop();   // two months in one week: the later one
          months.push({ x, name: MONTHS[d.getMonth()] });
        }
        cells.push({ date, x, y, game: byDate.get(date) || null, missed: missed.get(date) || null, before: d.getTime() < seasonStart });
      }
    }
    // games and GAR by month, for the note
    const byMonth = [];
    games.forEach(d => {
      const m = dateOf(d.date).getMonth(), row = byMonth[byMonth.length - 1];
      if (row && row.m === m) { row.n++; row.gar += d.gar; } else byMonth.push({ m, n: 1, gar: d.gar });
    });
    return { cells, months, cell, weeks, boxH: HEAD + 7 * cell + 6 * GAP, missed: missed.size, byMonth };
  }, [games, league, player, width, height]);
  const { cell } = g, h = hover == null ? null : games[hover];
  const hc = h ? g.cells.find(c => c.game === h) : null;
  const showValue = cell >= 28, showOpp = cell >= 40;

  const pick = (px, py) => {
    const c = g.cells.find(c => px >= c.x && px <= c.x + cell && py >= c.y && py <= c.y + cell);
    return c?.game ? c.game.i : null;
  };

  return (
    <div>
      <Legend fs={fs} t={t}>
        <GradientKey fs={fs} isDark={isDark}>Tile: a game he played, colored by better than % of {GROUP_WORD[group]} games{showValue ? "; the number is his GAR" : ""}</GradientKey>
        <Key fs={fs} t={t} dashed>Team played without him</Key>
      </Legend>
      <ChartBox width={width} height={g.boxH} hover={hover} setHover={setHover} onOpen={onOpen && (i => onOpen(games[i]))} pick={pick}>
        {["S", "M", "T", "W", "T", "F", "S"].map((d, k) => (k % 2 ? (
          <Txt key={k} x={LABEL - 8} y={HEAD + k * (cell + GAP) + cell / 2} align="right" size={fs.tick} color={t.textFaint}>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][k]}</Txt>
        ) : null))}
        {g.months.map(m => <Txt key={m.name + m.x} x={m.x} y={HEAD / 2 - 1} align="left" size={fs.tick} weight={800} color={t.textMuted}>{m.name}</Txt>)}
        {g.cells.map(c => {
          const base = { position: "absolute", left: c.x, top: c.y, width: cell, height: cell, borderRadius: Math.min(6, cell / 5), boxSizing: "border-box" };
          if (c.game) {
            const d = c.game, ink = pctInk(d.pct, isDark);
            return (
              <div key={c.date} style={{ ...base, background: pctColor(d.pct, isDark), color: ink, display: "flex", flexDirection: "column", alignItems: "center",
                                         justifyContent: "center", gap: 1, lineHeight: 1, outline: hover === d.i ? `2px solid ${t.text}` : "none", outlineOffset: 1 }}>
                {showOpp && <span style={{ fontSize: fs.cal - 2.5, fontWeight: 700, opacity: 0.75 }}>{d.home ? "" : "@"}{d.opp}</span>}
                {showValue && <span style={{ fontSize: fs.cal, fontWeight: 800 }}>{signedShort(d.gar)}</span>}
              </div>
            );
          }
          if (c.missed) return <div key={c.date} title={`${c.date}: ${c.missed} played without him`} style={{ ...base, border: `1.5px dashed ${t.textFaint}` }} />;
          return <div key={c.date} style={{ ...base, background: t.textFaint, opacity: c.before ? 0.06 : 0.16 }} />;
        })}
        {h && hc && <GameTip g={h} group={group} x={hc.x + cell / 2} y={hc.y + cell / 2} width={width} height={g.boxH} t={t} isDark={isDark} fs={fs} multiTeam={multiTeam} canOpen={!!onOpen} />}
      </ChartBox>
      <Note fs={fs} t={t}>
        {g.byMonth.map(r => `${MONTHS[r.m]}: ${r.n} GP, ${signed(r.gar, 1)}`).join(" · ")}. Played {games.length} of {games.length + g.missed} team games.
      </Note>
    </div>
  );
}
