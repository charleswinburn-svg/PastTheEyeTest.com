import { useMemo, useRef, useState, useEffect } from "react";
import { useTheme } from "../../baseball/ThemeContext.jsx";
import { NUM_FONT, SearchableSelect, saveCardAsPng } from "../../baseball/SharedComponents.jsx";
import FitToWidth from "../../FitToWidth.jsx";
import { seasonSelectStyle, seasonOptionStyle, searchStyle, searchPanelProps } from "../../nav/toolbarStyles.js";
import { CardHeader, Segmented, imagesSettled, rasterizeSvgImages } from "../PlayerCard.jsx";
import { POSITION_NAME } from "../rows.js";
import { seasonLabel, logoUrl, headshotUrl, headshotFallback, NHL_TEAM_PRIMARY } from "../nhlData.js";
import { spectrum, luminance } from "../nhlColors.js";
import { fontSizes, dateText } from "../gamescore/common.jsx";
import OnOffPanel, { axisOf } from "./OnOffPanel.jsx";
import {
  METRICS, METRIC, GROUPS, DEFAULT_METRICS, MAX_PANELS, MAX_PLAYERS, fmt, fmtDiff,
  useOnOffSeasons, useFiles, rosterOf, teamFilesFor, timelineOf, seriesOf, totalsOf, minMinutes, playedFor,
} from "./metrics.js";

// ═══════════════════════════════════════════════════════════
// ON/OFF (/nhl/onoff): up to three skaters, how their teams did at 5v5 with each of them on the ice (solid) and
// without him (dashed), game by game over one season or several: cumulative, or over a rolling window of games or
// days the reader sets. Up to six panels, picked from the metrics in metrics.js, then a table of every panel's
// totals. Built on public/nhl/game_cards/onoff/ (nhl_live/onoff.py).
// ═══════════════════════════════════════════════════════════

const SIZES = {
  wide:   { width: 1320, pad: 28, name: 39, sub: 17, img: 104, flag: 22, section: 14, foot: 12, panelH: 250, gap: 26, cell: 14 },
  narrow: { width: 640, pad: 18, name: 30, sub: 14, img: 80, flag: 18, section: 12, foot: 10, panelH: 220, gap: 16, cell: 11.5 },
};
const COLORS = { dark: ["#fb923c", "#c4b5fd", "#5eead4"], light: ["#ea580c", "#7c3aed", "#0d9488"] };
const posName = p => POSITION_NAME[p] || p || "";

export default function OnOff({ query, setQuery, wide, mobile, toolbarSlot }) {
  const { theme: t, isDark } = useTheme();
  const seasons = useOnOffSeasons();
  const latest = seasons?.length ? seasons[seasons.length - 1] : null;
  const valid = v => (seasons?.includes(+v) ? +v : null);
  let to = valid(query.to) ?? latest, from = valid(query.from) ?? to;
  if (from != null && to != null && from > to) [from, to] = [to, from];
  const range = useMemo(() => (seasons || []).filter(s => s >= from && s <= to), [seasons, from, to]);
  const indexes = useFiles(range.map(s => `${s}_index.json`));
  const roster = useMemo(() => (indexes.data ? rosterOf(indexes.data, range) : null), [indexes.data, range]);
  // the players asked for, or else the skater with the most 5v5 minutes. Players compared share a team: the first
  // one's (his latest in the seasons asked for), and only that team's games count for any of them.
  const ids = useMemo(() => {
    if (!roster) return [];
    const asked = [...new Set(String(query.ids || "").split(",").filter(x => roster[x]))];
    if (!asked.length) {
      const top = Object.values(roster).sort((a, b) => b.toi - a.toi)[0];
      return top ? [String(top.id)] : [];
    }
    const team = roster[asked[0]].team;
    return [asked[0], ...asked.slice(1).filter(x => playedFor(roster[x], team, range))].slice(0, MAX_PLAYERS);
  }, [roster, query.ids, range]);
  const who = useMemo(() => ids.map(id => roster[id]), [ids, roster]);
  const team = who.length > 1 ? who[0].team : null;
  const files = useFiles([...new Set(who.flatMap(w => teamFilesFor(w, range, team)))]);
  const timelines = useMemo(() => (files.data ? who.map(w => timelineOf(w, range, files.data, team)) : null), [files.data, who, range, team]);
  const metrics = useMemo(() => {
    const m = String(query.m || "").split(",").filter(x => METRIC[x]);
    return (m.length ? [...new Set(m)].slice(0, MAX_PANELS) : DEFAULT_METRICS).map(x => METRIC[x]);
  }, [query.m]);
  const n = /^\d+$/.test(query.w || "") ? Math.min(200, Math.max(2, +query.w)) : null;
  const win = useMemo(() => (n ? { n, unit: query.u === "d" ? "d" : "g" } : null), [n, query.u]);

  const options = useMemo(() => (roster ? Object.values(roster).sort((a, b) => b.toi - a.toi).map(p => ({
    value: String(p.id), label: p.name, sublabel: `${p.team} · ${p.pos}`, image: headshotUrl(p.id, p.team, p.last), logo: logoUrl(p.team), p,
  })) : []), [roster]);
  const setIds = list => setQuery({ ids: list.length ? list.join(",") : null });

  const seasonSelect = (value, key, label) => (
    <select value={value ?? ""} onChange={e => setQuery({ [key]: e.target.value })} style={seasonSelectStyle(t)} aria-label={label}>
      {[...(seasons || [])].reverse().map(s => <option key={s} value={s} style={seasonOptionStyle(t)}>{seasonLabel(s)}</option>)}
    </select>
  );
  const toolbar = toolbarSlot(
    seasons?.length > 0 && (
      <>
        <span style={{ fontSize: 11, color: t.textFaint, fontWeight: 600 }}>From</span>{seasonSelect(from, "from", "From season")}
        <span style={{ fontSize: 11, color: t.textFaint, fontWeight: 600 }}>to</span>{seasonSelect(to, "to", "To season")}
      </>
    )
  );

  const note = text => <div style={{ color: t.textFaint, padding: 60, textAlign: "center", fontSize: 14 }}>{text}</div>;
  let body;
  if (seasons == null) body = note("Loading…");
  else if (!seasons.length) body = note("On/off starts once the season's first game cards are up.");
  else if (indexes.error || files.error) body = note(`Could not load the on/off data (${indexes.error || files.error}).`);
  else if (!roster || !timelines) body = note("Loading…");
  else if (!who.length) body = note("No skaters in these seasons yet.");
  else {
    body = (
      <>
        <Controls t={t} isDark={isDark} mobile={mobile} who={who} options={options} setIds={setIds}
          teammates={options.filter(o => playedFor(o.p, who[0].team, range))} metrics={metrics} win={win}
          setMetrics={list => setQuery({ m: list.join(",") === DEFAULT_METRICS.join(",") ? null : list.join(",") })}
          setWin={w => setQuery({ w: w ? w.n : null, u: w && w.unit === "d" ? "d" : null })} />
        <OnOffCard who={who} timelines={timelines} range={range} metrics={metrics} win={win} wide={wide} t={t} isDark={isDark} />
      </>
    );
  }
  return (
    <div style={{ display: "grid", gap: 12, fontFamily: NUM_FONT }}>
      {toolbar}
      {body}
    </div>
  );
}

// ── the controls above the card: players, the window and the panels ──
function Controls({ t, isDark, mobile, who, options, teammates, setIds, metrics, setMetrics, win, setWin }) {
  const [adding, setAdding] = useState(false);
  const ids = who.map(w => String(w.id));
  const label = { fontSize: 11, fontWeight: 700, color: t.textFaint, letterSpacing: "0.06em", textTransform: "uppercase" };
  const small = { padding: "5px 10px", fontSize: 12, fontWeight: 600, fontFamily: "inherit", background: t.inputBg, color: t.text,
                  border: `1px solid ${t.inputBorder}`, borderRadius: 6 };
  const [nText, setNText] = useState(win ? String(win.n) : "20");
  useEffect(() => { if (win) setNText(String(win.n)); }, [win]);
  const commitN = (txt, unit) => { const v = parseInt(txt, 10); if (v >= 2) setWin({ n: Math.min(200, v), unit }); };
  const colors = COLORS[isDark ? "dark" : "light"];
  const toggle = id => {
    const on = metrics.map(m => m.id);
    const next = on.includes(id) ? on.filter(x => x !== id) : on.length < MAX_PANELS ? [...on, id] : on;
    if (next.length) setMetrics(METRICS.filter(m => next.includes(m.id)).map(m => m.id));
  };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span style={label}>Players</span>
        {ids.map((id, k) => (
          <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: colors[k] }} />
            <SearchableSelect value={id} options={(k ? teammates : options).filter(o => o.value === id || !ids.includes(o.value))}
              onChange={v => setIds(ids.map(x => (x === id ? String(v) : x)))} placeholder="Search player…"
              {...searchPanelProps(mobile)} style={searchStyle(t, mobile)} />
            {ids.length > 1 && <button type="button" aria-label={`Remove ${who[k].name}`} onClick={() => setIds(ids.filter(x => x !== id))}
              style={{ ...small, padding: "4px 8px", cursor: "pointer", color: t.textMuted }}>×</button>}
          </span>
        ))}
        {ids.length < MAX_PLAYERS && (adding ? (
          <SearchableSelect value="" options={teammates.filter(o => !ids.includes(o.value))} placeholder={`Add a ${who[0].team} player…`}
            onChange={v => { setAdding(false); setIds([...ids, String(v)]); }} {...searchPanelProps(mobile)} style={searchStyle(t, mobile)} />
        ) : (
          <button type="button" onClick={() => setAdding(true)} style={{ ...small, cursor: "pointer", color: t.accent }}>+ Add player</button>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span style={label}>Window</span>
        <Segmented t={t} value={win ? "roll" : "cum"} options={[["cum", "Cumulative"], ["roll", "Rolling"]]}
          onChange={v => (v === "cum" ? setWin(null) : commitN(nText, win?.unit || "g"))} />
        {win && (
          <>
            <input type="number" min={2} max={200} value={nText} aria-label="Window length"
              onChange={e => setNText(e.target.value)} onBlur={() => commitN(nText, win.unit)}
              onKeyDown={e => { if (e.key === "Enter") commitN(nText, win.unit); }}
              style={{ ...small, width: 64 }} />
            <Segmented t={t} value={win.unit} options={[["g", "games"], ["d", "days"]]} onChange={u => commitN(nText, u)} />
          </>
        )}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 14px" }}>
        <span style={label}>Panels <span style={{ fontWeight: 600 }}>({metrics.length}/{MAX_PANELS})</span></span>
        {GROUPS.map(g => (
          <span key={g} style={{ display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: t.textMuted, marginRight: 2 }}>{g}</span>
            {METRICS.filter(m => m.group === g).map(m => {
              const on = metrics.some(x => x.id === m.id), full = !on && metrics.length >= MAX_PANELS;
              return (
                <button key={m.id} type="button" onClick={() => toggle(m.id)} disabled={full} title={m.name}
                  style={{ padding: "3px 9px", fontSize: 11.5, fontWeight: on ? 800 : 600, fontFamily: "inherit", borderRadius: 999,
                           border: `1px solid ${on ? t.accent : t.inputBorder}`, background: on ? `${t.accent}26` : "transparent",
                           color: on ? t.accent : full ? t.textFaint : t.textMuted, cursor: full ? "default" : "pointer" }}>{m.short}</button>
              );
            })}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── the card ──
function OnOffCard({ who, timelines, range, metrics, win, wide, t, isDark }) {
  const cardRef = useRef(null), captureRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [hover, setHover] = useState(null);
  const colors = COLORS[isDark ? "dark" : "light"];
  const axis = useMemo(() => axisOf(timelines), [timelines]);
  const series = useMemo(() => timelines.map(tl => seriesOf(tl, win, metrics)), [timelines, win, metrics]);
  const totals = useMemo(() => timelines.map(tl => totalsOf(tl)), [timelines]);
  const span = range.length > 1 ? `${seasonLabel(range[0])} to ${seasonLabel(range[range.length - 1])}` : seasonLabel(range[0]);
  const through = axis.dates[axis.dates.length - 1];
  const winText = win ? `Rolling ${win.n} ${win.unit === "d" ? "days" : "games"}` : "Cumulative";
  const lineFor = (k, id) => {
    const tl = timelines[k];
    return {
      color: colors[k],
      on: tl.map((g, j) => ({ i: axis.index.get(g.date), v: series[k][j][id].on })),
      off: tl.map((g, j) => ({ i: axis.index.get(g.date), v: series[k][j][id].off })),
      missed: tl.filter(g => !g.played).map(g => axis.index.get(g.date)),
    };
  };
  const better = (m, d) => (d == null || Math.abs(d) < 1e-9 ? t.textMuted : (d > 0) === m.higher ? spectrum(88, isDark) : spectrum(12, isDark));

  const face = (isWide, ref) => {
    const k = isWide ? SIZES.wide : SIZES.narrow, fs = fontSizes(isWide);
    const inner = k.width - 2 * k.pad - 2;                     // less the card's 1px border a side
    const cols = isWide ? (metrics.length === 4 ? 2 : Math.min(3, metrics.length)) : Math.min(2, metrics.length);
    const panelW = Math.floor((inner - k.gap * (cols - 1)) / cols);
    const panelH = cols === 1 ? Math.round(k.panelH * 1.3) : k.panelH;
    const one = who.length === 1 ? who[0] : null;
    const subtitle = one ? [one.team, posName(one.pos), span, "5v5 on/off"].join(" · ") : null;
    const cell = { padding: `${Math.round(k.cell * 0.45)}px ${Math.round(k.cell * 0.7)}px`, textAlign: "right", whiteSpace: "nowrap" };
    return (
      <div ref={ref} style={{ width: k.width, background: t.cardBg, borderRadius: 12, border: `1px solid ${t.cardBorder}`, overflow: "hidden", boxShadow: `0 4px 24px ${t.shadow}` }}>
        {one ? <CardHeader name={one.name} team={one.team} subtitle={subtitle} playerId={one.id} season={one.last} k={k} />
             : <MultiHeader who={who} colors={colors} span={span} k={k} />}
        <div style={{ padding: `${k.pad - 6}px ${k.pad}px 4px`, color: t.text, display: "grid", rowGap: k.pad - 6 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "6px 18px", fontSize: fs.legend, fontWeight: 600, color: t.textSecondary }}>
            <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "4px 18px" }}>
              {who.map((w, j) => (
                <span key={w.id} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <span style={{ width: 22, borderTop: `3px solid ${colors[j]}` }} />{one ? "On ice" : `${w.name} on`}
                  <span style={{ width: 22, borderTop: `2px dashed ${colors[j]}`, marginLeft: 6 }} />off ice
                </span>
              ))}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7, color: t.textMuted }}>
                <span style={{ width: 4, height: 10, background: colors[0], opacity: 0.55 }} />team game he didn't play
              </span>
            </span>
            <span style={{ fontWeight: 800, color: t.text, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: k.section }}>5v5 · {winText}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: k.gap, rowGap: k.gap - 6 }}>
            {metrics.map(m => (
              <div key={m.id} style={{ width: panelW }}>
                <div style={{ fontSize: fs.legend + 1, fontWeight: 800, color: t.text, letterSpacing: "0.04em", textTransform: "uppercase", margin: "0 0 4px 4px" }}>{m.name}</div>
                <OnOffPanel metric={m} lines={who.map((_, j) => lineFor(j, m.id))} axis={axis} width={panelW} height={panelH}
                  fs={fontSizes(false)} t={t} hover={hover} setHover={setHover} panelKey={m.id} names={who.map(w => w.name)} />
              </div>
            ))}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", width: "100%", fontSize: k.cell, fontVariantNumeric: "tabular-nums" }}>
              <thead>
                <tr style={{ color: t.text }}>
                  <th style={{ ...cell, textAlign: "left", fontSize: k.section, letterSpacing: "0.06em", textTransform: "uppercase" }}>Totals · {span}</th>
                  {who.map((w, j) => (
                    <th key={w.id} colSpan={3} style={{ ...cell, textAlign: "center", borderBottom: `2px solid ${colors[j]}` }}>{w.name}</th>
                  ))}
                </tr>
                <tr style={{ color: t.textMuted, fontWeight: 700 }}>
                  <th style={{ ...cell, textAlign: "left" }} />
                  {who.map(w => ["On ice", "Off ice", "On − off"].map(h => <th key={w.id + h} style={{ ...cell, fontWeight: 700 }}>{h}</th>))}
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderTop: `1px solid ${t.cardBorder}`, color: t.textSecondary }}>
                  <td style={{ ...cell, textAlign: "left", fontWeight: 700 }}>5v5 minutes</td>
                  {totals.map((x, j) => [
                    <td key={`a${j}`} style={cell}>{Math.round(x.on[0] / 60).toLocaleString("en-US")}</td>,
                    <td key={`b${j}`} style={cell}>{Math.round(x.off[0] / 60).toLocaleString("en-US")}</td>,
                    <td key={`c${j}`} style={cell} />,
                  ])}
                </tr>
                {metrics.map(m => (
                  <tr key={m.id} style={{ borderTop: `1px solid ${t.cardBorder}` }}>
                    <td style={{ ...cell, textAlign: "left", fontWeight: 700, color: t.text }}>{m.name}</td>
                    {totals.map((x, j) => {
                      const on = m.value(x.on), off = m.value(x.off), d = on != null && off != null ? on - off : null;
                      return [
                        <td key={`a${j}`} style={{ ...cell, fontWeight: 800, color: t.text }}>{fmt(m, on)}</td>,
                        <td key={`b${j}`} style={{ ...cell, color: t.textSecondary }}>{fmt(m, off)}</td>,
                        <td key={`c${j}`} style={{ ...cell, fontWeight: 800, color: better(m, d) }}>{fmtDiff(m, d)}</td>,
                      ];
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div style={{ padding: `10px ${k.pad}px 14px`, display: "flex", justifyContent: "space-between", gap: 12, fontSize: k.foot, color: t.textFaint, fontWeight: 600 }}>
          <span>{span} | 5v5 | lines start at {minMinutes(win)} minutes | games through {dateText(through)}</span>
          <span style={{ fontStyle: "italic" }}>PastTheEyeTest</span>
        </div>
      </div>
    );
  };

  // the PNG is always the wide card, whatever the screen (drawn off-screen while it is saved on a phone)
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
      const names = who.map(w => w.name.split(" ").slice(-1)[0]).join("_vs_");
      try { await saveCardAsPng(ref, `${names}_On-Off_${span}.png`.replace(/\s+/g, "_")); } finally { restore(); }
    } finally { setSaving(false); }
  };
  const width = (wide ? SIZES.wide : SIZES.narrow).width;
  const btn = { padding: "6px 16px", fontSize: 11, fontWeight: 600, background: t.inputBg, color: t.textMuted,
                border: `1px solid ${t.inputBorder}`, borderRadius: 6, cursor: saving ? "wait" : "pointer", fontFamily: "inherit" };
  return (
    <div style={{ maxWidth: width, width: "100%", margin: "0 auto" }}>
      <FitToWidth designWidth={width}>{face(wide, cardRef)}</FitToWidth>
      {saving && !wide && (
        <div aria-hidden="true" style={{ position: "fixed", left: -20000, top: 0, width: SIZES.wide.width, pointerEvents: "none" }}>
          {face(true, captureRef)}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
        <button type="button" style={btn} onClick={save} disabled={saving}>{saving ? "Saving…" : "Save as PNG"}</button>
      </div>
    </div>
  );
}

// the header for two or three teammates: the team's color and logo, then each one's headshot, name and position,
// ringed in his line's color
function MultiHeader({ who, colors, span, k }) {
  const size = Math.round(k.img * 0.72), team = who[0].team;
  const bg = NHL_TEAM_PRIMARY[team] || "#1e293b", light = luminance(bg) > 0.179;
  const ink = light ? "#111111" : "#ffffff", sub = light ? "rgba(0,0,0,0.62)" : "rgba(255,255,255,0.74)";
  return (
    <div style={{ background: bg, padding: `${k.pad - 8}px ${k.pad}px`, display: "flex", alignItems: "center", gap: k.pad, color: ink }}>
      <img src={logoUrl(team, light ? "light" : "dark")} alt={team} style={{ width: k.img, height: k.img, objectFit: "contain", flexShrink: 0, filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.4))" }}
        onError={e => { e.currentTarget.style.display = "none"; }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: `10px ${k.pad}px`, flex: 1 }}>
        {who.map((w, j) => (
          <div key={w.id} style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Face id={w.id} team={w.team} season={w.last} size={size} ring={colors[j]} />
            <div>
              <div style={{ fontSize: Math.round(k.name * 0.62), fontWeight: 800, letterSpacing: "-0.01em" }}>{w.name}</div>
              <div style={{ fontSize: k.sub - 3, color: sub, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", marginTop: 3 }}>
                {posName(w.pos)}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ textAlign: "right", fontSize: k.sub, fontWeight: 700, fontStyle: "italic", textTransform: "uppercase", letterSpacing: "0.06em", color: sub }}>
        {team} · 5v5 on/off<br />{span}
      </div>
    </div>
  );
}

function Face({ id, team, season, size, ring }) {
  const first = headshotUrl(id, team, season);
  const [src, setSrc] = useState(first);
  useEffect(() => { setSrc(first); }, [first]);
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", border: `3px solid ${ring}`, background: "rgba(255,255,255,0.12)", flexShrink: 0, position: "relative" }}>
      {src && <img src={src} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        onError={() => setSrc(s => (s && s !== headshotFallback(id) ? headshotFallback(id) : null))} />}
    </div>
  );
}
