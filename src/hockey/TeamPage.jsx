import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { NUM_FONT, saveCardAsPng } from "../baseball/SharedComponents.jsx";
import FitToWidth from "../FitToWidth.jsx";
import { Section, rasterizeSvgImages, imagesSettled } from "./PlayerCard.jsx";
import { spectrumRgb, inkOn, luminance } from "./nhlColors.js";
import { fixed } from "./rows.js";
import { seasonLabel, logoUrl, flagUrl, headshotUrl, headshotFallback, NHL_TEAM_PRIMARY, TEAM_NAMES } from "./nhlData.js";

// ═══════════════════════════════════════════════════════════
// TEAM PAGE
// Where the team ranks on ten numbers, then the lineup our models would ice: forward lines,
// defence pairs and goalies at 5-on-5 on the left, power play and penalty kill units on the
// right, each with a typical night's ice time. Data: team_{season}.json (nhl/team_site.py).
// ═══════════════════════════════════════════════════════════

const SITE_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const SIZES = {
  wide:   { width: 1320, pad: 28, name: 39, sub: 17, img: 104, section: 14, row: 44, label: 17, labelW: 250, valueW: 72,
            num: 21, unitName: 15, unitStat: 13, chip: 10.5, foot: 12, shot: 64 },
  narrow: { width: 640, pad: 20, name: 30, sub: 14, img: 80, section: 12, row: 36, label: 14, labelW: 190, valueW: 58,
            num: 17, unitName: 13.5, unitStat: 12, chip: 9.5, foot: 10, shot: 56 },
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

const POS = { C: "C", L: "LW", R: "RW", D: "D", G: "G" };
const ordinal = n => `${n}${["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th"}`;
const pct = (a, b) => (a + b > 0 ? (a / (a + b)) * 100 : null);

// ── one suggested unit: who, the model's view, typical minutes, and how they have really done together ──
function Unit({ label, unit, kind, players, team, season, t, k, isDark }) {
  const xgfPct = unit.gf60 != null && unit.ga60 != null ? pct(unit.gf60, unit.ga60) : null;
  const a = unit.actual;
  const stat = (name, value, title) => (
    <span title={title} style={{ whiteSpace: "nowrap" }}>
      <span style={{ color: t.textFaint, fontWeight: 600 }}>{name} </span><b style={{ color: t.text }}>{value}</b>
    </span>
  );
  let model;
  if (kind === "pp") model = stat("Exp. GF/60", fixed(unit.gf60, 2), "Expected goals for per 60 minutes on the power play: chances, finishing, setup and faceoffs.");
  else if (kind === "pk") model = stat("Exp. GA/60", fixed(unit.ga60, 2), "Expected goals against per 60 minutes shorthanded, including faceoffs.");
  else model = <>
    {stat("Exp. GF/60", fixed(unit.gf60, 2), "Expected goals for per 60 minutes at 5-on-5: chances, finishing, setup, penalties drawn and faceoffs.")}
    {stat("GA/60", fixed(unit.ga60, 2), "Expected goals against per 60 minutes at 5-on-5.")}
    {xgfPct != null && <span style={{ whiteSpace: "nowrap", padding: "1px 7px", borderRadius: 5, fontWeight: 800,
      background: `rgb(${spectrumRgb(50 + (xgfPct - 50) * 4, isDark).join(",")})`, color: inkOn(spectrumRgb(50 + (xgfPct - 50) * 4, isDark)) }}
      title="Expected share of the goals at 5-on-5.">{fixed(xgfPct, 1)}%</span>}
  </>;
  // How this exact unit has really done together this season. Shares are only shown after ten
  // minutes together; before that one shot swings them from 0% to 100%.
  let together;
  if (!a || a[0] < 1) together = <span style={{ color: t.textFaint }}>Not used together this season</span>;
  else {
    const share = pct(a[1], a[2]);
    together = <span title="How this exact unit has really done together this season.">
      Together this season: <b style={{ color: t.textSecondary }}>{fixed(a[0], 1)} min</b>
      {(kind === "f" || kind === "d") && a[0] >= 10 && share != null ? <>, xGF% <b style={{ color: t.textSecondary }}>{fixed(share, 1)}%</b></> : null}
      , goals <b style={{ color: t.textSecondary }}>{a[3]}–{a[4]}</b>
    </span>;
  }
  return (
    <div style={{ background: t.inputBg, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: "9px 12px 9px" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: k.unitStat, fontWeight: 800, color: t.text, letterSpacing: "0.05em", textTransform: "uppercase" }}>
          {label} <span style={{ color: t.accent }}>· ~{fixed(unit.min, 1)} min/game</span>
          {unit.role && <span title={unit.use} style={{ marginLeft: 8, padding: "1px 7px", borderRadius: 5, fontSize: k.chip, letterSpacing: "0.04em",
                                                        color: t.text, border: `1px solid ${t.cardBorder}`, background: t.cardBg }}>{unit.role}</span>}
        </span>
        <span style={{ display: "inline-flex", gap: 10, alignItems: "center", fontSize: k.unitStat }}>{model}</span>
      </div>
      {(kind === "pp" || kind === "pk"
        ? [unit.ids.filter(id => players[String(id)]?.pos !== "D"), unit.ids.filter(id => players[String(id)]?.pos === "D")]
        : [unit.ids]
      ).filter(row => row.length).map((row, r) => (
        <div key={r} style={{ display: "grid", gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))`, gap: 8, marginTop: r ? 8 : 10 }}>
          {row.map(id => <PlayerTile key={id} id={id} p={players[String(id)]} team={team} season={season} t={t}
                                     k={row.length >= 4 ? { ...k, unitName: k.unitName * 0.86, chip: k.chip * 0.92 } : k} />)}
        </div>
      ))}
      <div style={{ fontSize: k.chip + 1, color: t.textMuted, marginTop: 6, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span>{together}</span>
        {unit.use && <span style={{ color: t.textSecondary, fontWeight: 700 }}>{unit.use}</span>}
      </div>
    </div>
  );
}

const POS_NAME = { C: "Center", L: "Left wing", R: "Right wing", D: "Defense", G: "Goalie" };

function Headshot({ id, team, season, size, t }) {
  const first = headshotUrl(id, team, season);
  const [src, setSrc] = useState(first);
  useEffect(() => { setSrc(first); }, [first]);
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", position: "relative", flexShrink: 0,
                  background: t.cardBg, border: `2px solid ${t.cardBorder}` }}>
      {src && <img src={src} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        onError={() => setSrc(x => (x && x !== headshotFallback(id) ? headshotFallback(id) : null))} />}
    </div>
  );
}

// One player: headshot, then "#97 Connor McDavid" and his flag, then his role.
function PlayerTile({ id, p, team, season, t, k }) {
  if (!p) return null;
  const role = [POS_NAME[p.pos] ? POS_NAME[p.pos] + (p.hand ? ` (${p.hand})` : "") : null, ...(p.tags || []).slice(0, 2)].filter(Boolean);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", minWidth: 0, gap: 5 }}>
      <Headshot id={id} team={team} season={season} size={k.shot} t={t} />
      <div style={{ fontSize: k.unitName, fontWeight: 800, color: t.text, lineHeight: 1.2 }}>
        {p.num != null && <span style={{ color: t.textFaint }}>#{p.num} </span>}
        {p.n}
        {p.flag && <img src={flagUrl(p.flag)} alt={p.flag.toUpperCase()} title={p.flag.toUpperCase()}
          style={{ height: Math.round(k.unitName * 0.78), borderRadius: 2, border: `1px solid ${t.cardBorder}`, marginLeft: 6, verticalAlign: "-1px" }}
          onError={e => { e.currentTarget.style.display = "none"; }} />}
      </div>
      <div style={{ fontSize: k.chip + 0.5, fontWeight: 700, color: t.accent, lineHeight: 1.35 }}>{role.join(" · ")}</div>
    </div>
  );
}



export default function TeamPage({ data, team, season, inProgress, wide }) {
  const { theme: t, isDark } = useTheme();
  const cardRef = useRef(null), captureRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const td = data?.teams?.[team];
  if (!td) return <div style={{ color: t.textFaint, padding: 40, textAlign: "center" }}>No data for this team in {seasonLabel(season)}.</div>;

  const n = Object.keys(data.teams).length;
  const players = data.players || {};
  const name = TEAM_NAMES[team] || team;
  const seasonText = seasonLabel(season) + (inProgress ? " (in progress)" : "");
  const rec = td.record;                                    // [W, L, OTL, points]
  const subtitle = rec ? `${seasonText} | ${rec[0]}-${rec[1]}-${rec[2]} | ${rec[3]} PTS` : `${seasonText} | ${td.gp} GP`;
  const opt = td.optimal || {};
  const trees = data.model?.f_trees?.used || data.model?.d_trees?.used;
  const out = (opt.out || []).filter(([id]) => players[String(id)]);
  const outDate = d => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null);

  const face = (wide, ref) => {
    const k = wide ? SIZES.wide : SIZES.narrow, width = k.width;
    const bg = NHL_TEAM_PRIMARY[team] || "#1e293b";
    const light = luminance(bg) > 0.179;
    const ranks1 = TEAM_STATS.slice(0, 5), ranks2 = TEAM_STATS.slice(5);
    const gUnit = (g, i) => {
      const p = players[String(g.id)];
      return (
        <div key={g.id} style={{ background: t.inputBg, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: "9px 12px" }}>
          <div style={{ fontSize: k.unitStat, fontWeight: 800, color: t.text, letterSpacing: "0.05em", textTransform: "uppercase" }}>
            {i === 0 ? (g.share < 0.6 ? "1A" : "Starter") : (g.share > 0.4 ? "1B" : "Backup")} <span style={{ color: t.accent }}>· ~{Math.round(g.share * 82)} of 82 starts ({Math.round(g.share * 100)}%)</span>
          </div>
          <div style={{ marginTop: 10 }}><PlayerTile id={g.id} p={p} team={team} season={season} t={t} k={k} /></div>
        </div>
      );
    };
    const fiveOnFive = (
      <Section t={t} k={k} title="5-on-5">
        <div style={{ display: "grid", rowGap: 8 }}>
          {(opt.f || []).map((u, i) => <Unit key={"f" + i} label={`Line ${i + 1}`} unit={u} kind="f" players={players} team={team} season={season} t={t} k={k} isDark={isDark} />)}
          <div style={{ height: 4 }} />
          {(opt.d || []).map((u, i) => <Unit key={"d" + i} label={`Pair ${i + 1}`} unit={u} kind="d" players={players} team={team} season={season} t={t} k={k} isDark={isDark} />)}
          <div style={{ height: 4 }} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>{(opt.g || []).map(gUnit)}</div>
        </div>
      </Section>
    );
    const special = (
      <Section t={t} k={k} title="Special teams">
        <div style={{ display: "grid", rowGap: 8 }}>
          {(opt.pp || []).map((u, i) => <Unit key={"pp" + i} label={`Power play ${i + 1}`} unit={u} kind="pp" players={players} team={team} season={season} t={t} k={k} isDark={isDark} />)}
          <div style={{ height: 4 }} />
          {(opt.pk || []).map((u, i) => <Unit key={"pk" + i} label={`Penalty kill ${i + 1}`} unit={u} kind="pk" players={players} team={team} season={season} t={t} k={k} isDark={isDark} />)}
          <div style={{ fontSize: k.chip + 1, color: t.textMuted, lineHeight: 1.5, marginTop: 4 }}>
            The team has averaged {fixed(td.pp_min / Math.max(td.gp, 1), 1)} power play and {fixed(td.pk_min / Math.max(td.gp, 1), 1)} penalty kill minutes a game.
            Minutes split them by how far apart the units are in quality.
          </div>
        </div>
      </Section>
    );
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
          <Section t={t} k={k} title={`League rank (1 = best of ${n})`}>
            {wide ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 40 }}>
                <RankRows rows={ranks1} stats={data.stats} team={team} n={n} isDark={isDark} t={t} k={k} />
                <RankRows rows={ranks2} stats={data.stats} team={team} n={n} isDark={isDark} t={t} k={k} />
              </div>
            ) : <RankRows rows={TEAM_STATS} stats={data.stats} team={team} n={n} isDark={isDark} t={t} k={k} />}
          </Section>
          <div>
            <div style={{ fontSize: k.section + 2, fontWeight: 800, color: t.text, letterSpacing: "0.07em", textTransform: "uppercase" }}>Optimal lineup</div>
            <div style={{ fontSize: k.chip + 1.5, color: t.textMuted, margin: "4px 0 14px", lineHeight: 1.5 }}>
              From the players in the lineup for at least 2 of the team's last 4 games. Each player counts everything in his
              ratings: 5-on-5 offense and defense, finishing, setup, penalties, faceoffs, power play and penalty kill. When his
              ratings rest on few minutes, they lean on how his coach is using him now. Every line has one of the team's top
              four centers, D pairs pair a left and a right shot where the roster allows, and power plays have shooters on
              both sides. Units that already play together keep part of their real results.
              {trees ? " Decision trees add what the mix of skills on a unit is worth." : ""} Minutes add up to the team's own
              5-on-5, power play and penalty kill time a game and follow its spread of skill: units well above the team's
              average play more, so a team with even lines rolls them and one with a standout line leans on it. A shutdown
              unit plays at least second-unit minutes, since it is out whenever the opponents' top line is.
              {out.length > 0 && <div style={{ marginTop: 6, color: t.text }}>
                <b>Out lately:</b> {out.map(([id, d], i) => <span key={id}>{i ? ", " : ""}{players[String(id)].n}{outDate(d) ? ` (last played ${outDate(d)})` : ""}</span>)}
              </div>}
            </div>
            {wide ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 28, alignItems: "start" }}>{fiveOnFive}{special}</div>
            ) : <div style={{ display: "grid", rowGap: k.pad }}>{fiveOnFive}{special}</div>}
          </div>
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
