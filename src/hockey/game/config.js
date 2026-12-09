import { mixHex, hexLuminance } from "../../baseball/SharedComponents.jsx";
import { sgn, fmt1 } from "./ui.jsx";
import { NHL_TEAM_PRIMARY, logoUrl, headshotUrl, headshotFallback } from "../nhlData.js";

// ═══════════════════════════════════════════════════════════
// THE NHL GAME CARD (Card.jsx): what goes in it. Every player's game is in
// GOALS ABOVE REPLACEMENT, in parts (nhl_live/: the game-score notebook's pieces, matched to season WAR, minus the
// replacement baseline for his ice time). Parts:
//   off / def      5v5 offense and defense (on-ice xG for and against, context-adjusted)
//   shoot          finishing: goals against xG (forwards only, as season WAR)
//   ast            playmaking: assists (forwards: the game score's own weight; defensemen: season WAR's Playmaking)
//   pp / pk        power play and penalty kill
//   pen            penalties drawn and taken
//   qot / qoc      quality of teammates and competition
//   save_*         goalies: GSAx (goals saved above expected) at 5v5, shorthanded and in other situations
//   base           replacement: what a replacement player would give up over his ice time (shots faced for goalies)
// ═══════════════════════════════════════════════════════════

const GAR = "goals above replacement";

export const COLORS = {
  off: "#2d66cf", shoot: "#62a3f4", ast: "#b3d4fa", def: "#13865b", pp: "#d4621c", pk: "#f0a35e",
  pen: "#ffd23f", qot: "#8b95a7", qoc: "#e070b8", save_5v5: "#e8432c", save_pk: "#ff7b61", save_other: "#ffb3a1", base: "#b07cff",
};
export const STACK = ["base", "qot", "qoc", "off", "shoot", "ast", "pp", "def", "pk", "pen", "save_5v5", "save_pk", "save_other"];
export const PART_NAME = {
  off: "EV offense", shoot: "Shooting", ast: "Playmaking", def: "EV defense", pp: "Power play", pk: "Penalty kill",
  pen: "Penalties", qot: "Teammates", qoc: "Competition", save_5v5: "5v5 GSAx", save_pk: "Shorthanded GSAx",
  save_other: "Other GSAx", base: "Replacement",
};
const FAMILIES = [["Offense", ["off", "shoot", "ast"]], ["Defense", ["def"]], ["Special teams", ["pp", "pk"]],
                  ["Replacement", ["base", "qot", "qoc"]], ["Penalties", ["pen"]], ["Goaltending", ["save_5v5", "save_pk", "save_other"]]];

// a bright team colour for rings and lines (the primary, lifted when it is too dark to read on a dark card)
const ACCENT = { LAK: "#A2AAAD", SEA: "#68A2B9", FLA: "#C8102E", CBJ: "#CE1126", WPG: "#7B9CD6", TBL: "#4a7fd6", TOR: "#4a7fd6",
                 NYR: "#4a7fd6", STL: "#4a7fd6", BUF: "#FFB81C", NYI: "#F47D30", UTA: "#71B2C9", MIN: "#3aa36b" };
export function accent(abbr) {
  let c = ACCENT[abbr] || NHL_TEAM_PRIMARY[abbr] || "#3987e5";
  for (let i = 0; i < 12 && hexLuminance(c) < 0.22; i++) c = mixHex(c, "#ffffff", 0.18);
  return c;
}

const POS = { L: "LW", R: "RW" };

// teams whose usual (light) logo fades into their own colour in the card's header, so the header shows the NHL's
// logo for dark backgrounds instead: Tampa Bay's blue bolt and Toronto's leaf vanish on their blue, and Vancouver,
// the Islanders, Los Angeles, Calgary and Philadelphia read clearer (measured: the share of the logo, and of its
// outline, that stands apart from the header colour)
const DARK_LOGO = new Set(["TBL", "TOR", "VAN", "NYI", "LAK", "CGY", "PHI"]);

export const NHL_CARD = {
  unit: GAR,
  unitHead: ["GOALS ABOVE", "REPLACEMENT"],
  starUnit: "GAR",                          // the player-of-the-game tile, short so it stays on one line
  playerDigits: 2,                          // each player's GAR (rows, player of the game) to 2 decimals
  teamTitle: "Team Goals Above Replacement",
  colors: COLORS, stack: STACK, partName: PART_NAME, families: FAMILIES,
  dist: [["Offense", ["off", "shoot", "ast", "pp"]], ["Defense", ["def", "pk"]],
         ["Penalties & context", ["pen", "qot", "qoc"]], ["Goaltending", ["save_5v5", "save_pk", "save_other"]]],
  short: { off: "EV offense", shoot: "Shooting", ast: "Playmaking", pp: "Power play", def: "EV defense", pk: "Penalty kill",
           pen: "Penalties", qot: "Teammates", qoc: "Competition", save_5v5: "5v5 GSAx", save_pk: "SH GSAx", save_other: "Other GSAx" },
  pctLabel: g => ({ F: "forward", D: "defenseman", G: "goalie" }[g] || "player"),
  posOf: p => POS[p.pos] || p.pos || "",
  groups: m => [[m.F, "Forwards"], [m.Dm, "Defensemen"], [m.Gk, "Goalies"]].filter(([l]) => l.length),
  kpis: (m, xg) => [
    ["Team " + GAR, sgn(m.totals.rar, 1), `${m.both.length} players`],
    ["Forwards", sgn(m.totals.F, 1), GAR],
    ["Defensemen", sgn(m.totals.D, 1), GAR],
    ["Goalies", sgn(m.totals.G, 1), GAR],
    ["Expected goals", xg != null ? fmt1(xg) : "–",
     xg != null ? `${m.D.final[m.side]} goals, ${sgn(m.D.final[m.side] - xg, 1)} vs expected` : "from shot quality"],
  ],
  score: team => team.goals,
  bandBg: team => NHL_TEAM_PRIMARY[team.abbr],
  logo: team => logoUrl(team.abbr, DARK_LOGO.has(team.abbr) ? "dark" : "light"),
  tagBg: tag => (tag.startsWith("WIN") ? "#2fc79a" : tag === "OTL" ? "#f0a35e" : tag === "LOSS" ? "#e66767" : "#c3cad6"),
  headshot: (p, m) => [headshotUrl(p.id, p.team, m.G.season), headshotFallback(p.id)],
  flow: { race: "Game Flow", act: "Goals", exp: "Expected goals" },
  noFlow: "No shots yet.",
  footer: () => ["Created by: @PastTheEyeTest on X", "Data: NHL API · goals above replacement · expected goals"],
};
