import { useMemo } from "react";
import { useNhl } from "../nhlData.js";

// ═══════════════════════════════════════════════════════════
// GAME SCORE DATA for the player card: one player's season, game by game, as the game cards scored it
// (public/nhl/game_cards/logs/, written by nhl_live/game_logs.py). Three files: logs/index.json (the seasons that have
// logs), <season>_league.json (which team file holds each player, the league's spread of single-game GAR and each
// qualified player's median game, by position) and <season>_<TEAM>.json (that team's players and their games).
// ═══════════════════════════════════════════════════════════

const DIR = "game_cards/logs";

// The seasons with game logs, or null while loading.
export function useLogSeasons() {
  const ix = useNhl(`${DIR}/index.json`);
  return ix.error ? [] : ix.data?.seasons ?? null;
}

// { status, league, player, games } for one player and season. status: "off" (no logs that season), "loading",
// "none" (no games for him yet), "ready" or "error".
export function useGameLog(playerId, season, available) {
  const league = useNhl(available ? `${DIR}/${season}_league.json` : null);
  const team = league.data?.index?.[String(playerId)] ?? null;
  const file = useNhl(team ? `${DIR}/${season}_${team}.json` : null);
  return useMemo(() => {
    if (!available) return { status: "off" };
    if (league.error || file.error) return { status: "error", error: league.error || file.error };
    if (!league.data) return { status: "loading" };
    if (!team) return { status: "none", league: league.data };
    if (!file.data) return { status: "loading" };
    const player = file.data.players[String(playerId)];
    if (!player?.games?.length) return { status: "none", league: league.data };
    return { status: "ready", league: league.data, player, games: toGames(player.games, file.data.cols, file.data.stack) };
  }, [available, league.data, league.error, file.data, file.error, team, playerId]);
}

// Rows to objects: i (0-based) and n (game number), every column by name, and parts as { part: value }.
function toGames(rows, cols, stack) {
  return rows.map((r, i) => {
    const g = { i, n: i + 1 };
    cols.forEach((c, k) => { g[c] = r[k]; });
    g.parts = Object.fromEntries(stack.map((k, j) => [k, r[cols.indexOf("parts")][j] || 0]));
    return g;
  });
}
