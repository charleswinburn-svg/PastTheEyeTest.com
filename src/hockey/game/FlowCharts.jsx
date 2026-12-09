import { fmt1, niceMax, forTheme, SectionTitle } from "./ui.jsx";
import { hexLuminance } from "../../baseball/SharedComponents.jsx";

// ═══════════════════════════════════════════════════════════
// GAME FLOW: one team's expected goals against its goals through the game (model.js hockeyFlow), as an expected
// linescore and the game flow (cumulative expected against actual). The data keeps a generic shape: plays (shots) in
// innings (periods), each with runs (goals) and xr (expected goals).
// Only the card's own team is drawn. Every chart gets: D (the flow), A (the team: { side, abbr, color }), width,
// height, t (theme), k (card sizes: head, title, and z, how much to scale the rest), L (labels).
// Expected = solid / filled; actual = dashed / hollow / outlined.
// ═══════════════════════════════════════════════════════════


const padOf = z => ({ l: Math.round(40 * z), r: 22, t: Math.round(40 * z), b: Math.round(26 * z) });

function Head({ A, D, title, t, k, note, summary = true }) {
  return (
    <div style={{ position: "absolute", left: 14, right: 16, top: Math.round(10 * (k.z || 1)), display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, pointerEvents: "none" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <SectionTitle t={t} acc={A.color} size={k.title || 15}>{title}</SectionTitle>
      </div>
      {summary && <div style={{ fontSize: k.head + 1, fontWeight: 800, color: t.text, whiteSpace: "nowrap" }}>
        <svg width="22" height="8" style={{ marginRight: 6 }}><line x1="0" x2="22" y1="4" y2="4" stroke={A.color} strokeWidth="3.2" /></svg>
        <span style={{ color: A.color }}>{fmt1(D.exp[A.side])} expected</span>
        <svg width="22" height="8" style={{ margin: "0 6px 0 14px" }}><line x1="0" x2="22" y1="4" y2="4" stroke={A.act} strokeWidth="2.2" strokeDasharray="5 3" /></svg>
        {D.final[A.side]} actual
      </div>}
    </div>
  );
}

const Shell = ({ width, height, children }) => <div style={{ position: "relative", width, height }}>{children}</div>;

// this team's plays only, renumbered 1..n, and its innings
function teamView(D, A) {
  const plays = D.plays.filter(p => p.side === A.side).map((p, j) => ({ ...p, j: j + 1 }));
  let act = 0, exp = 0;
  const series = [{ j: 0, act: 0, exp: 0 }, ...plays.map(p => { act += p.runs; exp += p.xr; return { j: p.j, act, exp, inning: p.inning }; })];
  const innings = D.innings.map(r => ({ inning: r.inning, v: r[A.side] }));
  const starts = [];
  plays.forEach((p, q) => { if (!q || p.inning !== plays[q - 1].inning) starts.push({ j: p.j - 1, inning: p.inning }); });
  return { plays, series, innings, starts, n: plays.length, exp: D.exp[A.side], act: D.final[A.side] };
}
const playX = (V, width, P) => j => P.l + (j / Math.max(1, V.n)) * (width - P.l - P.r);
function InningAxis({ V, x, y0, top, t, fs }) {
  return V.starts.map((s, q) => {
    const nxt = V.starts[q + 1]?.j ?? V.n;
    return (
      <g key={s.inning}>
        {q > 0 && <line x1={x(s.j)} x2={x(s.j)} y1={top} y2={y0} stroke={t.divider} />}
        <text x={(x(s.j) + x(nxt)) / 2} y={y0 + fs + 6} textAnchor="middle" fontSize={fs} fontWeight="700" fill={t.textMuted}>{s.inning}</text>
      </g>
    );
  });
}
function YTicks({ max, min = 0, y, t, right, step, fmt = v => v, P, fs }) {
  const st = step || ((max - min) <= 4 ? 1 : (max - min) <= 10 ? 2 : 4);
  const ticks = [];
  for (let v = Math.ceil(min / st) * st; v <= max + 1e-9; v += st) ticks.push(v);
  return ticks.map(v => (
    <g key={v}>
      <line x1={P.l} x2={right} y1={y(v)} y2={y(v)} stroke={v ? t.divider : t.textFaint} strokeOpacity={v ? 0.6 : 1} />
      <text x={P.l - 8} y={y(v) + fs * 0.35} textAnchor="end" fontSize={fs} fontWeight="700" fill={t.textMuted}>{fmt(v)}</text>
    </g>
  ));
}
const stepPath = pts => pts.map(([x, y], j) => (j ? `H${x}V${y}` : `M${x},${y}`)).join("");
const linePath = pts => "M" + pts.map(p => p.join(",")).join(" L");

// Game flow: cumulative expected goals (solid) and goals (dashed steps)
function Race({ D, A, L, width, height, t, k }) {
  const z = k.z || 1, P = padOf(z), fs = Math.round(10 * z * 10) / 10;
  const V = teamView(D, A), x = playX(V, width, P), max = niceMax(Math.max(V.exp, V.act));
  const H = height - P.t - P.b, y = v => P.t + (1 - v / max) * H;
  const exp = V.series.map(s => [x(s.j), y(s.exp)]);
  return (
    <Shell width={width} height={height}>
      <Head A={A} D={D} title={L?.race || "Game Flow"} t={t} k={k} summary={false} />
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <YTicks max={max} y={y} t={t} right={width - P.r} P={P} fs={fs} />
        <InningAxis V={V} x={x} y0={P.t + H} top={P.t} t={t} fs={fs} />
        <path d={`${linePath(exp)} L${x(V.n)},${y(0)} L${x(0)},${y(0)} Z`} fill={A.color} opacity="0.14" />
        <path d={linePath(exp)} fill="none" stroke={A.color} strokeWidth={2.8 * Math.sqrt(z)} strokeLinejoin="round" />
        <path d={stepPath(V.series.map(s => [x(s.j), y(s.act)]))} fill="none" stroke={A.act} strokeWidth={1.8 * Math.sqrt(z)} strokeDasharray="5 3" />
      </svg>
    </Shell>
  );
}

// Expected linescore: goals, expected goals and the difference for every period
function Linescore({ D, A, L, width, height, t, k }) {
  const V = teamView(D, A), cols = V.innings.length;
  const maxE = Math.max(1, ...V.innings.filter(r => r.v).map(r => r.v.exp));
  const shade = v => `${A.color}${Math.round(24 + 200 * Math.min(1, v / maxE)).toString(16).padStart(2, "0")}`;
  const z = (k.z || 1) * (cols > 6 ? 0.85 : 1), f = v => Math.round(v * z * 10) / 10;      // long playoff overtimes: a little smaller
  const cell = { textAlign: "center", padding: `${Math.round(6 * z)}px 0`, fontWeight: 800, borderRadius: 6 };
  const sgn1 = v => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}`;
  const row = (label, f, style = {}) => [
    <div key={label} style={{ ...cell, textAlign: "left", color: t.textMuted, fontSize: f(11) }}>{label}</div>,
    ...V.innings.map(r => { const c = f(r); return <div key={label + r.inning} style={{ ...cell, ...style, ...(c.bg ? { background: c.bg } : {}) }}>{c.v}</div>; }),
  ];
  return (
    <Shell width={width} height={height}>
      <Head A={A} D={D} title="Expected Linescore" note=" " t={t} k={k} />
      <div style={{ position: "absolute", left: 16, right: 16, top: Math.round(40 * z), bottom: 10, display: "flex", alignItems: "center" }}>
        <div style={{ width: "100%", display: "grid", gridTemplateColumns: `${Math.round(112 * z)}px repeat(${cols}, 1fr) ${Math.round(84 * z)}px`, gap: 3, fontSize: f(13) }}>
          <div />{V.innings.map(r => <div key={r.inning} style={{ ...cell, color: t.textMuted, fontSize: f(10.5) }}>{r.inning}</div>)}
          <div style={{ ...cell, color: t.textMuted, fontSize: f(10.5) }}>TOTAL</div>
          {row(L?.act || "Goals", r => ({ v: r.v ? r.v.act : "–" }), { fontSize: f(16), color: t.text })}
          <div style={{ ...cell, fontSize: f(18) }}>{V.act}</div>
          {row(L?.exp || "Expected goals", r => ({ v: r.v ? fmt1(r.v.exp) : "–", bg: r.v ? shade(r.v.exp) : null }), { color: t.text })}
          <div style={{ ...cell, fontSize: f(18), color: A.color }}>{fmt1(V.exp)}</div>
          {row("Difference", r => ({ v: r.v ? sgn1(r.v.act - r.v.exp) : "–" }), { color: t.textSecondary, fontSize: f(11.5) })}
          <div style={{ ...cell, fontSize: f(13), color: t.textSecondary }}>{sgn1(V.act - V.exp)}</div>
        </div>
      </div>
    </Shell>
  );
}

// the card's game flow: the expected linescore on top, the game flow chart under it (one team only)
export default function GameFlowPanel({ A, t, width, linescoreH = 150, raceH = 200, ...props }) {
  const color = forTheme(A.color, t);
  const textLum = t.id === "dark" ? 0.9 : 0.05;
  const act = Math.abs(hexLuminance(color) - textLum) < 0.35 ? "#ff8a3d" : t.text;   // goals stand apart from the team colour
  const AA = { ...A, color, act };
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <Linescore {...props} A={AA} t={t} width={width} height={linescoreH} />
      <div style={{ borderTop: `1px solid ${t.divider}` }} />
      <Race {...props} A={AA} t={t} width={width} height={raceH} />
    </div>
  );
}
