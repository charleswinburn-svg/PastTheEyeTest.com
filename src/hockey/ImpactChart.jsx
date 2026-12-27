import { useId, useMemo, useRef, useState } from "react";
import { TIERS, TIER_COLORS } from "./nhlColors.js";
import { MEASURES, fixed, niceTicks } from "./rows.js";
import { seasonLabel, seasonShort, seasonGames } from "./nhlData.js";

// ═══════════════════════════════════════════════════════════
// IMPACT BY SEASON
// One player's WAR (or GAR, GAA) each season, drawn over the tiers his position ranked in
// that season. A tier's lower edge in a season is the lowest value that made it, so the
// edges move from season to season; they are drawn as smooth curves, not a block per season.
//
// Full season (`perSeason`), skaters: his value per 1,200 minutes of ice time (`rate.minutes`),
// over tier lines ranked on that same rate (`rateCuts`). Seasons under `rate.floor` minutes are
// left off: too few to scale.
// Goalies have no minutes in the data, so theirs stays on games: his value is scaled by L / his
// games played, and each tier line by L / the games the average team had played that season, where
// L is that season's length (82, or 84 from 2026-27). Seasons under MIN_GP games are left off.
//
// Shapes are SVG; every piece of text is HTML laid over it, so the numbers stay in the
// site's number font on screen and in the saved PNG (html2canvas draws an <svg> as a
// picture, where web fonts are not available).
// ═══════════════════════════════════════════════════════════

const PAD = { left: 46, right: 14, top: 12, bottom: 24 };
const COL = { war: 2, gar: 3, gaa: 4 }, TIER_COL = { tier_war: 5, tier_gar: 6, tier_gaa: 7 }, GP_COL = 8, MIN_COL = 9;
const MIN_GP = 10;

// Monotone cubic segments through the points (never overshoots a value).
function segments(pts) {
  const n = pts.length;
  if (n < 2) return [];
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); m.push((pts[i + 1][1] - pts[i][1]) / dx[i]); }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) {
    t.push(m[i - 1] * m[i] <= 0 ? 0
      : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
  }
  t.push(m[n - 2]);
  return dx.map((d, i) => ({
    p0: pts[i], p1: pts[i + 1],
    c1: [pts[i][0] + d / 3, pts[i][1] + t[i] * d / 3],
    c2: [pts[i + 1][0] - d / 3, pts[i + 1][1] - t[i + 1] * d / 3],
  }));
}
const f = v => v.toFixed(1);
const forward = segs => segs.map(s => `C${f(s.c1[0])},${f(s.c1[1])} ${f(s.c2[0])},${f(s.c2[1])} ${f(s.p1[0])},${f(s.p1[1])}`).join(" ");
const backward = segs => [...segs].reverse().map(s => `C${f(s.c2[0])},${f(s.c2[1])} ${f(s.c1[0])},${f(s.c1[1])} ${f(s.p0[0])},${f(s.p0[1])}`).join(" ");
const linePath = pts => (pts.length < 2 ? "" : `M${f(pts[0][0])},${f(pts[0][1])} ${forward(segments(pts))}`);
function bandPath(upper, lower) {
  const u = segments(upper), l = segments(lower);
  return `M${f(upper[0][0])},${f(upper[0][1])} ${forward(u)} L${f(lower[lower.length - 1][0])},${f(lower[lower.length - 1][1])} ${backward(l)} Z`;
}

export default function ImpactChart({ rows, cuts, rateCuts, rate, games, perSeason, pos, seasons, inProgress, measure, width, height = 300, big, t }) {
  const fs = big ? { tick: 12, point: 15, legend: 14, note: 12, sw: 14 } : { tick: 10, point: 12, legend: 11, note: 10, sw: 12 };
  const boxRef = useRef(null);
  const clipId = "nhl-impact-" + useId().replace(/[^a-zA-Z0-9]/g, "");   // two charts can be on the page while saving
  const [hover, setHover] = useState(null);
  const M = MEASURES.find(x => x.id === measure) || MEASURES[0];

  const g = useMemo(() => {
    const tiers = TIERS[pos] || [];
    const edges = tiers.slice(0, -1);                           // tiers that have a lower edge
    const banded = pos === "G" ? tiers : edges;                 // tiers drawn as a colored band
    const byMin = !!(perSeason && rate && rateCuts);             // skaters: per 1,200 minutes
    const scaled = !!(perSeason && (byMin || games));            // older history files have no games played
    const cutAt = (y, n) => {
      const c = (byMin ? rateCuts : cuts)?.[M.id]?.[y]?.[n];
      return c == null || !scaled || byMin ? c : games[y] ? c * seasonGames(y) / games[y] : null;
    };
    const all = (rows || []).map(r => {
      const raw = r[COL[M.col]], gp = r[GP_COL] ?? null, min = r[MIN_COL] ?? null;
      const value = !scaled || raw == null ? raw
        : byMin ? (min >= rate.floor ? raw * rate.minutes / min : null)
        : gp >= MIN_GP ? raw * seasonGames(r[0]) / gp : null;
      // per 1,200 minutes, the tier is the band his rate falls in, not where his total ranked
      const tier = byMin && value != null ? edges.find(n => value >= cutAt(r[0], n)) || tiers[tiers.length - 1] : r[TIER_COL[M.tier]];
      return { season: r[0], team: r[1], raw, gp, min, value, tier };
    }).filter(d => d.raw != null && seasons.includes(d.season));
    const mine = all.filter(d => d.value != null);
    const few = Object.fromEntries(all.filter(d => d.value == null).map(d => [d.season, d]));
    const cut = seasons.map(y => edges.map(n => cutAt(y, n)));
    const flat = cut.flat().filter(v => v != null);
    const mineVals = mine.map(d => d.value);
    if (!flat.length && !mineVals.length) return null;
    const cmin = flat.length ? Math.min(...flat) : Math.min(...mineVals), cmax = flat.length ? Math.max(...flat) : Math.max(...mineVals);
    const span = (cmax - cmin) || 1;
    let lo = Math.min(...mineVals, cmin - 0.45 * span) - 0.08 * span;
    let hi = Math.max(...mineVals, cmax + 0.6 * span);
    hi += 0.14 * (hi - lo);

    const plotW = width - PAD.left - PAD.right, plotH = height - PAD.top - PAD.bottom;
    const bw = plotW / seasons.length;
    const x = i => PAD.left + (i + 0.5) * bw;
    const y = v => PAD.top + (hi - v) / (hi - lo) * plotH;
    const xL = PAD.left, xR = PAD.left + plotW;
    const across = vals => [[xL, y(vals[0])], ...vals.map((v, i) => [x(i), y(v)]), [xR, y(vals[vals.length - 1])]];

    // lower edge of each tier per season, never above the tier before it
    const edgeVals = edges.map((_, j) => seasons.map((_, i) => cut[i][j]));
    for (let j = 0; j < edgeVals.length; j++) {
      for (let i = 0; i < seasons.length; i++) {
        let v = edgeVals[j][i];
        if (v == null) v = j ? edgeVals[j - 1][i] : lo;
        if (j) v = Math.min(v, edgeVals[j - 1][i]);
        edgeVals[j][i] = Math.max(lo, Math.min(hi, v));
      }
    }
    const top = seasons.map(() => hi), bottom = seasons.map(() => lo);
    const bands = banded.map((name, j) => ({
      name, color: TIER_COLORS[pos]?.[name] || "#888",
      d: bandPath(across(j ? edgeVals[j - 1] : top), across(j < edgeVals.length ? edgeVals[j] : bottom)),
    }));
    const pts = mine.map(d => ({ ...d, i: seasons.indexOf(d.season), x: x(seasons.indexOf(d.season)), y: y(d.value) }));
    return { tiers, banded, bands, pts, few, scaled, byMin, line: linePath(pts.map(p => [p.x, p.y])), x, y, bw, lo, hi, plotH,
             ticks: niceTicks(lo, hi), zeroY: lo < 0 && hi > 0 ? y(0) : null };
  }, [rows, cuts, rateCuts, rate, games, perSeason, pos, seasons, M, width, height]);

  const per = g?.byMin ? rate.minutes.toLocaleString("en-US") : null;           // "1,200"
  const amount = d => (g.byMin ? `${Math.round(d.min ?? 0).toLocaleString("en-US")} min` : `${d.gp ?? "?"} GP`);
  if (!g) return <div style={{ color: t.textFaint, fontSize: 12, padding: "12px 0" }}>No seasons to show.</div>;

  const onMove = e => {
    const r = boxRef.current.getBoundingClientRect();
    const px = (e.clientX - r.left) * (width / r.width);        // the card may be scaled to fit a phone
    const i = Math.max(0, Math.min(seasons.length - 1, Math.floor((px - PAD.left) / g.bw)));
    setHover(i);
  };
  const hp = hover == null ? null : g.pts.find(p => p.i === hover);
  const hf = hover == null ? null : g.few[seasons[hover]];
  const halo = `0 0 3px ${t.cardBg}, 0 0 3px ${t.cardBg}, 0 0 2px ${t.cardBg}`;
  const txt = { position: "absolute", fontSize: fs.tick, fontWeight: 700, color: t.textMuted, lineHeight: 1, whiteSpace: "nowrap" };

  return (
    <div>
      {/* legend: one swatch per tier, best first */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", marginBottom: 10, fontSize: fs.legend, fontWeight: 600, color: t.textSecondary }}>
        {g.tiers.map(name => {
          const c = TIER_COLORS[pos]?.[name];
          return (
            <span key={name} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span style={{ width: fs.sw, height: fs.sw, borderRadius: 3, background: c || "transparent",
                             border: c ? "none" : `1.5px dashed ${t.textFaint}`, boxSizing: "border-box" }} />
              {name}
            </span>
          );
        })}
      </div>

      <div ref={boxRef} style={{ position: "relative", width, height, touchAction: "pan-y" }}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0, display: "block" }}>
          <defs>
            <clipPath id={clipId}><rect x={PAD.left} y={PAD.top} width={width - PAD.left - PAD.right} height={g.plotH} rx="6" /></clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            <rect x={PAD.left} y={PAD.top} width={width - PAD.left - PAD.right} height={g.plotH} fill={t.inputBg} />
            {g.bands.map(b => <path key={b.name} d={b.d} fill={b.color} stroke={t.cardBg} strokeWidth="1.5" />)}
            {g.zeroY != null && <line x1={PAD.left} x2={width - PAD.right} y1={g.zeroY} y2={g.zeroY} stroke={t.cardBg} strokeOpacity="0.55" strokeDasharray="4 4" />}
            {hover != null && <line x1={g.x(hover)} x2={g.x(hover)} y1={PAD.top} y2={PAD.top + g.plotH} stroke={t.text} strokeOpacity="0.55" strokeWidth="1" />}
          </g>
          {g.line && <path d={g.line} fill="none" stroke={t.cardBg} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />}
          {g.line && <path d={g.line} fill="none" stroke={t.text} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
          {g.pts.map(p => <circle key={p.season} cx={p.x} cy={p.y} r={hover === p.i ? 7 : 5.5} fill={t.text} stroke={t.cardBg} strokeWidth="2.5" />)}
        </svg>

        {/* axis text and point labels, as HTML */}
        {g.ticks.ticks.map(v => (
          <div key={v} style={{ ...txt, left: 0, width: PAD.left - 8, textAlign: "right", top: g.y(v) - fs.tick / 2 }}>{fixed(v, g.ticks.decimals)}</div>
        ))}
        {seasons.map((s, i) => (
          <div key={s} style={{ ...txt, left: g.x(i), top: height - PAD.bottom + 8, transform: "translateX(-50%)",
                                color: hover === i ? t.text : t.textMuted }}>
            {seasonShort(s)}{s === inProgress ? "*" : ""}
          </div>
        ))}
        {g.pts.map(p => (
          <div key={p.season} style={{ ...txt, left: p.x, top: Math.max(2, p.y - fs.point - 13), transform: "translateX(-50%)", fontSize: fs.point,
                                       fontWeight: 800, color: t.text, textShadow: halo }}>
            {fixed(p.value, 1)}
          </div>
        ))}

        {hover != null && (
          <div data-html2canvas-ignore="" style={{
            position: "absolute", top: PAD.top + 6, pointerEvents: "none", zIndex: 5,
            ...(g.x(hover) > width / 2 ? { right: width - g.x(hover) + 12 } : { left: g.x(hover) + 12 }),
            background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 8, padding: "8px 10px",
            boxShadow: `0 6px 18px ${t.shadow}`, fontSize: fs.tick + 1, lineHeight: 1.5, color: t.textSecondary, whiteSpace: "nowrap" }}>
            <div style={{ fontWeight: 800, color: t.text }}>{seasonLabel(seasons[hover])}{seasons[hover] === inProgress ? " (in progress)" : ""}</div>
            {hp ? (
              <>
                <div>{hp.team} · {M.id}{g.byMin ? ` per ${per} min` : g.scaled ? `/${seasonGames(hp.season)}` : ""} <b style={{ color: t.text }}>{fixed(hp.value, 2)}</b></div>
                {g.scaled && <div>{M.id} <b style={{ color: t.text }}>{fixed(hp.raw, 2)}</b> in {amount(hp)}</div>}
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: TIER_COLORS[pos]?.[hp.tier] || "transparent",
                                 border: TIER_COLORS[pos]?.[hp.tier] ? "none" : `1px dashed ${t.textFaint}` }} />
                  {hp.tier}
                </div>
              </>
            ) : hf ? (
              <div style={{ color: t.textFaint }}>{hf.team} · {M.id} {fixed(hf.raw, 2)} in {amount(hf)}<br />{g.byMin ? `Under ${rate.floor} minutes, not scaled to ${per}` : `Under ${MIN_GP} games, not scaled to ${seasonGames(hf.season)}`}</div>
            ) : <div style={{ color: t.textFaint }}>Did not play</div>}
          </div>
        )}
      </div>
      {inProgress != null && seasons.includes(inProgress) && (
        <div style={{ fontSize: fs.note, color: t.textFaint, marginTop: 6 }}>* {seasonLabel(inProgress)} is in progress, so {g.scaled
          ? `its per-${g.byMin ? `${per}-minute` : seasonGames(inProgress)} pace is from a small sample.` : "its totals and tier lines are still small."}</div>
      )}
      {g.scaled && (
        <div style={{ fontSize: fs.note, color: t.textFaint, marginTop: 4 }}>
          {g.byMin
            ? `Full season = ${per} minutes of ice time: his total × ${per} ÷ his minutes, all situations; tier lines rank skaters on the same rate. Under ${rate.floor} minutes left off.`
            : `Full season = 82 games (84 from 2026-27): his total × that ÷ his games; tier lines × that ÷ team games. Under ${MIN_GP} GP left off.`}
        </div>
      )}
    </div>
  );
}
