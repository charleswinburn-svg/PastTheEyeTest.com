import { useMemo, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { NUM_FONT } from "../baseball/SharedComponents.jsx";
import { Segmented } from "./PlayerCard.jsx";
import { spectrumRgb, inkOn } from "./nhlColors.js";
import { fixed } from "./rows.js";
import { flagUrl, logoUrl } from "./nhlData.js";

// ═══════════════════════════════════════════════════════════
// LINE TOOL
// Every forward line and defence pair at 5-on-5, and every power play and penalty kill unit,
// with what happened while they were on the ice together. Numbers are from the unit's own
// team's side (for a penalty kill unit, "for" is its shorthanded attack).
// Data: team_{season}.json → teams[team].lines (nhl/team_site.py).
// ═══════════════════════════════════════════════════════════

const KINDS = [["f", "Forward lines"], ["d", "D pairs"], ["pp", "Power play"], ["pk", "Penalty kill"]];
const DEFAULT_MIN = { f: 20, d: 30, pp: 5, pk: 5 };
const POS = { C: "C", L: "LW", R: "RW", D: "D", G: "G" };
const share = (a, b) => (a + b > 0 ? (a / (a + b)) * 100 : null);

// [header, value from a row, decimals, help, colour direction: 1 higher is better, -1 lower, 0 none]
const COLUMNS = kind => [
  ["TOI", r => r.toi, 1, "Minutes on the ice together.", 0],
  ["GF", r => r.gf, 0, "Goals for while together.", 1],
  ["GA", r => r.ga, 0, "Goals against while together.", -1],
  ["GF%", r => share(r.gf, r.ga), 1, "Share of the goals scored while together.", kind === "pp" || kind === "pk" ? 0 : 1],
  ["xGF", r => r.xgf, 2, "Expected goals for while together.", 1],
  ["xGA", r => r.xga, 2, "Expected goals against while together.", -1],
  ["xGF%", r => share(r.xgf, r.xga), 1, "Share of the expected goals while together.", kind === "pp" || kind === "pk" ? 0 : 1],
  ["xGF/60", r => (r.toi > 0 ? (r.xgf / r.toi) * 60 : null), 2, "Expected goals for per 60 minutes together.", 1],
  ["xGA/60", r => (r.toi > 0 ? (r.xga / r.toi) * 60 : null), 2, "Expected goals against per 60 minutes together.", -1],
];

export default function LinesTool({ data, team }) {
  const { theme: t, isDark } = useTheme();
  const [kind, setKind] = useState("f");
  const [minByKind, setMinByKind] = useState(DEFAULT_MIN);
  const [colored, setColored] = useState(true);
  const [sort, setSort] = useState({ col: "TOI", dir: -1 });
  const minMin = minByKind[kind];
  const players = data?.players || {};
  const cols = COLUMNS(kind);

  const rows = useMemo(() => {
    const out = [];
    for (const [abbr, td] of Object.entries(data?.teams || {})) {
      if (team && abbr !== team) continue;
      for (const [ids, toi, gf, ga, xgf, xga] of td.lines?.[kind] || []) out.push({ team: abbr, ids, toi, gf, ga, xgf, xga });
    }
    return out;
  }, [data, team, kind]);
  const maxToi = useMemo(() => Math.max(10, ...rows.map(r => r.toi || 0)), [rows]);

  const shown = useMemo(() => {
    const c = cols.find(x => x[0] === sort.col) || cols[0];
    const list = rows.filter(r => (r.toi || 0) >= minMin);
    list.sort((a, b) => {
      const x = c[1](a), y = c[1](b);
      if (x == null) return 1;
      if (y == null) return -1;
      return (x - y) * sort.dir;
    });
    return list;
  }, [rows, minMin, sort, cols]);

  // percentile of each coloured cell among the units shown
  const rank = useMemo(() => {
    if (!colored) return null;
    const out = {};
    for (const [head, fn, , , dir] of cols) {
      if (!dir) continue;
      const vals = shown.map(fn).filter(v => v != null).sort((a, b) => a - b);
      if (vals.length < 5) continue;
      const m = new Map();
      vals.forEach((v, i) => { if (!m.has(v)) m.set(v, i); });
      out[head] = { m, n: vals.length - 1, dir };
    }
    return out;
  }, [colored, shown, cols]);
  const pctOf = (head, v) => {
    const r = rank?.[head];
    if (!r || v == null) return null;
    const p = r.n ? (r.m.get(v) / r.n) * 100 : 50;
    return r.dir < 0 ? 100 - p : p;
  };

  const label = { fontSize: 10, fontWeight: 700, color: t.textFaint, letterSpacing: "0.06em", textTransform: "uppercase", marginRight: 6 };
  const th = { padding: "8px 8px", fontSize: 10.5, fontWeight: 800, color: t.textMuted, borderBottom: `2px solid ${t.tableHeaderBorder}`,
               whiteSpace: "nowrap", cursor: "pointer", userSelect: "none", position: "sticky", top: 0, background: t.tableHeaderBg, zIndex: 2,
               textAlign: "right", letterSpacing: "0.03em" };
  const td = { padding: "6px 8px", fontSize: 12.5, borderBottom: `1px solid ${t.tableBorder}`, whiteSpace: "nowrap", textAlign: "right" };
  const click = col => setSort(s => (s.col === col ? { col, dir: -s.dir } : { col, dir: -1 }));
  const arrow = col => (sort.col === col ? (sort.dir < 0 ? " ▾" : " ▴") : "");

  return (
    <div style={{ fontFamily: NUM_FONT }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 18px", marginBottom: 14 }}>
        <Segmented t={t} value={kind} onChange={setKind} options={KINDS} />
        <span style={{ display: "inline-flex", alignItems: "center" }}><span style={label}>Min. minutes</span>
          <input type="range" min={0} max={Math.min(300, Math.ceil(maxToi))} value={Math.min(minMin, Math.ceil(maxToi))}
            onChange={e => setMinByKind(m => ({ ...m, [kind]: +e.target.value }))} style={{ width: 120, accentColor: t.accent }} />
          <b style={{ marginLeft: 8, fontSize: 12, color: t.text, minWidth: 22 }}>{minMin}</b></span>
        <span><span style={label}>Color</span>
          <Segmented t={t} value={colored ? "on" : "off"} onChange={x => setColored(x === "on")} options={[["on", "On"], ["off", "Off"]]} /></span>
      </div>

      <div style={{ overflow: "auto", maxHeight: "74vh", borderRadius: 8, border: `1px solid ${t.tableBorder}` }}>
        <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", background: t.tableRowA }}>
          <thead><tr>
            <th style={{ ...th, cursor: "default", width: 30 }}>#</th>
            {!team && <th style={{ ...th, cursor: "default", textAlign: "left" }}>Team</th>}
            <th style={{ ...th, cursor: "default", textAlign: "left" }}>Players</th>
            {cols.map(([head, , , tip]) => <th key={head} title={tip} style={th} onClick={() => click(head)}>{head}{arrow(head)}</th>)}
          </tr></thead>
          <tbody>{shown.map((r, i) => {
            const bg = i % 2 ? t.tableRowB : t.tableRowA;
            return (
              <tr key={r.team + r.ids.join("-")} style={{ background: bg }}>
                <td style={{ ...td, color: t.textFaint }}>{i + 1}</td>
                {!team && <td style={{ ...td, textAlign: "left", color: t.textMuted }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <img src={logoUrl(r.team)} alt="" loading="lazy" style={{ width: 16, height: 16, objectFit: "contain" }} onError={e => { e.currentTarget.style.display = "none"; }} />{r.team}
                  </span></td>}
                <td style={{ ...td, textAlign: "left", fontWeight: 700, color: t.text }}>
                  <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "2px 12px" }}>
                    {r.ids.map(id => {
                      const p = players[String(id)];
                      return (
                        <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                          {p?.flag && <img src={flagUrl(p.flag)} alt="" loading="lazy" style={{ height: 10, borderRadius: 1.5, border: `1px solid ${t.tableBorder}` }}
                            onError={e => { e.currentTarget.style.display = "none"; }} />}
                          {p?.n || id}
                          <span style={{ fontSize: 10, color: t.textFaint, fontWeight: 700 }}>{POS[p?.pos] || p?.pos}</span>
                        </span>
                      );
                    })}
                  </span>
                </td>
                {cols.map(([head, fn, dec]) => {
                  const v = fn(r), p = pctOf(head, v);
                  const rgb = p == null ? null : spectrumRgb(p, isDark);
                  return (
                    <td key={head} style={{ ...td, fontWeight: 600, color: rgb ? inkOn(rgb) : v == null ? t.textFaintest : t.textSecondary,
                                            background: rgb ? `rgb(${rgb.join(",")})` : undefined, boxShadow: rgb ? `inset 0 0 0 1px ${bg}` : undefined }}>
                      {v == null ? "–" : fixed(v, dec) + (head.endsWith("%") ? "%" : "")}
                    </td>
                  );
                })}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: t.textFaint, marginTop: 8, lineHeight: 1.6 }}>
        {shown.length} {KINDS.find(x => x[0] === kind)[1].toLowerCase()}
        {kind === "pk" ? " · for a penalty kill unit, GF and xGF are its shorthanded chances" : ""}
        {colored ? " · color shows where each number ranks among the units listed" : ""}
      </div>
    </div>
  );
}
