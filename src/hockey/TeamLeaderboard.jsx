import { useMemo, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { NUM_FONT } from "../baseball/SharedComponents.jsx";
import { useLocation, setQuery } from "../router.jsx";
import { spectrumRgb, inkOn } from "./nhlColors.js";
import { fixed, whole } from "./rows.js";
import { logoUrl, toObjects, useNhl, teamName } from "./nhlData.js";
import { Segmented } from "./PlayerCard.jsx";
import { TEAM_STATS, ordinal, playoffText } from "./TeamPage.jsx";

// ═══════════════════════════════════════════════════════════
// TEAM LEADERBOARD
// The skater and goalie leaderboards' table, one row a team: the Teams page's boxes and ten numbers
// (team_{season}.json) and team WAR (teams.json). "Color" shades each number by where it ranks in the league,
// also when one division is picked (?division= in the address, so it stays on across seasons and can be linked).
// ═══════════════════════════════════════════════════════════

const HELP = Object.fromEntries(TEAM_STATS.map(([key, , , tip]) => [key, tip]));
const DEC = Object.fromEntries(TEAM_STATS.map(([key, , dec]) => [key, dec]));
const GROUPS = ["Standings", "Goals and xG", "Special teams", "WAR"];
const pct = x => (x == null ? "–" : `${fixed(x * 100, 1)}%`);
const stat = (group, head, key, dir) => ({ group, head, key, dir, tip: HELP[key], text: r => fixed(r[key], DEC[key]) });

// dir: 1 = higher is better, -1 = lower is better, 0 = never colored
const columns = final => [
  { group: "Standings", head: "W", key: "w", dir: 0, tip: "Wins.", text: r => whole(r.w) },
  { group: "Standings", head: "L", key: "l", dir: 0, tip: "Losses in regulation.", text: r => whole(r.l) },
  { group: "Standings", head: "OTL", key: "otl", dir: 0, tip: "Losses in overtime or a shootout.", text: r => whole(r.otl) },
  { group: "Standings", head: "PTS", key: "pts", dir: 1, tip: "Points in the standings.", text: r => whole(r.pts) },
  { group: "Standings", head: "Points%", key: "pts_pct", dir: 1, tip: "Points earned out of points available.", text: r => pct(r.pts_pct) },
  { group: "Standings", head: "xPoints%", key: "xpts_pct", dir: 1, text: r => pct(r.xpts_pct),
    tip: "Expected points out of points available. Each game is worth 2 points for the chance of winning it plus 1 for the chance of losing it in overtime or a shootout, from both teams' shots, adjusted for shooters and goalies." },
  { group: "Standings", head: "Division", key: "place", dir: 0, first: 1, tip: "Place in the division, from the NHL's standings.", text: r => `${ordinal(r.div_place)} ${r.division}`, left: true },
  final
    ? { group: "Standings", head: "Playoffs", key: "playoff", dir: 1, tip: "Whether the team reached the 16-team playoffs.", text: r => (r.playoff ? "Yes" : "No") }
    : { group: "Standings", head: "Playoff%", key: "playoff", dir: 1, tip: "How often the team makes the playoffs in 20,000 simulations of the rest of the schedule.", text: playoffText },
  stat("Goals and xG", "GF/GP", "gf_pg", 1), stat("Goals and xG", "GA/GP", "ga_pg", -1),
  stat("Goals and xG", "xGF/GP", "xgf_pg", 1), stat("Goals and xG", "xGA/GP", "xga_pg", -1),
  stat("Goals and xG", "GSAx", "gsax", 1),
  stat("Special teams", "PP G/60", "pp60", 1), stat("Special teams", "PP xG/60", "xpp60", 1),
  stat("Special teams", "PK GA/60", "pk60", -1), stat("Special teams", "PK xGA/60", "xpk60", -1),
  stat("Special teams", "Pen diff/GP", "pen_pg", 1),
  { group: "WAR", head: "Team WAR", key: "total_war", dir: 1, tip: "Skater and goalie WAR together.", text: r => fixed(r.total_war, 1) },
  { group: "WAR", head: "Skater WAR", key: "skater_war", dir: 1, tip: "WAR of the team's skaters.", text: r => fixed(r.skater_war, 1) },
  { group: "WAR", head: "Goalie WAR", key: "goalie_war", dir: 1, tip: "WAR of the team's goalies.", text: r => fixed(r.goalie_war, 1) },
];

export default function TeamLeaderboard({ data, season, onPick }) {
  const { theme: t, isDark } = useTheme();
  const war = useNhl("teams.json");
  const [groups, setGroups] = useState(GROUPS);
  const [colored, setColored] = useState(true);
  const [sort, setSort] = useState({ key: "pts_pct", dir: -1 });
  const cols = useMemo(() => columns(data.final), [data.final]);
  const specs = cols.filter(c => groups.includes(c.group));

  const rows = useMemo(() => {
    const w = new Map(toObjects(war.data).filter(r => r.season === season).map(r => [r.team, r]));
    return Object.entries(data.teams).map(([team, s]) => {
      const x = w.get(team), [win, l, otl, pts] = s.record;
      return { team, name: teamName(team, season), ...s, w: win, l, otl, pts, place: s.div_place - s.pts_pct,
               total_war: x?.total_war, skater_war: x?.skater_war, goalie_war: x?.goalie_war,
               ...Object.fromEntries(Object.entries(data.stats).map(([k, v]) => [k, v[team]?.[0]])) };
    });
  }, [data, war.data, season]);

  // from the season's own standings: 2020-21 had North, East, Central and West
  const divisions = useMemo(() => [...new Set(rows.map(r => r.division).filter(Boolean))].sort(), [rows]);
  const asked = useLocation().query.division;
  const division = divisions.includes(asked) ? asked : "All";

  const shown = useMemo(() => rows.filter(r => division === "All" || r.division === division).sort((a, b) => {
    const x = a[sort.key], y = b[sort.key];
    if (x == null) return 1;
    if (y == null) return -1;
    return (sort.key === "name" ? x.localeCompare(y) : x - y) * sort.dir || b.pts_pct - a.pts_pct;
  }), [rows, sort, division]);

  // where each value falls in the league: 0 = worst, 100 = best
  const rank = useMemo(() => Object.fromEntries(cols.filter(c => c.dir).map(c => {
    const vals = rows.map(r => r[c.key]).filter(x => x != null).sort((a, b) => a - b);
    return [c.key, x => {
      if (x == null || vals.length < 5) return null;
      if (c.key === "playoff") return x * 100;
      const p = vals.indexOf(x) / (vals.length - 1) * 100;
      return c.dir < 0 ? 100 - p : p;
    }];
  })), [cols, rows]);

  const click = c => setSort(s => (s.key === c.key ? { key: c.key, dir: -s.dir } : { key: c.key, dir: c.first || -1 }));
  const arrow = key => (sort.key === key ? (sort.dir < 0 ? " ▾" : " ▴") : "");
  const th = { padding: "8px 8px", fontSize: 10, fontWeight: 800, color: t.textMuted, borderBottom: `2px solid ${t.tableHeaderBorder}`,
               whiteSpace: "nowrap", cursor: "pointer", userSelect: "none", position: "sticky", top: 0, background: t.tableHeaderBg,
               zIndex: 2, textAlign: "right", letterSpacing: "0.03em" };
  const td = { padding: "5px 8px", fontSize: 12, borderBottom: `1px solid ${t.tableBorder}`, whiteSpace: "nowrap", textAlign: "right" };
  const label = { fontSize: 10, fontWeight: 700, color: t.textFaint, letterSpacing: "0.06em", textTransform: "uppercase", marginRight: 6 };

  return (
    <div style={{ fontFamily: NUM_FONT }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px", marginBottom: 12 }}>
        <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <span style={{ ...label, marginRight: 0 }}>Columns</span>
          {GROUPS.map(g => {
            const on = groups.includes(g);
            return (
              <button key={g} onClick={() => setGroups(gs => (on ? gs.filter(x => x !== g) : GROUPS.filter(x => x === g || gs.includes(x))))}
                style={{ padding: "5px 12px", fontSize: 11, fontWeight: on ? 800 : 600, fontFamily: "inherit", cursor: "pointer", borderRadius: 999,
                         background: on ? `${t.accent}26` : "transparent", color: on ? t.accent : t.textMuted, border: `1px solid ${on ? t.accent : t.inputBorder}` }}>
                {g}
              </button>
            );
          })}
        </span>
        <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}><span style={{ ...label, marginRight: 0 }}>Division</span>
          <Segmented t={t} value={division} onChange={x => setQuery({ division: x === "All" ? null : x })} options={["All", ...divisions].map(x => [x, x])} /></span>
        <span><span style={label}>Color</span>
          <Segmented t={t} value={colored ? "on" : "off"} onChange={x => setColored(x === "on")} options={[["on", "On"], ["off", "Off"]]} /></span>
      </div>

      <div style={{ overflow: "auto", maxHeight: "78vh", borderRadius: 8, border: `1px solid ${t.tableBorder}` }}>
        <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", background: t.tableRowA }}>
          <thead><tr>
            <th style={{ ...th, cursor: "default", left: 0, zIndex: 4, width: 38, minWidth: 38, boxSizing: "border-box" }}>#</th>
            <th style={{ ...th, textAlign: "left", left: 38, zIndex: 4 }} onClick={() => click({ key: "name", first: 1 })}>Team{arrow("name")}</th>
            <th style={th} title="Games played." onClick={() => click({ key: "gp" })}>GP{arrow("gp")}</th>
            {specs.map(c => <th key={c.key} title={c.tip} style={{ ...th, textAlign: c.left ? "left" : "right" }} onClick={() => click(c)}>{c.head}{arrow(c.key)}</th>)}
          </tr></thead>
          <tbody>{shown.map((r, i) => {
            const bg = i % 2 ? t.tableRowB : t.tableRowA;
            return (
              <tr key={r.team} style={{ background: bg }}>
                <td style={{ ...td, position: "sticky", left: 0, background: bg, zIndex: 1, color: t.textFaint, width: 38, minWidth: 38, boxSizing: "border-box" }}>{i + 1}</td>
                <td style={{ ...td, position: "sticky", left: 38, background: bg, zIndex: 1, textAlign: "left", fontWeight: 700 }}>
                  <button onClick={() => onPick(r.team)} title="Open the team page"
                    style={{ display: "inline-flex", alignItems: "center", gap: 7, background: "none", border: "none", padding: 0, cursor: "pointer", color: t.text, font: "inherit" }}>
                    <img src={logoUrl(r.team, isDark ? "dark" : "light")} alt="" loading="lazy" style={{ width: 18, height: 18, objectFit: "contain" }}
                      onError={e => { e.currentTarget.style.display = "none"; }} />
                    {r.name}
                  </button>
                </td>
                <td style={{ ...td, color: t.textMuted }}>{whole(r.gp)}</td>
                {specs.map(c => {
                  const p = colored && c.dir ? rank[c.key](r[c.key]) : null;
                  const rgb = p == null ? null : spectrumRgb(p, isDark);
                  return (
                    <td key={c.key} style={{ ...td, fontWeight: 600, textAlign: c.left ? "left" : "right", color: rgb ? inkOn(rgb) : t.textSecondary,
                                             background: rgb ? `rgb(${rgb.join(",")})` : undefined, boxShadow: rgb ? `inset 0 0 0 1px ${bg}` : undefined }}>
                      {r[c.key] == null ? "–" : c.text(r)}
                    </td>
                  );
                })}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: t.textFaint, marginTop: 8 }}>
        {shown.length} {division === "All" ? "" : `${division} Division `}teams{colored ? " · color shows where each number ranks in the league" : ""} · click a team to open its page
      </div>
    </div>
  );
}
