import { useMemo, useRef, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { NUM_FONT, saveCardAsPng } from "../baseball/SharedComponents.jsx";
import FitToWidth from "../FitToWidth.jsx";
import { Section, rasterizeSvgImages, imagesSettled } from "./PlayerCard.jsx";
import { spectrumRgb, inkOn, luminance } from "./nhlColors.js";
import { fixed } from "./rows.js";
import { seasonLabel, logoUrl, NHL_TEAM_PRIMARY, TEAM_NAMES } from "./nhlData.js";

// ═══════════════════════════════════════════════════════════
// TEAM PAGE
// Four standings boxes (points% rank, xPoints%, place and playoff probability), then where the team
// ranks on ten numbers. Data: standings_{season}.json (nhl/standings.py) for the boxes and
// team_{season}.json (nhl/team_site.py) for the ranks; either can be missing.
// ═══════════════════════════════════════════════════════════

const SITE_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const SIZES = {
  wide:   { width: 1320, pad: 28, name: 39, sub: 17, img: 104, section: 14, row: 44, label: 17, labelW: 250, valueW: 72,
            num: 21, foot: 12, boxLabel: 14, boxCell: 92, boxNum: 44, boxNote: 14 },
  narrow: { width: 640, pad: 20, name: 30, sub: 14, img: 80, section: 12, row: 36, label: 14, labelW: 190, valueW: 58,
            num: 17, foot: 10, boxLabel: 12.5, boxCell: 74, boxNum: 36, boxNote: 12.5 },
};

// [key, label, decimals, help]
export const TEAM_STATS = [
  ["gf_pg", "Goals for / game", 2, "Goals scored per game, all situations (no shootouts)."],
  ["ga_pg", "Goals against / game", 2, "Goals allowed per game, all situations (no shootouts)."],
  ["xgf_pg", "Expected goals for / game", 2, "Expected goals from the team's unblocked shots, per game."],
  ["xga_pg", "Expected goals against / game", 2, "Expected goals from the opponents' unblocked shots, per game."],
  ["pen_pg", "Penalty differential / game", 2, "Penalties drawn minus taken per game (minors, majors and bench minors; a double minor counts two)."],
  ["pp60", "Power play goals / 60", 2, "Goals scored per 60 minutes of power play."],
  ["xpp60", "Expected PP goals / 60 (shooters)", 2, "Expected goals per 60 minutes of power play, adjusted for how well the players taking the shots finish."],
  ["pk60", "Penalty kill goals against / 60", 2, "Goals allowed per 60 minutes shorthanded."],
  ["xpk60", "Expected PK goals against / 60 (goalies)", 2, "Expected goals allowed per 60 minutes shorthanded, adjusted for the goalie in net."],
  ["gsax", "Team GSAx", 1, "Goals saved above expected by the team's goalies: expected goals against minus goals allowed, with the goalie in net."],
];

// 32 small boxes, worst on the left and best on the right; the team's box is raised and shows its rank.
function RankStrip({ rank, n, isDark, t, k }) {
  const ROW = k.row, BOX = Math.round(k.row * 0.34);
  const cells = useMemo(() => Array.from({ length: n }, (_, i) => {
    const pct = n > 1 ? (i / (n - 1)) * 100 : 50;
    return <div key={i} style={{ flex: 1, height: BOX, borderRadius: 2, background: `rgb(${spectrumRgb(pct, isDark).join(",")})`,
                                 opacity: rank == null ? 0.2 : isDark ? 0.65 : 0.8 }} />;
  }), [n, isDark, BOX, rank == null]);
  if (rank == null) return <div style={{ position: "relative", height: ROW }}><div style={{ position: "absolute", left: ROW / 2, right: ROW / 2, top: (ROW - BOX) / 2, display: "flex", gap: 2 }}>{cells}</div></div>;
  const at = n > 1 ? (n - rank) / (n - 1) : 0.5;                 // 0 = worst (left), 1 = best (right)
  const rgb = spectrumRgb(at * 100, isDark);
  return (
    <div style={{ position: "relative", height: ROW }}>
      <div style={{ position: "absolute", left: ROW / 2, right: ROW / 2, top: (ROW - BOX) / 2, display: "flex", gap: 2 }}>{cells}</div>
      <div style={{ position: "absolute", top: 0, left: `calc((100% - ${ROW}px) * ${at})`, width: ROW, height: ROW,
                    borderRadius: Math.round(ROW / 5), background: `rgb(${rgb.join(",")})`, color: inkOn(rgb),
                    boxShadow: `0 0 0 2px ${t.cardBg}`, display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: k.num, fontWeight: 800, lineHeight: 1 }}>
        {rank}
      </div>
    </div>
  );
}

function RankRows({ rows, stats, team, n, isDark, t, k }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `${k.labelW}px 1fr ${k.valueW}px`, rowGap: Math.round(k.row * 0.22),
                  columnGap: 12, alignItems: "center" }}>
      {rows.map(([key, label, dec, tip]) => {
        const [value, rank] = stats?.[key]?.[team] || [null, null];
        return [
          <div key={key + "l"} title={tip} style={{ textAlign: "right", fontSize: k.label, fontWeight: 600, color: t.textSecondary, lineHeight: 1.2 }}>{label}</div>,
          <div key={key + "b"} title={`${label}: ${rank ? `${ordinal(rank)} of ${n}` : "not ranked"}. ${tip}`}><RankStrip rank={rank} n={n} isDark={isDark} t={t} k={k} /></div>,
          <div key={key + "v"} style={{ textAlign: "right", fontSize: k.label, fontWeight: 700, color: t.text }}>{fixed(value, dec)}</div>,
        ];
      })}
    </div>
  );
}

const ordinal = n => `${n}${["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th"}`;

// ── one standings box: a big heat-colored cell, then the same color scale as small cells with the team's lit ──
// `at` is 0 (worst) to 1 (best) and sets the color; `cells` / `lit` draw the scale underneath, worst on the left.
function StandingBox({ label, value, note, at, cells, lit, tip, isDark, t, k }) {
  const none = value == null;
  const rgb = spectrumRgb((at ?? 0.5) * 100, isDark);
  const H = Math.round(k.row * 0.42);
  return (
    <div title={tip} style={{ background: t.inputBg, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: 12, minWidth: 0,
                              display: "grid", rowGap: 10, alignContent: "start" }}>
      <div style={{ fontSize: k.boxLabel, fontWeight: 800, color: t.text, letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "center" }}>{label}</div>
      <div style={{ height: k.boxCell, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center",
                    background: none ? t.cardBg : `rgb(${rgb.join(",")})`, color: none ? t.textFaint : inkOn(rgb),
                    fontSize: k.boxNum, fontWeight: 800, lineHeight: 1 }}>{none ? "–" : value}</div>
      <div style={{ display: "flex", gap: 2, alignItems: "center", height: H }}>
        {Array.from({ length: cells }, (_, i) => {
          const on = !none && i === lit;
          return <div key={i} style={{ flex: on ? 1.8 : 1, height: on ? H : Math.round(H * 0.55), borderRadius: 2, boxSizing: "border-box",
                                       background: `rgb(${spectrumRgb(cells > 1 ? (i / (cells - 1)) * 100 : 50, isDark).join(",")})`,
                                       border: on ? `2px solid ${t.text}` : "none", opacity: on ? 1 : isDark ? 0.55 : 0.7 }} />;
        })}
      </div>
      <div style={{ fontSize: k.boxNote, fontWeight: 600, color: t.textSecondary, textAlign: "center", lineHeight: 1.4 }}>{note}</div>
    </div>
  );
}

function standingBoxes(s, n) {
  const best = (rank, of) => (rank == null ? null : of > 1 ? (of - rank) / (of - 1) : 0.5);
  const p = s.playoff, PCELLS = 20;
  const odds = s.clinch === "e" ? "0%" : s.clinch ? "100%" : p >= 0.995 ? ">99%" : p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`;
  const spot = s.wildcard === 0 ? "In a division spot" : s.wildcard <= 2 ? `In as wild card ${s.wildcard}`
    : s.back > 0 ? `${s.back} ${s.back === 1 ? "point" : "points"} out of a spot` : "Level with the last spot in";
  return [
    { label: "Points% rank", value: ordinal(s.pts_rank), at: best(s.pts_rank, n), cells: n, lit: n - s.pts_rank,
      note: <>{fixed(s.pts_pct * 100, 1)}% of points<br />{s.record[3]} in {s.gp} games</>,
      tip: "Points earned out of points available, ranked across the league." },
    { label: "xPoints%", value: s.xpts_pct == null ? null : `${fixed(s.xpts_pct * 100, 1)}%`, at: best(s.xpts_rank, n), cells: n,
      lit: s.xpts_rank == null ? -1 : n - s.xpts_rank,
      note: s.xpts_pct == null ? "No games yet" : <>{ordinal(s.xpts_rank)} of {n}<br />{fixed(s.xpts, 1)} xPoints in {s.xgp} games</>,
      tip: "Expected points out of points available. Each game is worth 2 points for the chance of winning it plus 1 for the chance of losing it in overtime or a shootout, from both teams' shots. Each shot's expected goals are adjusted for the goalie in net." },
    { label: "Standings place", value: ordinal(s.div_place), at: best(s.div_place, s.div_size), cells: s.div_size, lit: s.div_size - s.div_place,
      note: <>{s.division} Division<br />{ordinal(s.conf_place)} in the {s.conference.replace(/ern$/, "")}</>,
      tip: "Place in the division, from the NHL's standings." },
    { label: "Playoff probability", value: odds, at: p, cells: PCELLS, lit: Math.min(PCELLS - 1, Math.floor(p * PCELLS)),
      note: <>{spot}<br />{s.left} games left</>,
      tip: "How often the team makes the playoffs in 20,000 simulations of the rest of the schedule. Team strength is goal difference averaged with goalie-adjusted expected goal difference." },
  ];
}

export default function TeamPage({ data, standings, team, season, inProgress, wide }) {
  const { theme: t, isDark } = useTheme();
  const cardRef = useRef(null), captureRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const td = data?.teams?.[team], st = standings?.teams?.[team];
  if (!td && !st) return <div style={{ color: t.textFaint, padding: 40, textAlign: "center" }}>No data for this team in {seasonLabel(season)}.</div>;

  const n = Object.keys((data || standings).teams).length;
  const name = TEAM_NAMES[team] || team;
  const seasonText = seasonLabel(season) + (inProgress ? " (in progress)" : "");
  const rec = st?.record || td?.record;                                    // [W, L, OTL, points]
  const subtitle = rec ? `${seasonText} | ${rec[0]}-${rec[1]}-${rec[2]} | ${rec[3]} PTS` : `${seasonText} | ${td.gp} GP`;
  const asOf = standings?.date ? new Date(standings.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;

  const face = (wide, ref) => {
    const k = wide ? SIZES.wide : SIZES.narrow, width = k.width;
    const bg = NHL_TEAM_PRIMARY[team] || "#1e293b";
    const light = luminance(bg) > 0.179;
    const ranks1 = TEAM_STATS.slice(0, 5), ranks2 = TEAM_STATS.slice(5);
    return (
      <div ref={ref} style={{ width, background: t.cardBg, borderRadius: 12, border: `1px solid ${t.cardBorder}`, overflow: "hidden", boxShadow: `0 4px 24px ${t.shadow}` }}>
        {/* header: same type as the player cards */}
        <div style={{ display: "flex", alignItems: "center", gap: 18, padding: `${k.pad - 4}px ${k.pad}px ${k.pad - 6}px`, background: bg, fontFamily: SITE_FONT }}>
          <img src={logoUrl(team)} alt={team} style={{ width: k.img, height: k.img, objectFit: "contain", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.4))" }}
            onError={e => { e.currentTarget.style.display = "none"; }} />
          <div style={{ flex: 1, textAlign: "center", minWidth: 0 }}>
            <div style={{ fontSize: k.name, fontWeight: 800, color: light ? "#111" : "#fff", letterSpacing: "-0.02em" }}>{name}</div>
            <div style={{ fontSize: k.sub, color: light ? "rgba(0,0,0,0.62)" : "rgba(255,255,255,0.74)", marginTop: 5, letterSpacing: "0.06em",
                          fontStyle: "italic", fontWeight: 600, textTransform: "uppercase" }}>{subtitle}</div>
          </div>
          <div style={{ width: k.img }} />
        </div>
        <div style={{ padding: `${k.pad - 4}px ${k.pad}px 6px`, fontFamily: NUM_FONT, color: t.text, display: "grid", rowGap: k.pad }}>
          {st && <Section t={t} k={k} title={`Standings${asOf ? ` (${asOf})` : ""}`}>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${wide ? 4 : 2}, minmax(0, 1fr))`, gap: wide ? 16 : 12 }}>
              {standingBoxes(st, Object.keys(standings.teams).length).map(b => <StandingBox key={b.label} {...b} isDark={isDark} t={t} k={k} />)}
            </div>
          </Section>}
          {td && <Section t={t} k={k} title={`League rank (1 = best of ${n})`}>
            {wide ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 40 }}>
                <RankRows rows={ranks1} stats={data.stats} team={team} n={n} isDark={isDark} t={t} k={k} />
                <RankRows rows={ranks2} stats={data.stats} team={team} n={n} isDark={isDark} t={t} k={k} />
              </div>
            ) : <RankRows rows={TEAM_STATS} stats={data.stats} team={team} n={n} isDark={isDark} t={t} k={k} />}
          </Section>}
        </div>
        <div style={{ padding: `12px ${k.pad}px 14px`, display: "flex", justifyContent: "space-between", gap: 12, fontSize: k.foot,
                      color: t.textFaint, fontFamily: NUM_FONT, fontWeight: 600 }}>
          <span>{seasonText} | {name}</span>
          <span style={{ fontStyle: "italic" }}>PastTheEyeTest</span>
        </div>
      </div>
    );
  };

  const width = (wide ? SIZES.wide : SIZES.narrow).width;
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const ref = wide ? cardRef : captureRef;
      for (let i = 0; i < 90 && !ref.current; i++) await new Promise(r => requestAnimationFrame(r));
      if (!ref.current) return;
      await imagesSettled(ref.current);
      const restore = await rasterizeSvgImages(ref.current);
      try { await saveCardAsPng(ref, `${team}_${seasonLabel(season)}_team.png`); } finally { restore(); }
    } finally { setSaving(false); }
  };
  const btn = { padding: "6px 16px", fontSize: 11, fontWeight: 600, background: t.inputBg, color: t.textMuted,
                border: `1px solid ${t.inputBorder}`, borderRadius: 6, cursor: saving ? "wait" : "pointer", fontFamily: "inherit" };
  return (
    <div>
      <FitToWidth designWidth={width}>{face(wide, cardRef)}</FitToWidth>
      {saving && !wide && (
        <div aria-hidden="true" style={{ position: "fixed", left: -20000, top: 0, width: SIZES.wide.width, pointerEvents: "none" }}>
          {face(true, captureRef)}
        </div>
      )}
      <div style={{ maxWidth: width, margin: "10px auto 0", display: "flex", justifyContent: "flex-end", fontFamily: NUM_FONT }}>
        <button style={btn} onClick={save} disabled={saving}>{saving ? "Saving…" : "Save as PNG"}</button>
      </div>
    </div>
  );
}
