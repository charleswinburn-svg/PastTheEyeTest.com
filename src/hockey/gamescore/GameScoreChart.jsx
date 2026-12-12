import { navigate } from "../../router.jsx";
import { seasonLabel } from "../nhlData.js";
import { fontSizes } from "./common.jsx";
import GameLogChart from "./GameLogChart.jsx";
import PartsChart from "./PartsChart.jsx";
import RaceChart from "./RaceChart.jsx";
import CalendarChart from "./CalendarChart.jsx";
import DistributionChart from "./DistributionChart.jsx";
import BetterThanChart from "./BetterThanChart.jsx";
import Rolling14Chart from "./Rolling14Chart.jsx";

// ═══════════════════════════════════════════════════════════
// GAME SCORE ON THE PLAYER CARD: the chart under the percentiles can be the impact chart (value by season) or one of
// six views of this season game by game, in the game cards' unit: each game's goals above replacement, its parts and
// its "better than" percentile. The reader picks one in the chart's header (PlayerCard.jsx); the choice is kept in
// this browser. The data is public/nhl/game_cards/logs/ (nhl_live/game_logs.py), via data.js.
// ═══════════════════════════════════════════════════════════

export const IMPACT = "impact";

// his games against the league's spread, with his rolling 14-day average under it
function SpreadView(props) {
  return (
    <div>
      <DistributionChart {...props} height={Math.round(props.height * 0.86)} />
      <Rolling14Chart {...props} height={Math.round(props.height * 0.62) - 18} />
    </div>
  );
}
// [id, name in the picker, the section's title, component]
export const CHART_VIEWS = [
  [IMPACT, "Impact by season", null, null],
  ["log", "Game log", "Game score · game by game", GameLogChart],
  ["parts", "Where it came from", "Game score · where it came from", PartsChart],
  ["race", "Season race", "Game score · season race", RaceChart],
  ["calendar", "Calendar", "Game score · calendar", CalendarChart],
  ["spread", "Vs. the league", "Game score", SpreadView],
  ["pct", "Better than", "Game score · better than", BetterThanChart],
];
export const viewOf = id => CHART_VIEWS.find(v => v[0] === id) || CHART_VIEWS[0];

const STORE = "ptet.nhl.cardChart";
export function savedView() {
  try { const v = localStorage.getItem(STORE); return CHART_VIEWS.some(x => x[0] === v) ? v : IMPACT; } catch { return IMPACT; }
}
export function saveView(v) {
  try { localStorage.setItem(STORE, v); } catch { /* private mode: the choice lasts for this visit */ }
}

// open a game's card (a mouse click on a game in any of the charts)
const openGame = g => navigate(`/nhl/games?date=${g.date}&game=${g.game}&side=${g.home ? "home" : "away"}`);

export default function GameScoreChart({ view, log, season, width, height, big, t, isDark }) {
  const fs = fontSizes(big);
  const msg = text => <div style={{ color: t.textFaint, fontSize: fs.legend, padding: "28px 0", textAlign: "center" }}>{text}</div>;
  if (log.status === "loading") return msg("Loading his games…");
  if (log.status === "error") return msg(`Could not load the game scores (${log.error}).`);
  if (log.status === "none") return msg(`No game scores for him in ${seasonLabel(season)} yet.`);
  if (log.status !== "ready") return msg(`Game scores start with the ${seasonLabel(season)} season.`);
  const Chart = viewOf(view)[3];
  if (!Chart) return null;
  const { player, games, league } = log;
  return (
    <Chart games={games} league={league} player={player} group={player.group} stack={league.stack} season={season}
      width={width} height={height} big={big} fs={fs} t={t} isDark={isDark} onOpen={openGame} multiTeam={(player.teams || []).length > 1} />
  );
}
