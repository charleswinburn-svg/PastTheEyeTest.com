import { hexLuminance } from "../../baseball/SharedComponents.jsx";
import { NHL_CARD, STACK, accent } from "./config.js";

// ═══════════════════════════════════════════════════════════
// NHL GAME CARD MODEL: what the card (Card.jsx) draws, from one game of public/nhl/games/<date>.json (written by
// nhl_live/publish.py) or the sample game. Every player's value is `rar` (goals above replacement); the game flow has
// periods and shots (FlowCharts.jsx names them innings and plays).
// ═══════════════════════════════════════════════════════════

const total = l => l.reduce((s, p) => s + (p.rar || 0), 0);

export const periodName = (n, playoffs) => (n <= 3 ? String(n) : playoffs ? `${n - 3}OT`.replace(/^1OT$/, "OT") : "OT");

// expected goals vs goals through the game, by period (shootouts are not shots: the API leaves them out)
export function hockeyFlow(G) {
  const shots = [...(G.shots || [])].sort((a, b) => a.t - b.t);
  if (!shots.length) return null;
  const playoffs = String(G.game_id).slice(4, 6) === "03";
  const last = Math.max(3, G.period || 0, ...shots.map(s => s.period));
  const act = { away: 0, home: 0 }, exp = { away: 0, home: 0 };
  const plays = shots.map((s, k) => {
    act[s.side] += s.goal; exp[s.side] += s.xg;
    return { i: k + 1, side: s.side, runs: s.goal, xr: s.xg, inning: periodName(s.period, playoffs), t: s.t, shooter: s.shooter };
  });
  const innings = [];
  for (let n = 1; n <= last; n++) {
    const name = periodName(n, playoffs);
    const row = { inning: name, away: { act: 0, exp: 0 }, home: { act: 0, exp: 0 } };
    for (const p of plays) if (p.inning === name) { row[p.side].act += p.runs; row[p.side].exp += p.xr; }
    innings.push(row);
  }
  return { plays, series: [], halves: [], innings, starts: [], n: plays.length, act, exp, final: { ...act } };
}

function tagOf(G, team, opp) {
  if (team.goals == null || opp.goals == null) return null;
  if (!G.final) return G.status === "LIVE" || G.status === "CRIT" ? "LIVE" : G.status === "FUT" || G.status === "PRE" ? "PREGAME" : String(G.status);
  const extra = G.last_period === "OT" || G.last_period === "SO" ? G.last_period : null;
  if (team.goals > opp.goals) return extra ? `WIN · ${extra}` : "WIN";
  return extra ? "OTL" : "LOSS";
}

export function nhlCardModel(game, side) {
  const G = { ...game, players: (game.players || []).map(p => ({ ...p, rar: p.gar })) };
  const oside = side === "home" ? "away" : "home";
  const team = G.teams[side], opp = G.teams[oside];
  const acc = accent(team.abbr);
  let oc = accent(opp.abbr);
  if (oc.toLowerCase() === acc.toLowerCase() || (Math.abs(hexLuminance(oc) - hexLuminance(acc)) < 0.04 && oc.slice(1, 3) === acc.slice(1, 3))) oc = "#6aa9de";
  const mine = G.players.filter(p => p.side === side);
  const by = g => mine.filter(p => p.group === g).sort((a, b) => b.rar - a.rar);
  const F = by("F"), Dm = by("D"), Gk = by("G");
  const both = [...F, ...Dm, ...Gk];
  // player of the game: the best game for his position (the highest "better than" percentile, so a goalie's or a
  // defenseman's big night counts as much as a forward's), ties broken by GAR; by GAR alone when there are no
  // percentiles (no season pool yet)
  const rank = p => [p.pct ?? -1, p.rar];
  const better = (a, b) => { const [x, y] = [rank(a), rank(b)]; return y[0] > x[0] || (y[0] === x[0] && y[1] > x[1]); };
  const star = both.length ? both.reduce((a, b) => (better(a, b) ? b : a)) : null;
  const partTotals = Object.fromEntries(STACK.map(k => [k, both.reduce((s, p) => s + (p.parts?.[k] || 0), 0)]));
  return {
    S: NHL_CARD, G, side, oside, team, opp, acc, oc, F, Dm, Gk, both, star, tag: tagOf(G, team, opp), D: hockeyFlow(G), partTotals,
    A: { side, abbr: team.abbr, color: acc }, B: { side: oside, abbr: opp.abbr, color: oc },
    totals: { rar: total(both), F: total(F), D: total(Dm), G: total(Gk) },
  };
}
