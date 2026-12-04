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
const LABELS = 12;                                            // players named on the plot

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
  const { theme: t } = useTheme();
  const mode = query.mode === "player" ? "player" : "team";
  const kind = query.kind === "goalies" ? "goalies" : "skaters";
  const skaters = useNhl(`skaters_${season}.json`), goalies = useNhl(`goalies_${season}.json`), teamsFile = useNhl("teams.json");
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
    const rows = toObjects(teamsFile.data).filter(r => r.season === season);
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
  }, [mode, people, gpKey, least, pos, basis, X, Y, L, teamsFile.data, season, sk, gk, v]);

  // ── layout ──
  const height = Math.round(Math.max(340, Math.min(680, width * 0.62)));
  const g = useMemo(() => {
    if (!points.length || !width) return null;
    const axis = (vals, inv, len, start, flipScreen) => {
      let lo = Math.min(...vals), hi = Math.max(...vals);
      const span = hi - lo || Math.abs(hi) || 1, padv = span * 0.07;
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
    const ax = axis(points.map(p => p.x), X.invert, plotW, PAD.left, false);
    const ay = axis(points.map(p => p.y), Y.invert, plotH, PAD.top, true);
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const mx = mean(xs), my = mean(ys), sx = sd(xs), sy = sd(ys);
    const pts = points.map(p => ({ ...p, px: ax.toPx(p.x), py: ay.toPx(p.y),
      far: Math.hypot((p.x - mx) / sx, (p.y - my) / sy) }));
    const named = new Set(mode === "player"
      ? [...pts].sort((a, b) => b.far - a.far).slice(0, LABELS).map(p => p.id).concat(team ? pts.filter(p => p.team === team).map(p => p.id) : [])
      : []);
    return { ax, ay, pts, mx: ax.toPx(mx), my: ay.toPx(my), meanX: mx, meanY: my, plotW, plotH, named };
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
  const loading = !skaters.data || !goalies.data || (mode === "team" && !teamsFile.data);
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
        <span><span style={label}>Highlight</span>
          <select value={team} onChange={e => onTeam(e.target.value)} style={input}>
            <option value="">No team</option>{teamList.map(x => <option key={x} value={x}>{x}</option>)}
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
              <line x1={g.mx} x2={g.mx} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.textMuted} strokeDasharray="5 4" strokeWidth="1" />
              <line x1={PAD.left} x2={PAD.left + g.plotW} y1={g.my} y2={g.my} stroke={t.textMuted} strokeDasharray="5 4" strokeWidth="1" />
              <rect x={PAD.left} y={PAD.top} width={g.plotW} height={g.plotH} fill="none" stroke={t.cardBorder} />
              <text x={PAD.left + g.plotW} y={PAD.top - 8} fontSize="11" fontWeight="800" fill={t.textFaint} textAnchor="end">better ↗</text>

              <text x={PAD.left + g.plotW / 2} y={height - 12} fontSize="12.5" fontWeight="800" fill={t.textSecondary} textAnchor="middle">{axisName(X, "→")}</text>
              <text transform={`translate(14,${PAD.top + g.plotH / 2}) rotate(-90)`} fontSize="12.5" fontWeight="800" fill={t.textSecondary} textAnchor="middle">{axisName(Y, "↑")}</text>

              {mode === "team" ? g.pts.map(p => {
                const s = width < 600 ? 22 : 30, dim = team && p.team !== team;
                return (
                  <g key={p.id} opacity={dim ? 0.3 : 1}>
                    {(hover === p.id || team === p.team) && <circle cx={p.px} cy={p.py} r={s / 2 + 4} fill="none" stroke={t.accent} strokeWidth="2" />}
                    <image href={logoUrl(p.team)} x={p.px - s / 2} y={p.py - s / 2} width={s} height={s} />
                  </g>
                );
              }) : (
                <>
                  {g.pts.map(p => {
                    const dim = team && p.team !== team;
                    return <circle key={p.id} cx={p.px} cy={p.py} r={hover === p.id ? 7 : dim ? 3.5 : 5}
                      fill={p.color || t.textFaint} fillOpacity={dim ? 0.25 : 0.95} stroke={t.cardBg} strokeWidth={dim ? 0.5 : 1.2} />;
                  })}
                  {g.pts.filter(p => g.named.has(p.id)).map(p => {
                    const left = p.px > PAD.left + g.plotW - 120;
                    return <text key={`n${p.id}`} x={p.px + (left ? -9 : 9)} y={p.py + 4} fontSize="11" fontWeight="700" fill={t.text}
                      textAnchor={left ? "end" : "start"} stroke={t.cardBg} strokeWidth="3" paintOrder="stroke" style={{ pointerEvents: "none" }}>
                      {p.label.split(" ").slice(-1)[0]}</text>;
                  })}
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
        {g ? `${g.pts.length} ${mode === "team" ? "teams" : kind} · dashed lines are the average of those shown (${fmt(X, g.meanX)}, ${fmt(Y, g.meanY)})` : ""}
        {[X, Y].some(c => c?.invert) ? " · a reversed axis runs high to low, so up and right are always better" : ""}
        {basis === "full" ? ` · /${L}: counting stats × ${L} ÷ games played` : ""}
        {mode === "team" ? " · team values: counting stats summed over each team's players (a traded player counts for his latest team), rates and ratings weighted by minutes (skaters) or shots (goalies); team results are this season's" : ""}
      </div>
    </div>
  );
}
