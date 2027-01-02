// What each graphic shows: labels, columns and hover text. Ported from the ratings notebook's
// dashboard (section 21) so the site and the notebook describe every number the same way.
// `v` is the ratings version: "3y" (current value) or "1y" (this season only).

export const VERSIONS = [
  { id: "3y", label: "3-year", long: "3-year ratings (current value)" },
  { id: "1y", label: "1-year", long: "1-year ratings (this season only)" },
];
export const POSITION_NAME = { C: "Center", L: "Left wing", R: "Right wing", D: "Defense", G: "Goalie" };
export const GROUP_NAME = { F: "forwards", D: "defensemen", G: "goalies" };

// ── percentile rows: [label, percentile column, what it is] ──
export const skaterRows = v => [
  ["WAR", `war_${v}_pct`, "Wins above replacement: total value, so it rewards playing more."],
  ["Individual Impact", `impact_${v}_pct`, "Goals above average per 60 minutes, all components combined."],
  ["EV Offense", `off_${v}_pct`, "Isolated effect on his team's expected goals at 5v5."],
  ["EV Defense", `def_${v}_pct`, "Isolated effect on expected goals against at 5v5."],
  ["Power Play", `pp_off_${v}_pct`, "Isolated effect on expected goals with the man advantage."],
  ["Penalty Kill", `pk_def_${v}_pct`, "Isolated effect on expected goals against while shorthanded."],
  ["Finishing", `fin_${v}_pct`, "Goals above expected and goal scoring."],
  ["Playmaking", `play_${v}_pct`, "Primary and secondary assists, weighted by situation."],
  ["Penalties", `pen_${v}_pct`, "Minor penalties drawn minus taken."],
  ["Competition quality", `competition_${v}_pct`, "Context, not skill: quality of the opponents he faces at 5v5."],
  ["Teammate quality", `teammates_${v}_pct`, "Context, not skill: quality of the linemates he plays with at 5v5."],
];
export const goalieRows = v => [
  ["WAR", `war_${v}_pct`, "Wins above replacement: total value, so it rewards playing more."],
  ["Individual Impact", `impact_${v}_pct`, "Goals saved above average per game's worth of shots: the rate behind WAR."],
  ["Team-adjusted GSAx", `adj100_${v}_pct`, "GSAx (goals saved above expected) per 100 shots after allowing for the team in front of him and the shooters he faced."],
  ["GSAx, all shots", `gsax100_${v}_pct`, "Goals saved above expected per 100 shots, before any adjustment."],
  ["5v5 GSAx", `gsax5v5_100_${v}_pct`, "Goals saved above expected per 100 shots at 5v5."],
  ["GSAx vs power play", `gsaxpk_100_${v}_pct`, "Goals saved above expected per 100 shots while his team is shorthanded."],
  ["Low danger", `gsaxlow_100_${v}_pct`, "Shots with under a 5% chance of scoring."],
  ["Medium danger", `gsaxmed_100_${v}_pct`, "Shots with a 5 to 15% chance of scoring."],
  ["High danger", `gsaxhigh_100_${v}_pct`, "Shots with over a 15% chance of scoring."],
  ["Rebound control", `reb100_${v}_pct`, "Rebound shots allowed against what his saves would be expected to produce."],
  ["Win prob. added", `wpa1000_${v}_pct`, "Goals saved, weighted by how much each one mattered to the result."],
];

// The rating behind a percentile column, as text ("off_3y_pct" -> off_3y).
const RAW_DECIMALS = { off: 3, def: 3, pp_off: 3, pk_def: 3, competition: 3, teammates: 3, adj100: 3 };
export function rawValue(p, pctCol) {
  const stem = pctCol.slice(0, -4);
  const col = stem.startsWith("pen_") ? stem.replace("pen_", "pen_diff60_") : stem;
  const x = p[col];
  if (x == null) return null;
  return fixed(x, RAW_DECIMALS[stem.slice(0, -3)] ?? 2);
}

// ── where WAR comes from: [label, column stem, what it is]; column is `${stem}_${v}`, in wins ──
export const SKATER_PARTS = [
  ["EV Offense", "war_off", "Expected goals he adds for his team at 5v5."],
  ["EV Defense", "war_def", "Expected goals he takes away from opponents at 5v5."],
  ["Power Play", "war_pp", "Expected goals he adds with the man advantage."],
  ["Penalty Kill", "war_pk", "Expected goals he takes away while shorthanded."],
  ["Shooting results", "war_shoot", "Goals above expected on his own shots."],
  ["Setup results", "war_setup", "Goals above expected on teammates' shots while he is on the ice."],
  ["Playmaking", "war_play", "Primary and secondary assists, as goals (valued higher for defensemen)."],
  ["Penalties", "war_pen", "Minor penalties drawn minus taken, at the goal value of a minor."],
];
export const GOALIE_PARTS = [
  ["5v5 GSAx", "war_5v5", "Goals saved above expected at 5v5, against a replacement goalie."],
  ["GSAx vs power play", "war_pk", "Goals saved above expected while his team is shorthanded, against a replacement goalie."],
  ["GSAx, other", "war_other", "4-on-4, 3-on-3, his own team's power play and anything else."],
  ["Shooter, team adj.", "war_adj", "Credit for the finishing skill of the shooters he faced; in the 3-year version also the team in front of him and the pull toward average for small samples."],
  ["Rebound control", "war_reb", "Goals saved by giving up fewer rebound shots than expected."],
];

// ── z-scores against the league average: [label, value column]. The league mean, spread and sign
//    come with the season file (z_ref), computed among the players ranked on that row. ──
export const skaterZ = v => [
  ["On-ice xG for /60", `xgf60_${v}`],
  ["Teammate offense", `teammates_off_${v}`, "sub"], ["Competition defense", `competition_def_${v}`, "sub"],
  ["On-ice xG against /60", `xga60_${v}`],
  ["Teammate defense", `teammates_def_${v}`, "sub"], ["Competition offense", `competition_off_${v}`, "sub"],
  ["Finishing", `fin_${v}`], ["Playmaking", `play_${v}`],
  ["Power play", `pp_off_${v}`], ["Penalty kill", `pk_def_${v}`],
  ["Competition quality", `competition_${v}`, "context"], ["Teammate quality", `teammates_${v}`, "context"],
];
export const goalieZ = v => [
  ["Team-adj. GSAx /100", `adj100_${v}`], ["GSAx /100", `gsax100_${v}`],
  ["5v5 GSAx /100", `gsax5v5_100_${v}`], ["GSAx vs PP /100", `gsaxpk_100_${v}`],
  ["Low danger /100", `gsaxlow_100_${v}`], ["Medium danger /100", `gsaxmed_100_${v}`],
  ["High danger /100", `gsaxhigh_100_${v}`], ["Rebound control /100", `reb100_${v}`],
  ["Win prob. added /1,000", `wpa1000_${v}`],
];
export function zScores(p, rows, ref) {
  // "sub" and "context" rows describe his situation, not his play, and stay out of the average. A sub row whose
  // column the season file does not have yet is left out.
  return rows.filter(([, col, role]) => role !== "sub" || ref?.[col]).map(([label, col, role]) => {
    const r = ref?.[col];
    const value = p[col];
    const ranked = r && value != null && p[r.ranked] != null;
    return { label, col, sub: role === "sub", context: !!role, value, mean: r?.mean, n: r?.n, z: ranked ? r.sign * (value - r.mean) / r.sd : null };
  });
}

// ── goalie season totals for "the numbers" ──
export const GOALIE_TOTALS = [
  ["GSAx, all shots", "gsax"], ["GSAx at 5v5", "gsax_5v5"], ["GSAx vs the power play", "gsax_pk"],
  ["GSAx, low danger", "gsax_low"], ["GSAx, medium danger", "gsax_med"], ["GSAx, high danger", "gsax_high"],
  ["Rebound control, goals saved", "reb_saved"], ["Win probability added, wins", "wpa"],
];

// ── impact by season ──
export const MEASURES = [
  { id: "WAR", col: "war", tier: "tier_war", unit: "Wins above replacement" },
  { id: "GAR", col: "gar", tier: "tier_gar", unit: "Goals above replacement" },
  { id: "GAA", col: "gaa", tier: "tier_gaa", unit: "Goals above average" },
];

// ── leaderboard columns: [group, header, column, decimals, what it is, color direction]
//    color direction: 1 = higher is better, -1 = lower is better, 0 = never colored.
//    `perGame`: a one-season count that the "/82" view scales to a full season (season totals,
//    and the 1-year WAR / GAR / GAA columns; 3-year WAR is already on a one-season scale).
//    `invert`: lower is better (defense against, penalties taken, goals against), so the scatter
//    plot draws that axis reversed. EV Def and PK ratings are already signed so higher is better. ──
export const LB_GROUPS = ["WAR and Impact", "Season totals", "Ratings", "Percentiles"];
export const leaderboardColumns = (kind, v) => (kind === "skaters" ? [
  ["WAR and Impact", "WAR", `war_${v}`, 2, "Wins above replacement.", 1],
  ["WAR and Impact", "GAR", `gar_${v}`, 1, "Goals above replacement.", 1],
  ["WAR and Impact", "GAA", `gaa_${v}`, 1, "Goals above average.", 1],
  ["WAR and Impact", "Impact/60", `impact_${v}`, 2, "Individual Impact: goals above average per 60 minutes.", 1],
  ["WAR and Impact", "Off WAR", `war_off_${v}`, 2, "Wins from EV offense.", 1],
  ["WAR and Impact", "Def WAR", `war_def_${v}`, 2, "Wins from EV defense.", 1],
  ["WAR and Impact", "PP WAR", `war_pp_${v}`, 2, "Wins from the power play.", 1],
  ["WAR and Impact", "PK WAR", `war_pk_${v}`, 2, "Wins from the penalty kill.", 1],
  ["WAR and Impact", "Shoot WAR", `war_shoot_${v}`, 2, "Wins from goals above expected on his own shots.", 1],
  ["WAR and Impact", "Setup WAR", `war_setup_${v}`, 2, "Wins from goals above expected on teammates' shots.", 1],
  ["WAR and Impact", "Play WAR", `war_play_${v}`, 2, "Wins from playmaking.", 1],
  ["WAR and Impact", "Pen WAR", `war_pen_${v}`, 2, "Wins from penalties drawn minus taken.", 1],
  ["Season totals", "G", "goals", 0, "Goals.", 1],
  ["Season totals", "A1", "a1", 0, "Primary assists.", 1],
  ["Season totals", "A2", "a2", 0, "Secondary assists.", 1],
  ["Season totals", "PTS", "points", 0, "Points.", 1],
  ["Season totals", "EVP", "ev_points", 0, "Even-strength points.", 1],
  ["Season totals", "PPP", "pp_points", 0, "Power-play points.", 1],
  ["Season totals", "SHP", "sh_points", 0, "Shorthanded points.", 1],
  ["Season totals", "ixG", "ixg", 1, "His own expected goals.", 1],
  ["Season totals", "GAx", "gax", 1, "Goals above expected on his own shots.", 1],
  ["Season totals", "Pen drawn", "pen_drawn", 0, "Minor penalties drawn.", 1],
  ["Season totals", "Pen taken", "pen_taken", 0, "Minor penalties taken.", -1],
  ["Ratings", "EV Off", `off_${v}`, 3, "Isolated effect on xG for per 60 at 5v5.", 1],
  ["Ratings", "EV Def", `def_${v}`, 3, "Isolated effect on xG against per 60 at 5v5. Higher is better.", 1],
  ["Ratings", "PP", `pp_off_${v}`, 3, "Isolated effect on xG for per 60 on the power play.", 1],
  ["Ratings", "PK", `pk_def_${v}`, 3, "Isolated effect on xG against per 60 on the penalty kill. Higher is better.", 1],
  ["Ratings", "Finishing", `fin_${v}`, 2, "Finishing score.", 1],
  ["Ratings", "Playmaking", `play_${v}`, 2, "Playmaking score.", 1],
  ["Ratings", "Pen/60", `pen_diff60_${v}`, 2, "Minor penalties drawn minus taken per 60.", 1],
  ["Ratings", "xGF/60", `xgf60_${v}`, 2, "Raw on-ice xG for per 60 at 5v5.", 1],
  ["Ratings", "xGA/60", `xga60_${v}`, 2, "Raw on-ice xG against per 60 at 5v5. Lower is better.", -1],
  ["Ratings", "QoC", `competition_${v}`, 3, "Quality of competition (context, not skill).", 0],
  ["Ratings", "QoT", `teammates_${v}`, 3, "Quality of teammates (context, not skill).", 0],
  ["Percentiles", "EV Off %", `off_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "EV Def %", `def_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "PP %", `pp_off_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "PK %", `pk_def_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "Finishing %", `fin_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "Playmaking %", `play_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "Penalties %", `pen_${v}_pct`, 0, "Percentile within position.", 1],
  ["Percentiles", "QoC %", `competition_${v}_pct`, 0, "Percentile within position (context, not skill).", 0],
  ["Percentiles", "QoT %", `teammates_${v}_pct`, 0, "Percentile within position (context, not skill).", 0],
] : [
  ["WAR and Impact", "WAR", `war_${v}`, 2, "Wins above replacement, built on GSAx.", 1],
  ["WAR and Impact", "GAR", `gar_${v}`, 1, "Goals saved above replacement.", 1],
  ["WAR and Impact", "GAA", `gaa_${v}`, 1, "Goals saved above average, as used in WAR.", 1],
  ["WAR and Impact", "Impact/GP", `impact_${v}`, 2, "Individual Impact: goals saved above average per game's worth of shots.", 1],
  ["WAR and Impact", "5v5 WAR", `war_5v5_${v}`, 2, "Wins from GSAx at 5v5.", 1],
  ["WAR and Impact", "vs PP WAR", `war_pk_${v}`, 2, "Wins from GSAx against the power play.", 1],
  ["WAR and Impact", "Other WAR", `war_other_${v}`, 2, "Wins from GSAx in other situations.", 1],
  ["WAR and Impact", "Adj WAR", `war_adj_${v}`, 2, "Shooter and team adjustment.", 1],
  ["WAR and Impact", "Rebound WAR", `war_reb_${v}`, 2, "Wins from rebound control.", 1],
  ["Season totals", "GA", "ga", 0, "Goals against on unblocked shots with the net occupied.", 0],
  ["Season totals", "xGA", "xga", 1, "Expected goals against.", 0],
  ["Season totals", "GSAx", "gsax", 1, "Goals saved above expected.", 1],
  ["Season totals", "5v5 GSAx", "gsax_5v5", 1, "Goals saved above expected at 5v5.", 1],
  ["Season totals", "vs PP GSAx", "gsax_pk", 1, "Goals saved above expected against the power play.", 1],
  ["Season totals", "Low GSAx", "gsax_low", 1, "Low-danger shots.", 1],
  ["Season totals", "Med GSAx", "gsax_med", 1, "Medium-danger shots.", 1],
  ["Season totals", "High GSAx", "gsax_high", 1, "High-danger shots.", 1],
  ["Season totals", "Rebound GS", "reb_saved", 1, "Goals saved through rebound control.", 1],
  ["Season totals", "WPA", "wpa", 2, "Win probability added, in wins.", 1],
  ["Ratings", "Team-adj/100", `adj100_${v}`, 3, "Team-adjusted GSAx per 100 shots.", 1],
  ["Ratings", "GSAx/100", `gsax100_${v}`, 2, "Goals saved above expected per 100 shots.", 1],
  ["Ratings", "5v5/100", `gsax5v5_100_${v}`, 2, "At 5v5, per 100 shots.", 1],
  ["Ratings", "vs PP/100", `gsaxpk_100_${v}`, 2, "Against the power play, per 100 shots.", 1],
  ["Ratings", "Low/100", `gsaxlow_100_${v}`, 2, "Low danger, per 100 shots.", 1],
  ["Ratings", "Med/100", `gsaxmed_100_${v}`, 2, "Medium danger, per 100 shots.", 1],
  ["Ratings", "High/100", `gsaxhigh_100_${v}`, 2, "High danger, per 100 shots.", 1],
  ["Ratings", "Rebound/100", `reb100_${v}`, 2, "Rebound control per 100 saves.", 1],
  ["Ratings", "WPA/1000", `wpa1000_${v}`, 2, "Win probability added per 1,000 shots.", 1],
  ["Percentiles", "Team-adj %", `adj100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "GSAx %", `gsax100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "5v5 %", `gsax5v5_100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "vs PP %", `gsaxpk_100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "Low %", `gsaxlow_100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "Med %", `gsaxmed_100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "High %", `gsaxhigh_100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "Rebound %", `reb100_${v}_pct`, 0, "Percentile among goalies.", 1],
  ["Percentiles", "WPA %", `wpa1000_${v}_pct`, 0, "Percentile among goalies.", 1],
]).map(([group, head, col, dec, tip, dir]) => ({ group, head, col, dec, tip, dir,
  perGame: group === "Season totals" || /^(war|gar|gaa)(_[a-z0-9]+)*_1y$/.test(col),
  invert: dir === -1 || (kind === "goalies" && (col === "ga" || col === "xga")) }));

// A column's id without its version, so a choice survives switching 3-year / 1-year:
// "off_3y" -> "off", "off_3y_pct" -> "off_pct", "goals" -> "goals".
export const stemOf = col => col.replace(/_(3y|1y)(?=_pct$|$)/, "");

// One-season counting columns as a full-season pace: value × L ÷ his games (L = 82, or 84
// from 2026-27). Players with no games get null. Returns new objects; the input is untouched.
export function perGamePace(players, cols, L, gpKey) {
  return players.map(p => {
    const q = { ...p }, gp = p[gpKey];
    for (const c of cols) if (q[c] != null) q[c] = gp ? q[c] * L / gp : null;
    return q;
  });
}

// The same columns per 1,200 minutes of ice time, all situations (skaters only: goalies have no
// minutes in the data), as on the player card's impact chart. Season totals and 1-year values use
// this season's minutes; 3-year WAR / GAR / GAA use the season's worth of minutes they are built on
// (avgall_3y). Under RATE_FLOOR minutes gets null. Both numbers match nhl/export_site.py.
export const RATE_MINUTES = 1200, RATE_FLOOR = 200;
export const perMinuteColumn = c => c.perGame || SUMMED(c.col);
export function perMinutePace(players, cols) {
  return players.map(p => {
    const q = { ...p };
    for (const c of cols) {
      const min = p[c.endsWith("_3y") ? "avgall_3y" : "min_all_1y"];
      if (q[c] != null) q[c] = min >= RATE_FLOOR ? q[c] * RATE_MINUTES / min : null;
    }
    return q;
  });
}

// ── scatter plot, team mode: every skater and goalie column a team can be given, plus the
//    team's own results. Counting columns are summed over his players; rates and ratings are
//    averaged, weighted by minutes (skaters) or shots (goalies); percentiles are left out. ──
const SUMMED = col => /^(war|gar|gaa)(_[a-z0-9]+)*_(1y|3y)$/.test(col);
const pct100 = x => (x == null ? null : x * 100);

// Skaters' raw on-ice expected goals share at 5v5, worked out from the two rates in the season file.
// Scatter plots only, so it is not one of the leaderboard's columns.
export const withXgShare = players => players.map(p => {
  const share = v => { const f = p[`xgf60_${v}`], a = p[`xga60_${v}`]; return f != null && a != null && f + a > 0 ? 100 * f / (f + a) : null; };
  return { ...p, xgf_pct_3y: share("3y"), xgf_pct_1y: share("1y") };
});
export const scatterColumns = (kind, v) => leaderboardColumns(kind, v).flatMap(c => (c.col === `xga60_${v}` ? [c,
  { group: "Ratings", head: "5v5 xGF%", col: `xgf_pct_${v}`, dec: 1, dir: 1, perGame: false, invert: false,
    tip: "Share of the expected goals at 5v5 that were his team's while he was on the ice (raw)." }] : [c]));
export const TEAM_RESULTS = [
  { id: "t.gf_gp", head: "GF/GP", tip: "Goals for per game.", dec: 2, get: r => (r.gp ? r.gf / r.gp : null) },
  { id: "t.ga_gp", head: "GA/GP", tip: "Goals against per game. Lower is better.", dec: 2, invert: true, get: r => (r.gp ? r.ga / r.gp : null) },
  { id: "t.gd_pg", head: "GD/GP", tip: "Goal differential per game.", dec: 2, get: r => r.gd_pg },
  { id: "t.pts_pct", head: "Points%", tip: "Points earned out of points available.", dec: 1, get: r => pct100(r.pts_pct) },
  { id: "t.xpts_pct", head: "xPoints%", tip: "Expected points out of points available, from both teams' shots in every game, adjusted for shooters and goalies.", dec: 1, get: r => pct100(r.xpts_pct) },
  { id: "t.xgf_pct", head: "5v5 xGF%", tip: "The team's share of the expected goals in its games at 5v5.", dec: 1, get: r => pct100(r.xgf_pct_5v5) },
  { id: "t.win_pct", head: "Win %", tip: "Share of games won (ties count half).", dec: 3, get: r => r.win_pct },
  { id: "t.total_war", head: "Total WAR", tip: "Skater and goalie WAR together.", dec: 1, perGame: true, get: r => r.total_war },
  { id: "t.skater_war", head: "Skater WAR", tip: "WAR of the team's skaters.", dec: 1, perGame: true, get: r => r.skater_war },
  { id: "t.goalie_war", head: "Goalie WAR", tip: "WAR of the team's goalies.", dec: 1, perGame: true, get: r => r.goalie_war },
];
export function teamColumns(v) {
  const from = (kind, prefix, who) => leaderboardColumns(kind, v).filter(c => c.group !== "Percentiles").map(c => ({
    ...c, id: `${prefix}.${stemOf(c.col)}`, kind, head: `${who} · ${c.head}`, short: c.head,
    group: `${who}: ${c.group}`, agg: c.perGame || SUMMED(c.col) ? "sum" : "wavg",
  }));
  return [
    ...TEAM_RESULTS.map(c => ({ ...c, group: "Team results (season)", short: c.head, kind: "team", invert: !!c.invert, perGame: !!c.perGame })),
    ...from("skaters", "s", "Skaters"),
    ...from("goalies", "g", "Goalies"),
  ];
}

// Round axis ticks between lo and hi, about `want` of them, and the decimals to print them with.
export function niceTicks(lo, hi, want = 5) {
  const raw = (hi - lo) / want, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  return { ticks: out, decimals: step < 1 ? (step < 0.1 ? (step < 0.01 ? 3 : 2) : 1) : 0 };
}

// ── number formatting: a minus sign for negatives, nothing in front of positives ──
const MINUS = "−";
export function fixed(x, d = 2) {
  if (x == null || !isFinite(x)) return "–";
  const s = Math.abs(x).toFixed(d);
  return (x < 0 && Number(s) !== 0 ? MINUS : "") + s;
}
export const whole = x => (x == null ? "–" : Math.round(x).toLocaleString("en-US"));
