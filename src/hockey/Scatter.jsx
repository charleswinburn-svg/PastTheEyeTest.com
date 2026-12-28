import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { NUM_FONT } from "../baseball/SharedComponents.jsx";
import { TIERS, TIER_COLORS } from "./nhlColors.js";
import { leaderboardColumns, teamColumns, stemOf, perGamePace, niceTicks, fixed } from "./rows.js";
import { useNhl, toObjects, logoUrl, seasonGames } from "./nhlData.js";
import { Segmented } from "./PlayerCard.jsx";

// ═══════════════════════════════════════════════════════════
// SCATTER PLOTS
// Any two leaderboard stats against each other, for players (skaters or goalies) or teams.
// An axis whose stat is better when lower (rows.js `invert`) runs high to low, so up and to
// the right is always better. Team values: counting stats summed over the team's players,
// rates and ratings weighted by minutes (skaters) or shots (goalies), plus the team's results.
// Every choice lives in the query (mode, kind, x, y), so a plot can be linked.
// ═══════════════════════════════════════════════════════════

const DEFAULTS = {
  skaters: { x: "off", y: "def" },
  goalies: { x: "gsax100", y: "war" },
  team: { x: "t.gf_gp", y: "t.ga_gp" },
};
const PAD = { left: 62, right: 22, top: 24, bottom: 56 };
const LABELS = 12;                                            // outliers named on the league-wide plot

// ── name labels that never overlap ──
// Width of a label in the plot's font (canvas measure; a little slack for the font loading late).
let measureCtx = null;
const textWidth = str => {
  if (typeof document === "undefined") return str.length * 6.5;
  measureCtx ||= document.createElement("canvas").getContext("2d");
  measureCtx.font = `700 11px ${NUM_FONT}`;
  return measureCtx.measureText(str).width + 2;
};
const LABEL_H = 13, GAP = 3, DOT = 6;
// Places each label (in priority order) at the first free spot around its dot: beside, above,
// below, then the diagonals, then the same again further out with a leader line. A spot is
// free if it stays inside the plot, keeps GAP clear of every label already placed, and covers
// no other dot. If no spot is free it takes the one covering fewest dots, unless `strict`
// (league-wide outliers), where that label is skipped.
function placeLabels(items, dots, box, { strict, max = Infinity }) {
  const placed = [];
  const hits = (a, b) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
  const covers = (r, self) => dots.reduce((n, d) => n + (d !== self &&
    d.px + DOT > r.x && d.px - DOT < r.x + r.w && d.py + DOT > r.y && d.py - DOT < r.y + r.h ? 1 : 0), 0);
  for (const p of items) {
    if (placed.length >= max) break;
    const w = textWidth(p.name), h = LABEL_H;
    let best = null;
    for (const [ring, d] of [[0, 8], [1, 20], [2, 34], [3, 50], [4, 70], [5, 95]]) {
      const spots = [[d, -h / 2], [-d - w, -h / 2], [-w / 2, -d - h], [-w / 2, d],
                     [d * 0.75, -d * 0.75 - h], [d * 0.75, d * 0.75], [-d * 0.75 - w, -d * 0.75 - h], [-d * 0.75 - w, d * 0.75]];
      for (const [dx, dy] of spots) {
        const r = { x: p.px + dx, y: p.py + dy, w, h };
        if (r.x < box.x + 2 || r.y < box.y + 2 || r.x + w > box.x + box.w - 2 || r.y + h > box.y + box.h - 2) continue;
        if (placed.some(q => hits(r, q.r))) continue;
        const score = covers(r, p) * 100 + ring * 10;
        if (!best || score < best.score) best = { r, ring, score };
      }
      if (best && best.score < 100) break;                  // a clear spot: take the nearest ring
    }
    if (!best || (strict && best.score >= 100)) continue;
    placed.push({ p, r: best.r, leader: best.ring > 0 });
  }
  return placed;
}

const mean = xs => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
const sd = xs => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))) || 1; };

function useWidth(ref) {
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

export default function Scatter({ season, v, query, setQuery, team, onTeam, onPick }) {
  const { theme: t, isDark } = useTheme();
  const mode = query.mode === "player" ? "player" : "team";
  const kind = query.kind === "goalies" ? "goalies" : "skaters";
  const skaters = useNhl(`skaters_${season}.json`), goalies = useNhl(`goalies_${season}.json`), teamsFile = useNhl("teams.json");
  const teamPages = useNhl(`team_${season}.json`);              // points% and xPoints%; the other stats work without it
  const [basis, setBasis] = useState("total");
  const [pos, setPos] = useState("All");
  const [minGp, setMinGp] = useState(null);
  const [hover, setHover] = useState(null);
  const boxRef = useRef(null);
  const width = useWidth(boxRef);
  const L = seasonGames(season);

  // ── the columns on offer, and the two chosen ──
  const cols = useMemo(() => (mode === "team" ? teamColumns(v)
    : leaderboardColumns(kind, v).map(c => ({ ...c, id: stemOf(c.col), short: c.head }))), [mode, kind, v]);
  const def = DEFAULTS[mode === "team" ? "team" : kind];
  const X = cols.find(c => c.id === query.x) || cols.find(c => c.id === def.x);
  const Y = cols.find(c => c.id === query.y) || cols.find(c => c.id === def.y);
  const groups = useMemo(() => [...new Set(cols.map(c => c.group))], [cols]);

  const sk = useMemo(() => toObjects(skaters.data), [skaters.data]);
  const gk = useMemo(() => toObjects(goalies.data), [goalies.data]);
  const people = kind === "goalies" ? gk : sk;
  const gpKey = kind === "goalies" ? "games" : "gp";
  const mostGp = useMemo(() => Math.max(0, ...people.map(p => p[gpKey] || 0)), [people, gpKey]);
  const least = minGp ?? Math.min(kind === "skaters" ? 20 : 10, Math.floor(mostGp / 4));
  const teamList = useMemo(() => [...new Set(sk.map(p => p.team).filter(Boolean))].sort(), [sk]);

  // ── points ──
  const points = useMemo(() => {
    if (!X || !Y) return [];
    if (mode === "player") {
      let rows = people.filter(p => (p[gpKey] || 0) >= least && (pos === "All" || p.pos_group === pos));
      if (basis === "full") rows = perGamePace(rows, [X, Y].filter(c => c.perGame).map(c => c.col), L, gpKey);
      return rows.map(p => ({
        id: p.player_id, label: p.player, team: p.team, pos: p.pos_group, tier: p.tier_WAR, gp: p[gpKey],
        x: p[X.col], y: p[Y.col], color: TIER_COLORS[p.pos_group]?.[p.tier_WAR] || null,
      })).filter(p => p.x != null && p.y != null && isFinite(p.x) && isFinite(p.y));
    }
    const rows = toObjects(teamsFile.data).filter(r => r.season === season).map(r => {
      const s = teamPages.data?.teams?.[r.team];
      return { ...r, pts_pct: s?.pts_pct, xpts_pct: s?.xpts_pct };
    });
    const byTeam = kind => {
      const m = new Map();
      for (const p of kind === "skaters" ? sk : gk) if (p.team) (m.get(p.team) || m.set(p.team, []).get(p.team)).push(p);
      return m;
    };
    const roster = { skaters: byTeam("skaters"), goalies: byTeam("goalies") };
    const valueOf = (c, r) => {
      let x;
      if (c.kind === "team") x = c.get(r);
      else {
        const list = (roster[c.kind].get(r.team) || []).filter(p => p[c.col] != null);
        if (!list.length) return null;
        if (c.agg === "sum") x = list.reduce((s, p) => s + p[c.col], 0);
        else {
          const wk = c.kind === "skaters" ? (v === "3y" ? "min_all_3y_weighted" : "min_all_1y") : (v === "3y" ? "shots_3y_weighted" : "shots");
          const w = list.reduce((s, p) => s + (p[wk] || 0), 0);
          x = w ? list.reduce((s, p) => s + p[c.col] * (p[wk] || 0), 0) / w : null;
        }
      }
      if (x == null || !isFinite(x)) return null;
      return basis === "full" && c.perGame ? (r.gp ? x * L / r.gp : null) : x;
    };
    return rows.map(r => ({ id: r.team, label: r.team, team: r.team, gp: r.gp, x: valueOf(X, r), y: valueOf(Y, r) }))
      .filter(p => p.x != null && p.y != null);
  }, [mode, people, gpKey, least, pos, basis, X, Y, L, teamsFile.data, teamPages.data, season, sk, gk, v]);

  // ── layout ──
  // a team's players are all named, so a narrow screen gets a taller plot to fit them
  const height = Math.round(Math.max(mode === "player" && team ? 500 : 340, Math.min(680, width * 0.62)));
  const g = useMemo(() => {
    if (!points.length || !width) return null;
    const axis = (vals, inv, len, start, flipScreen, roomy) => {
      let lo = Math.min(...vals), hi = Math.max(...vals);
      const span = hi - lo || Math.abs(hi) || 1, padv = span * (roomy ? 0.14 : 0.07);
      lo -= padv; hi += padv;
      // screen position: higher values right (x) or up (y), unless the stat is inverted
      const toPx = val => {
        const f = (val - lo) / (hi - lo);
        const along = inv ? 1 - f : f;
        return flipScreen ? start + len - along * len : start + along * len;
      };
      return { lo, hi, toPx, ticks: niceTicks(lo, hi, Math.max(4, Math.round(len / 110))) };
    };
    const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const mx = mean(xs), my = mean(ys), sx = sd(xs), sy = sd(ys);
    // A team picked in player mode: only its players are drawn, every one named, and the axes
    // fit them so they spread out. The dashed lines stay at the league average.
    const mine = mode === "player" && team ? points.filter(p => p.team === team) : null;
    if (mine && !mine.length) return null;
    const fit = mine || points;
    const ax = axis(fit.map(p => p.x), X.invert, plotW, PAD.left, false, !!mine);
    const ay = axis(fit.map(p => p.y), Y.invert, plotH, PAD.top, true, !!mine);
    const pts = fit.map(p => ({ ...p, px: ax.toPx(p.x), py: ay.toPx(p.y),
      far: Math.hypot((p.x - mx) / sx, (p.y - my) / sy) }));
    // last names, or initial and last name where two shown players share one
    const last = p => p.label.split(" ").slice(-1)[0];
    const count = pts.reduce((m, p) => m.set(last(p), (m.get(last(p)) || 0) + 1), new Map());
    for (const p of pts) p.name = count.get(last(p)) > 1 ? `${p.label[0]}. ${last(p)}` : last(p);
    const labels = mode !== "player" ? [] : placeLabels([...pts].sort((a, b) => b.far - a.far), pts,
      { x: PAD.left, y: PAD.top, w: plotW, h: plotH }, mine ? { strict: false } : { strict: true, max: LABELS });
    const clampX = v => Math.max(PAD.left, Math.min(PAD.left + plotW, v)), clampY = v => Math.max(PAD.top, Math.min(PAD.top + plotH, v));
    const avgX = ax.toPx(mx), avgY = ay.toPx(my);
    return { ax, ay, pts, all: points.length, mine: !!mine, labels, plotW, plotH, meanX: mx, meanY: my,
             mx: clampX(avgX), my: clampY(avgY), showMx: avgX === clampX(avgX), showMy: avgY === clampY(avgY) };
  }, [points, width, height, X, Y, mode, team]);

  const set = patch => setQuery(patch);
  const pickCol = axisKey => e => set({ [axisKey]: e.target.value });
  const nearest = e => {
    if (!g) return null;
    const r = boxRef.current.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    let best = null, bd = mode === "team" ? 22 : 14;
    for (const p of g.pts) { const d = Math.hypot(p.px - px, p.py - py); if (d < bd) { bd = d; best = p; } }
    return best;
  };
  const onClick = e => {
    const p = nearest(e);
    if (!p) return;
    if (mode === "player") onPick(p.id, kind);
    else { onTeam(p.team); set({ mode: "player", x: null, y: null }); }
  };

  const input = { padding: "6px 8px", background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 6,
                  color: t.text, fontSize: 12, outline: "none", fontFamily: "inherit", maxWidth: 230 };
  const label = { fontSize: 10, fontWeight: 700, color: t.textFaint, letterSpacing: "0.06em", textTransform: "uppercase", marginRight: 6 };
  const axisSelect = (key, c) => (
    <select value={c?.id || ""} onChange={pickCol(key)} style={input} aria-label={`${key.toUpperCase()} axis`} title={c?.tip}>
      {groups.map(gr => (
        <optgroup key={gr} label={gr}>
          {cols.filter(x => x.group === gr).map(x => <option key={x.id} value={x.id}>{mode === "team" ? x.head : x.short}{x.invert ? " (lower is better)" : ""}</option>)}
        </optgroup>
      ))}
    </select>
  );
  const fmt = (c, val) => fixed(val, c.dec === 0 && basis === "full" && c.perGame ? 1 : c.dec);
  const axisName = (c, dir) => `${c.head}${basis === "full" && c.perGame ? ` /${L}` : ""}${c.invert ? (width < 600 ? " (reversed)" : `  (reversed: lower is better ${dir})`) : ""}`;
  const loading = !skaters.data || !goalies.data || (mode === "team" && (!teamsFile.data || !(teamPages.data || teamPages.error)));
  const hp = hover && g?.pts.find(p => p.id === hover);
  const legend = mode === "player" ? (kind === "goalies" ? ["G"] : pos === "All" ? ["F", "D"] : [pos]) : [];

  return (
    <div style={{ fontFamily: NUM_FONT }}>
      {/* controls */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px", marginBottom: 10 }}>
        <Segmented t={t} value={mode} onChange={m => set({ mode: m === "team" ? null : m, x: null, y: null })}
          options={[["team", "Teams"], ["player", "Players"]]} />
        {mode === "player" && <Segmented t={t} value={kind} onChange={k => { set({ kind: k === "skaters" ? null : k, x: null, y: null }); setMinGp(null); setPos("All"); }}
          options={[["skaters", "Skaters"], ["goalies", "Goalies"]]} />}
        {mode === "player" && kind === "skaters" && <span><span style={label}>Position</span>
          <Segmented t={t} value={pos} onChange={setPos} options={[["All", "All"], ["F", "Fwd"], ["D", "Def"]]} /></span>}
        <span><span style={label}>{mode === "player" ? "Team" : "Highlight"}</span>
          <select value={team} onChange={e => onTeam(e.target.value)} style={input}>
            <option value="">{mode === "player" ? "All teams" : "No team"}</option>{teamList.map(x => <option key={x} value={x}>{x}</option>)}
          </select></span>
        {mode === "player" && <span style={{ display: "inline-flex", alignItems: "center" }}><span style={label}>Min games</span>
          <input type="range" min={0} max={Math.max(mostGp, 1)} value={least} onChange={e => setMinGp(+e.target.value)} style={{ width: 100, accentColor: t.accent }} />
          <b style={{ marginLeft: 8, fontSize: 12, color: t.text, minWidth: 18 }}>{least}</b></span>}
        <span title={`Counting stats as a full-season pace: total × ${L} ÷ games played.`}><span style={label}>Basis</span>
          <Segmented t={t} value={basis} onChange={setBasis} options={[["total", "Total"], ["full", `/${L}`]]} /></span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 10px", marginBottom: 14 }}>
        <span style={label}>X</span>{axisSelect("x", X)}
        <button onClick={() => set({ x: Y.id, y: X.id })} title="Swap the axes"
          style={{ ...input, cursor: "pointer", fontWeight: 800, padding: "6px 10px" }}>⇄</button>
        <span style={label}>Y</span>{axisSelect("y", Y)}
      </div>

      {/* plot */}
      <div style={{ background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 10, padding: "12px 12px 8px" }}>
        {legend.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginBottom: 8, fontSize: 11, fontWeight: 600, color: t.textSecondary }}>
            {legend.map(pg => (
              <span key={pg} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "3px 10px" }}>
                {legend.length > 1 && <b style={{ color: t.textMuted }}>{pg === "F" ? "Forwards" : "Defense"}</b>}
                {TIERS[pg].map(name => (
                  <span key={name} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 5, background: TIER_COLORS[pg][name] || t.textFaint }} />{name}
                  </span>
                ))}
              </span>
            ))}
          </div>
        )}
        <div ref={boxRef} style={{ position: "relative", width: "100%", height, cursor: hp ? "pointer" : "default", touchAction: "pan-y" }}
          onPointerMove={e => setHover(nearest(e)?.id ?? null)} onPointerLeave={() => setHover(null)} onClick={onClick}>
          {loading ? (
            <div style={{ color: t.textFaint, padding: 60, textAlign: "center", fontSize: 13 }}>Loading…</div>
          ) : !g ? (
            <div style={{ color: t.textFaint, padding: 60, textAlign: "center", fontSize: 13 }}>Nothing to plot for these choices.</div>
          ) : (
            <svg width={width} height={height} style={{ display: "block", fontFamily: NUM_FONT }}>
              {/* better-better and worse-worse corners */}
              <rect x={g.mx} y={PAD.top} width={PAD.left + g.plotW - g.mx} height={g.my - PAD.top} fill="rgba(34,197,94,0.07)" />
              <rect x={PAD.left} y={g.my} width={g.mx - PAD.left} height={PAD.top + g.plotH - g.my} fill="rgba(239,68,68,0.07)" />
              {g.ax.ticks.ticks.map(val => (
                <g key={`x${val}`}>
                  <line x1={g.ax.toPx(val)} x2={g.ax.toPx(val)} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.tableBorder} strokeWidth="0.6" />
                  <text x={g.ax.toPx(val)} y={PAD.top + g.plotH + 16} fontSize="11" fontWeight="700" fill={t.textMuted} textAnchor="middle">{fixed(val, g.ax.ticks.decimals)}</text>
                </g>
              ))}
              {g.ay.ticks.ticks.map(val => (
                <g key={`y${val}`}>
                  <line x1={PAD.left} x2={PAD.left + g.plotW} y1={g.ay.toPx(val)} y2={g.ay.toPx(val)} stroke={t.tableBorder} strokeWidth="0.6" />
                  <text x={PAD.left - 8} y={g.ay.toPx(val) + 4} fontSize="11" fontWeight="700" fill={t.textMuted} textAnchor="end">{fixed(val, g.ay.ticks.decimals)}</text>
                </g>
              ))}
              {g.showMx && <line x1={g.mx} x2={g.mx} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.textMuted} strokeDasharray="5 4" strokeWidth="1" />}
              {g.showMy && <line x1={PAD.left} x2={PAD.left + g.plotW} y1={g.my} y2={g.my} stroke={t.textMuted} strokeDasharray="5 4" strokeWidth="1" />}
              <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill="none" stroke={t.cardBorder} />
              <text x={PAD.left + g.plotW} y={PAD.top - 8} fontSize="11" fontWeight="800" fill={t.textFaint} textAnchor="end">better ↗</text>

              <text x={PAD.left + g.plotW / 2} y={height - 12} fontSize="12.5" fontWeight="800" fill={t.textSecondary} textAnchor="middle">{axisName(X, "→")}</text>
              <text transform={`translate(14,${PAD.top + g.plotH / 2}) rotate(-90)`} fontSize="12.5" fontWeight="800" fill={t.textSecondary} textAnchor="middle">{axisName(Y, "↑")}</text>

              {mode === "team" ? g.pts.map(p => {
                const s = width < 600 ? 22 : 30, dim = team && p.team !== team;
                return (
                  <g key={p.id} opacity={dim ? 0.3 : 1}>
                    {(hover === p.id || team === p.team) && <circle cx={p.px} cy={p.py} r={s / 2 + 4} fill="none" stroke={t.accent} strokeWidth="2" />}
                    <image href={logoUrl(p.team, isDark ? "dark" : "light")} x={p.px - s / 2} y={p.py - s / 2} width={s} height={s} />
                  </g>
                );
              }) : (
                <>
                  {g.pts.map(p => {
                    return <circle key={p.id} cx={p.px} cy={p.py} r={hover === p.id ? 7 : 5}
                      fill={p.color || t.textFaint} fillOpacity={0.95} stroke={t.cardBg} strokeWidth={1.2} />;
                  })}
                  {g.labels.filter(l => l.leader).map(({ p, r }) => {
                    // from the dot's edge to the nearest point of its label
                    const tx = Math.max(r.x, Math.min(r.x + r.w, p.px)), ty = Math.max(r.y, Math.min(r.y + r.h, p.py));
                    const d = Math.hypot(tx - p.px, ty - p.py) || 1;
                    return <line key={`l${p.id}`} x1={p.px + (tx - p.px) / d * 6} y1={p.py + (ty - p.py) / d * 6} x2={tx} y2={ty}
                      stroke={t.textMuted} strokeWidth="0.8" style={{ pointerEvents: "none" }} />;
                  })}
                  {g.labels.map(({ p, r }) => (
                    <text key={`n${p.id}`} x={r.x + 1} y={r.y + LABEL_H - 3} fontSize="11" fontWeight="700" fill={t.text}
                      stroke={t.cardBg} strokeWidth="3" paintOrder="stroke" style={{ pointerEvents: "none" }}>{p.name}</text>
                  ))}
                </>
              )}
            </svg>
          )}

          {hp && (
            <div style={{ position: "absolute", pointerEvents: "none", zIndex: 5, top: Math.min(hp.py + 12, height - 110),
              ...(hp.px > width / 2 ? { right: width - hp.px + 12 } : { left: hp.px + 12 }),
              background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 8, padding: "8px 10px",
              boxShadow: `0 6px 18px ${t.shadow}`, fontSize: 12, lineHeight: 1.55, color: t.textSecondary, whiteSpace: "nowrap" }}>
              <div style={{ fontWeight: 800, color: t.text }}>{hp.label}</div>
              {mode === "player" && <div>{hp.team} · {hp.tier || "–"} · {hp.gp} GP</div>}
              {mode === "team" && <div>{hp.gp} GP</div>}
              <div>{X.head}: <b style={{ color: t.text }}>{fmt(X, hp.x)}</b></div>
              <div>{Y.head}: <b style={{ color: t.text }}>{fmt(Y, hp.y)}</b></div>
              <div style={{ color: t.textFaint, fontSize: 11 }}>{mode === "player" ? "Click to open his card" : "Click to see its players"}</div>
            </div>
          )}
        </div>
      </div>

      <div style={{ fontSize: 11, color: t.textFaint, marginTop: 8, lineHeight: 1.6 }}>
        {g ? (g.pts.length < g.all
          ? `${g.pts.length} ${team} ${kind} · axes fit ${team}'s players; dashed lines are the league average of all ${g.all} (${fmt(X, g.meanX)}, ${fmt(Y, g.meanY)})`
          : `${g.pts.length} ${mode === "team" ? "teams" : kind} · dashed lines are the average of those shown (${fmt(X, g.meanX)}, ${fmt(Y, g.meanY)})`) : ""}
        {[X, Y].some(c => c?.invert) ? " · a reversed axis runs high to low, so up and right are always better" : ""}
        {basis === "full" ? ` · /${L}: counting stats × ${L} ÷ games played` : ""}
        {mode === "team" ? " · team values: counting stats summed over each team's players (a traded player counts for his latest team), rates and ratings weighted by minutes (skaters) or shots (goalies); team results are this season's" : ""}
      </div>
    </div>
  );
}
