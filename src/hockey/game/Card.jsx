import { NUM_FONT, hexLuminance } from "../../baseball/SharedComponents.jsx";
import { pctHex, pctInk } from "../../ui/colorScale.js";
import GameFlowPanel from "./FlowCharts.jsx";
import { sgn, Avatar, initials, forTheme, HEAD_FONT, SectionTitle } from "./ui.jsx";

// ═══════════════════════════════════════════════════════════
// THE NHL GAME CARD, saved as one PNG and about ONE team: summary tiles, its expected-goals game flow (expected
// linescore + game flow), where its goals above replacement came from, and every player's goals above replacement in
// parts, split into forwards, defensemen and goalies. The other team appears only in the final score and the matchup.
// m = model.js nhlCardModel; t = theme; wide = desktop size (else phone size). What goes in it (unit, parts, colours,
// groups, tiles, team colours) is m.S (config.js NHL_CARD).
//
// Sized to be read at a glance where the PNG is shown small (an X timeline shows the 1600px card at about a third of
// its size): the player rows take whatever height the team column leaves them (within ROW_H), so they come out as
// big as the card allows.
// ═══════════════════════════════════════════════════════════

// desktop: about 1600 wide (the height follows the number of players)
export const cardWidth = wide => (wide ? 1600 : 680);

// wide: the team (tiles, linescore, game flow, team value) stacked on the left, the players on the right; phone: one
// column
// type sizes (px)
const TYPE = {
  wide: { kLabel: 13.5, kValue: 38, kSub: 14.5, title: 21, dHead: 13.5, dSum: 17, dVal: 14.5, dLabel: 12.5, name: 19, pos: 14, line: 14.5,
          val: 24, pill: 18, colHead: 12, gTitle: 22, gSum: 16, tick: 13.5, legHead: 12.5, legItem: 15, foot: 13, flowHead: 14, flowZ: 1.3 },
  phone: { kLabel: 11.5, kValue: 27, kSub: 12.5, title: 18, dHead: 12, dSum: 14.5, dVal: 12.5, dLabel: 11.5, name: 16, pos: 12, line: 12.5,
           val: 19, pill: 14.5, colHead: 10.5, gTitle: 18, gSum: 13.5, tick: 12, legHead: 11, legItem: 13.5, foot: 11.5, flowHead: 12, flowZ: 1.1 },
};
const ROW_H = [52, 76];                      // a player row's height, smallest to largest

const total = l => l.reduce((s, p) => s + (p.rar || 0), 0);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// the value scale of a group's part bars (each group has its own, with its own axis), symmetric around 0, in steps
// of 0.5 so the bars fill the row
function partScale(players, S) {
  let neg = 0, pos = 0;
  for (const p of players) {
    let a = 0, b = 0;
    for (const k of S.stack) { const v = p.parts[k] || 0; if (v > 0) b += v; else a += v; }
    neg = Math.min(neg, a); pos = Math.max(pos, b);
  }
  const big = Math.max(-neg, pos) * 1.06, step = big <= 2 ? 0.5 : 1;
  const hi = Math.max(0.5, Math.ceil(big / step) * step);
  return { lo: -hi, hi };
}

// a player row's columns, for a players column `cw` px wide
function rowSizes(cw, rowH, wide) {
  const av = Math.min(48, rowH - 10);
  const nameW = wide ? Math.round(clamp(cw * 0.3, 230, 330)) : 168;
  const valW = wide ? 118 : 76, pctW = wide ? 84 : 62;
  const barW = Math.max(0, cw - 60 - av - nameW - valW - pctW);
  const lead = 6 + av + 10 + nameW + 10 + valW + 10 + pctW + 10;     // where the bars start in a row
  return { rowH, av, barH: Math.round(rowH * 0.46), nameW, valW, pctW, barW, lead };
}

function Pct({ p, S, size = 11 }) {
  if (p.pct == null) return null;
  const bg = pctHex(p.pct, false);
  return <span title={`Better than ${Math.round(p.pct)}% of ${S.pctLabel(p.group)} games`}
    style={{ display: "inline-block", minWidth: Math.round(size * 3.3), textAlign: "center", padding: `${Math.round(size * 0.22)}px ${Math.round(size * 0.45)}px`,
             borderRadius: 999, background: bg, color: pctInk(p.pct, false) === "#ffffff" ? "#ffffff" : "#000000",
             fontSize: size, fontWeight: 900, lineHeight: 1.15, letterSpacing: "-0.01em", whiteSpace: "nowrap", boxSizing: "border-box" }}>
    {Math.round(p.pct)}%</span>;
}

// a player's parts as one stacked bar: gains right of 0, costs left; every part a solid colour
function PartBar({ p, S, lo, hi, width, height = 12, t }) {
  const X = v => (v - lo) / (hi - lo) * width;
  let pos = 0, neg = 0;
  const segs = [];
  for (const k of S.stack) {
    const v = p.parts[k] || 0;
    if (Math.abs(v) < 1e-9) continue;
    const left = v > 0 ? pos : neg + v;
    segs.push({ k, left, w: Math.abs(v) });
    if (v > 0) pos += v; else neg += v;
  }
  return (
    <svg width={width} height={height + 4} style={{ display: "block", overflow: "visible" }}>
      {segs.map(s => <rect key={s.k} x={X(s.left)} y={2} width={Math.max(0.6, X(s.left + s.w) - X(s.left))} height={height} fill={S.colors[s.k]} stroke={t.cardBg} strokeWidth="1" />)}
    </svg>
  );
}

// the part legend, filling the width: each family (its label and its colours) kept together, the families split into
// balanced lines and spread from edge to edge
function PartLegend({ S, t, T, width }) {
  return (
    <div style={{ display: "grid", gap: LEG_ROW_GAP, padding: "16px 10px 2px", borderTop: `1px solid ${t.divider}` }}>
      {legendRows(S, T, width).map((row, i) => (
        <div key={i} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: `${LEG_ROW_GAP}px ${LEG_GROUP_GAP}px` }}>
          {row.map(([fam, parts]) => (
            <span key={fam} style={{ display: "inline-flex", alignItems: "center", gap: LEG_ITEM_GAP, whiteSpace: "nowrap" }}>
              <span style={{ fontSize: T.legHead, fontWeight: 800, letterSpacing: "0.07em", color: t.textMuted, textTransform: "uppercase" }}>{fam}</span>
              {parts.map(k => (
                <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: T.legItem, fontWeight: 600, color: t.text }}>
                  <span style={{ width: T.legItem - 1, height: T.legItem - 1, background: S.colors[k], borderRadius: 4, flexShrink: 0 }} />{S.partName[k]}
                </span>
              ))}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
const LEG_ROW_GAP = 14, LEG_GROUP_GAP = 36, LEG_ITEM_GAP = 14;
// the families in lines: as few lines as fit the width (an estimate from the text lengths), cut where the space
// between families comes out most even (a lone family can't spread, so its leftover counts in full)
function legendRows(S, T, width) {
  const fw = ([fam, parts]) => fam.length * T.legHead * 0.7 +
    parts.reduce((s, k) => s + LEG_ITEM_GAP + T.legItem + 8 + S.partName[k].length * T.legItem * 0.5, 0);
  const F = S.families, w = F.map(fw);
  const rowW = (a, b) => w.slice(a, b).reduce((s, v) => s + v, 0) + (b - a - 1) * LEG_GROUP_GAP;
  let best = null;
  const go = (from, rows, cuts) => {                  // every way to cut the families into `rows` lines, in order
    if (rows === 1) {
      const c = [...cuts, F.length], lines = c.map((b, i) => rowW(i ? c[i - 1] : 0, b));
      const gaps = c.map((b, i) => (width - lines[i]) / Math.max(1, b - (i ? c[i - 1] : 0) - 1));
      const score = gaps.reduce((s, g) => s + g * g, 0);
      if (Math.max(...lines) <= width && (!best || score < best.score)) best = { score, c };
      return;
    }
    for (let b = from + 1; b <= F.length - rows + 1; b++) go(b, rows - 1, [...cuts, b]);
  };
  for (let n = 1; n <= F.length && !best; n++) go(0, n, []);
  const c = best ? best.c : F.map((_, i) => i + 1);
  return c.map((b, i) => F.slice(i ? c[i - 1] : 0, b));
}

// the team's value by part, as four small vertical bar charts (S.dist: offense, defense, penalties & context,
// goaltending) on one shared scale, each with a solid zero line
function Distribution({ S, totals, t, T, height, labelH }) {
  const DIST = S.dist, SHORT = S.short;
  const vals = DIST.flatMap(([, ks]) => ks.map(k => totals[k] || 0));
  const hi = Math.max(0.5, ...vals), lo = Math.min(0, ...vals);
  const headH = T.dSum + 12, room = T.dVal + 6;                   // the title line; space for a value above/below a bar
  const span = hi - lo, plotH = height - headH - labelH - 2 * room - 6;
  const y = v => room + (hi - v) / span * plotH;                   // px from the plot area's top
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr", gap: 12, height: height * 2 + 12 }}>
      {DIST.map(([name, ks]) => {
        const sum = ks.reduce((a, k) => a + (totals[k] || 0), 0);
        return (
          <div key={name} style={{ position: "relative", height, border: `1px solid ${t.divider}`, borderRadius: 10 }}>
            <div style={{ position: "absolute", left: 10, right: 10, top: 7, display: "flex", justifyContent: "space-between", alignItems: "baseline",
                          fontSize: T.dHead, fontWeight: 900, letterSpacing: "0.06em", color: t.textMuted }}>
              <span>{name.toUpperCase()}</span><span style={{ color: t.text, fontSize: T.dSum }}>{sgn(sum, 1)}</span>
            </div>
            <div style={{ position: "absolute", left: 10, right: 10, top: headH, height: plotH + 2 * room, display: "flex", gap: 8 }}>
              {ks.map(k => {
                const v = totals[k] || 0, top = Math.min(y(v), y(0)), h = Math.max(1.5, Math.abs(y(v) - y(0)));
                return (
                  <div key={k} style={{ flex: 1, position: "relative" }}>
                    <div style={{ position: "absolute", left: "16%", right: "16%", top, height: h, background: S.colors[k], borderRadius: 3 }} />
                    <div style={{ position: "absolute", left: -6, right: -6, top: v >= 0 ? top - room + 1 : top + h + 3, textAlign: "center", fontSize: T.dVal, fontWeight: 900, color: t.text }}>{sgn(v, 1)}</div>
                  </div>
                );
              })}
              <div style={{ position: "absolute", left: 0, right: 0, top: y(0) - 1.25, height: 2.5, background: t.text, borderRadius: 1 }} />
            </div>
            <div style={{ position: "absolute", left: 10, right: 10, bottom: 6, height: labelH - 4, display: "flex", alignItems: "flex-end", gap: 8 }}>
              {ks.map(k => <div key={k} style={{ flex: 1, textAlign: "center", fontSize: T.dLabel, fontWeight: 700, color: t.textSecondary, lineHeight: 1.15, overflow: "visible" }}>{SHORT[k]}</div>)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Row({ p, m, t, T, sc, R, star }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, height: R.rowH, borderRadius: 8, padding: "0 6px",
                  ...(star ? { background: `${m.acc}1f`, outline: `1.5px solid ${m.acc}80` } : {}) }}>
      <Avatar id={p.id} size={R.av} ring={m.acc} fallback={initials(p.full)} src={m.S.headshot?.(p, m)} />
      <div style={{ width: R.nameW, minWidth: 0, lineHeight: 1.2 }}>
        <div style={{ fontSize: T.name, fontWeight: star ? 900 : 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", letterSpacing: "-0.01em" }}>
          {p.full} <span style={{ fontSize: T.pos, color: t.textMuted, fontWeight: 700 }}>{m.S.posOf(p)}</span></div>
        <div style={{ fontSize: T.line, color: t.textSecondary, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>{p.line}</div>
      </div>
      <div style={{ width: R.valW, textAlign: "center", fontSize: T.val, fontWeight: 900, letterSpacing: "-0.01em" }}>{sgn(p.rar, m.S.playerDigits ?? 1)}</div>
      <div style={{ width: R.pctW, display: "flex", justifyContent: "center" }}><Pct p={p} S={m.S} size={T.pill} /></div>
      {R.barW > 0 && <PartBar p={p} S={m.S} lo={sc.lo} hi={sc.hi} width={R.barW} height={R.barH} t={t} />}
    </div>
  );
}

// one player group (forwards, defensemen, goalies): its header, column heads, rows and the bar axis
function Group({ list, title, m, t, T, R }) {
  const { S } = m;
  const sc = partScale(list, S);
  let st = sc.hi <= 2 ? 0.5 : sc.hi <= 4 ? 1 : 2;
  if (R.barW / ((sc.hi - sc.lo) / st) < T.tick * 3) st *= 2;                  // fewer ticks when they'd crowd
  const ticks = [0];
  for (let v = st; v <= sc.hi + 1e-9; v += st) ticks.push(Math.round(v * 10) / 10, -Math.round(v * 10) / 10);
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", borderBottom: `1.5px solid ${t.divider}`, paddingBottom: 6 }}>
        <span style={{ fontSize: T.gTitle, fontWeight: 800, fontFamily: HEAD_FONT, color: t.text }}>{title}</span>
        <span style={{ fontSize: T.gSum, fontWeight: 800, color: t.textSecondary }}>{sgn(total(list), 1)} {S.starUnit || S.unit} · {list.length} player{list.length === 1 ? "" : "s"}</span>
      </div>
      <div style={{ display: "flex", alignItems: "end", gap: 10, padding: "8px 6px 4px", fontSize: T.colHead, fontWeight: 800, color: t.textMuted, letterSpacing: "0.04em", lineHeight: 1.15 }}>
        <span style={{ width: R.av }} /><span style={{ width: R.nameW }}>PLAYER</span>
        <span style={{ width: R.valW, textAlign: "center" }}>{S.unitHead[0]}<br />{S.unitHead[1]}</span>
        <span style={{ width: R.pctW, textAlign: "center" }}>BETTER<br />THAN</span>
      </div>
      <div style={{ position: "relative" }}>
        {list.map(p => <Row key={p.id} p={p} m={m} t={t} T={T} sc={sc} R={R} star={m.star && p.id === m.star.id} />)}
        <div style={{ position: "absolute", top: 0, bottom: 0, left: R.lead + (0 - sc.lo) / (sc.hi - sc.lo) * R.barW - 1.25, width: 2.5, background: t.text, borderRadius: 1, pointerEvents: "none" }} />
      </div>
      <div style={{ position: "relative", height: T.tick + 8, marginLeft: R.lead, width: R.barW }}>
        {ticks.map(v => (
          <span key={v} style={{ position: "absolute", left: (v - sc.lo) / (sc.hi - sc.lo) * R.barW, transform: "translateX(-50%)", top: 3,
                                 fontSize: T.tick, fontWeight: 700, color: t.textMuted }}>{v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0"}</span>))}
      </div>
    </div>
  );
}
// a group's height without its rows (header, column heads, axis), for fitting the rows to the space
const groupChrome = T => T.gTitle * 1.3 + 8 + T.colHead * 2.3 + 12 + T.tick + 8;

// the header, in the same style as every other card on the site (baseball/SharedComponents PlayerHeader): the team's
// primary colour as it is, white or black text by its brightness, a big centred name with an italic uppercase line
// under it, the logo on the right. The score sits where the player cards have their headshot.
const mdy = d => { const [y, mo, da] = String(d || "").split("-"); return y && mo && da ? `${mo}/${da}/${y}` : String(d || ""); };
const TAG_BG = tag => (tag === "WIN" ? "#2fc79a" : tag === "LOSS" ? "#e66767" : "#c3cad6");
function Band({ m, wide }) {
  const { team, opp, G, side, tag, S } = m;
  const score = S.score(team), oscore = S.score(opp);
  const Z = wide ? { side: 104, name: 40, sub: 18, pad: "14px 28px 12px", gap: 20 } : { side: 84, name: 28, sub: 14.5, pad: "14px 18px 12px", gap: 14 };
  const bg = S.bandBg(team) || "#1e293b";
  const light = hexLuminance(bg) > 0.179;
  const text = light ? "#111111" : "#ffffff", sub = light ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.75)";
  const logo = S.logo(team);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: Z.pad, gap: Z.gap, background: bg, color: text, fontFamily: HEAD_FONT }}>
      <div style={{ width: Z.side, height: Z.side, flexShrink: 0,
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        {score != null ? <>
          <div style={{ fontSize: Math.round(Z.side * 0.34), fontWeight: 900, lineHeight: 1, letterSpacing: "-0.02em" }}>{score}–{oscore}</div>
          {tag && <span style={{ marginTop: 6, padding: "2px 10px", borderRadius: 999, fontSize: Math.round(Z.side * 0.13), fontWeight: 800, color: "#0f1626",
                                 background: (S.tagBg || TAG_BG)(tag) }}>{tag}</span>}
        </> : <span style={{ fontSize: 24, fontWeight: 900 }}>{team.abbr}</span>}
      </div>
      <div style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
        <div style={{ fontSize: Z.name, fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.1 }}>{team.name}</div>
        <div style={{ fontSize: Z.sub, color: sub, marginTop: Math.round(Z.sub * 0.5), letterSpacing: "0.05em", fontStyle: "italic", fontWeight: 600, textTransform: "uppercase" }}>
          {mdy(G.date)} · {side === "home" ? "vs" : "@"} {opp.teamName || opp.name}
        </div>
      </div>
      <div style={{ width: Z.side, height: Z.side, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {logo && <img src={logo} alt={team.abbr} style={{ width: Z.side, height: Z.side, objectFit: "contain", filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.4))" }}
                      onError={e => { e.target.style.display = "none"; }} />}
      </div>
    </div>
  );
}

export default function GameCard({ m: raw, t, wide }) {
  if (!raw) return null;
  const acc = forTheme(raw.acc, t);                          // the team colour, readable on this theme
  const S = raw.S;
  const m = { ...raw, S, acc, A: { ...raw.A, color: acc } };
  const L = wide ? "split" : "phone";
  const T = wide ? TYPE.wide : TYPE.phone;
  const W = cardWidth(wide), pad = wide ? 20 : 14, inner = W - 2 * pad, gap = wide ? 18 : 14;
  const tilePad = wide ? 16 : 14;
  const tile = { border: `1px solid ${t.cardBorder}`, borderRadius: 12, padding: tilePad, background: t.id === "dark" ? "#ffffff05" : "#00000003", boxSizing: "border-box" };
  const xr = m.D ? m.D.exp[m.side] : null;
  const kpis = S.kpis(m, xr);
  const groups = S.groups(m);
  const nPlayers = groups.reduce((s, [l]) => s + l.length, 0);

  // ── the column widths of this arrangement
  const side2 = L === "split";
  const teamW = side2 ? 620 : inner;                                   // the team column
  const playW = side2 ? inner - teamW - gap : inner;                   // the players tile
  const playCw = playW - 2 * tilePad - 2;

  // ── heights: the team column's own, and the player rows sized to match it
  const kpiTileH = T.kLabel * 1.25 * 2 + T.kValue * 1.15 + T.kSub * 1.3 + 2 * tilePad + 6;
  const kpiCols = 2;
  const kpiRows = Math.ceil((kpis.length + (m.star ? 1 : 0)) / kpiCols);
  const kpiH = kpiRows * kpiTileH + (kpiRows - 1) * 12;
  let lineH = wide ? 200 : 170, raceH = wide ? 240 : 220, distH = wide ? 175 : 170;
  const teamTileChrome = 2 * tilePad + T.title * 1.3 + 12 + 12;
  const flowH = () => lineH + raceH + 6;
  const teamH = () => teamTileChrome + 2 * distH;
  const leftBase = side2 ? kpiH + gap + flowH() + gap + teamH() : 0;
  const legendW = playW - 2 * tilePad - 2 - 20, legLines = legendRows(S, T, legendW).length;
  const legendH = legLines * T.legItem * 1.35 + (legLines - 1) * LEG_ROW_GAP + 16;
  const chrome = 2 * tilePad + 2 + T.title * 1.3 + 12 + legendH + 14;
  let rowH;
  if (side2) {
    const fixed = chrome + groups.reduce((s) => s + groupChrome(T), 0) + (groups.length - 1) * 16;
    rowH = clamp(Math.floor((leftBase - fixed) / Math.max(1, nPlayers)), ROW_H[0], ROW_H[1]);
    const extra = fixed + nPlayers * rowH - leftBase;          // the players run longer: the team charts grow to match
    if (extra > 0) { const r = Math.min(extra * 0.6, 380); raceH += r; distH += Math.min((extra - r) / 2, 90); }
  } else rowH = wide ? 56 : 58;
  const R = rowSizes(playCw, rowH, wide);

  // ── the pieces
  const kpiTiles = (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${wide ? kpiCols : 3}, 1fr)`, gap: wide ? 12 : 10 }}>
      {kpis.map(([l, v, s]) => (
        <div key={l} style={{ ...tile, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div style={{ fontSize: T.kLabel, fontWeight: 800, color: t.textMuted, letterSpacing: "0.05em", textTransform: "uppercase", lineHeight: 1.25, marginBottom: "auto" }}>{l}</div>
          <div style={{ fontSize: T.kValue, fontWeight: 900, lineHeight: 1.15, marginTop: 4, letterSpacing: "-0.01em" }}>{v}</div>
          <div style={{ fontSize: T.kSub, fontWeight: 600, color: t.textSecondary, lineHeight: 1.3 }}>{s}</div>
        </div>
      ))}
      {m.star && (
        <div style={{ ...tile, display: "flex", gap: 12, alignItems: "center", ...(wide && kpiCols === 2 && kpis.length % 2 === 0 ? { gridColumn: "1 / -1" } : {}) }}>
          <Avatar id={m.star.id} size={wide ? 64 : 50} ring={m.acc} fallback={initials(m.star.full)} src={S.headshot?.(m.star, m)} />
          <div style={{ minWidth: 0, lineHeight: 1.25 }}>
            <div style={{ fontSize: T.kLabel, fontWeight: 800, color: t.textMuted, letterSpacing: "0.05em" }}>PLAYER OF THE GAME</div>
            <div style={{ fontSize: T.name + 1, fontWeight: 900, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.star.full}</div>
            <div style={{ fontSize: T.kSub + 1, fontWeight: 800, color: t.text }}>{sgn(m.star.rar, S.playerDigits ?? 1)} {S.starUnit || S.unit}</div>
            {m.star.pct != null && <div style={{ fontSize: T.kSub - 1, fontWeight: 600, color: t.textSecondary }}>better than {Math.round(m.star.pct)}% of {S.pctLabel(m.star.group)} games</div>}
          </div>
        </div>
      )}
    </div>
  );
  const flowW = (side2 ? teamW : inner) - 2;
  const flowTile = (
    <div style={{ ...tile, padding: 0 }}>
      {m.D ? <GameFlowPanel D={m.D} A={m.A} L={S.flow} t={t} width={flowW} k={{ head: T.flowHead, title: T.title, z: T.flowZ }} linescoreH={lineH} raceH={raceH} />
        : <div style={{ padding: 16, fontSize: T.kSub, color: t.textMuted }}>{S.noFlow}</div>}
    </div>
  );
  const distW = (side2 ? teamW : inner) - 2 * tilePad;
  const panelW = (distW - 12) / 2;
  const labelH = Math.max(...S.dist.map(([, ks]) => (panelW - 20) / ks.length < T.dLabel * 6 ? 2 : 1)) * T.dLabel * 1.2 + 8;
  const teamTile = (
    <div style={tile}>
      <SectionTitle t={t} acc={m.acc} size={T.title}>{S.teamTitle}</SectionTitle>
      <div style={{ marginTop: 12 }}><Distribution S={S} totals={m.partTotals} t={t} T={T} height={distH} labelH={labelH} /></div>
    </div>
  );
  const groupEls = groups.map(([list, title]) => <Group key={title} list={list} title={title} m={m} t={t} T={T} R={R} />);
  const playersTile = (
    <div style={{ ...tile, display: "flex", flexDirection: "column" }}>
      <SectionTitle t={t} acc={m.acc} size={T.title}>Players</SectionTitle>
      <div style={{ display: "grid", gap: 16, marginTop: 12 }}>{groupEls}</div>
      <div style={{ marginTop: "auto", paddingTop: 14 }}><PartLegend S={S} t={t} T={T} width={legendW} /></div>
    </div>
  );
  const body = side2
    ? <div style={{ display: "flex", gap, alignItems: "stretch" }}>
        <div style={{ width: teamW, display: "flex", flexDirection: "column", justifyContent: "space-between", gap }}>{kpiTiles}{flowTile}{teamTile}</div>
        <div style={{ width: playW, display: "flex" }}>{playersTile}</div>
      </div>
    : <>{kpiTiles}{flowTile}{teamTile}{playersTile}</>;

  return (
    <div style={{ width: W, background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 14, overflow: "hidden", fontFamily: NUM_FONT, color: t.text,
                  boxShadow: `0 4px 24px ${t.shadow}`, boxSizing: "border-box" }}>
      <Band m={m} wide={wide} />
      <div style={{ padding: pad, display: "grid", gap }}>{body}</div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: wide ? `0 ${pad}px 12px` : `4px ${pad}px 12px`, fontSize: T.foot, color: t.textFaint, fontWeight: 600 }}>
        <span>{S.footer(m)[0]}</span>
        <span style={{ fontStyle: "italic" }}>{S.footer(m)[1]}</span>
      </div>
    </div>
  );
}
