import { useEffect, useMemo, useState } from "react";
import { useTheme } from "./ThemeContext.jsx";
// binColor / textOnBin removed — Plus cells use plusCellStyle instead
import { PITCH_COLORS, PITCH_NAMES } from "./mlbApi.js";
import { exportRowsAsCsv } from "./SharedComponents.jsx";
import { cell as scaleCell, diffPct } from "../ui/colorScale.js";
import { useRookies, RookieToggle } from "../ui/Rookies.jsx";

// ═══════════════════════════════════════════════════════════════════════════
// PITCH MODELING LEADERBOARD
// One table per metric (Stuff+, Loc+, Tun+, Pitch+), columns = Overall +
// each common pitch type. Data lives on the pitch-plus-api server — endpoint
// is GET /leaderboard?season=<year> and returns:
//   {
//     season: 2026,
//     pitchers: [{
//       player_id, overall: { stuff, loc, tun, pitch, n },
//       by_pitch_type: { FF: { stuff, loc, tun, pitch, n }, SL: {...}, ... }
//     }, ...]
//   }
// Names + teams come from baseball_data_<year>.json via the `pitchers` prop.
// ═══════════════════════════════════════════════════════════════════════════

const PITCH_PLUS_API = "https://api.pasttheeyetest.com";

const METRICS = [
  { id: "stuff", label: "Stuff+", key: "stuff" },
  { id: "loc",   label: "Loc+",   key: "loc"   },
  { id: "tun",   label: "Tun+",   key: "tun"   },
  { id: "pitch", label: "Pitch+", key: "pitch" },
];

// Display order for pitch-type columns. Anything outside this list is dropped
// from the table to keep it scannable. Exotic types (FO/CS/SC/KN) follow
// their scoring proxies so they appear near their movement family.
const PITCH_COLS = ["FF", "SI", "FC", "SL", "ST", "SV", "CU", "KC", "CS", "CH", "SC", "FS", "FO", "KN"];

// Plus-scale cell color relative to each column's own mean and stdev (computed from loaded data).
// On the site-wide scale (src/ui/colorScale.js): fire = above the column mean, ice = below.
const plusCellStyle = (v, mean, stdev, theme) => {
  if (v == null || !isFinite(v) || !stdev) return {};
  const z = Math.max(-1, Math.min(1, (v - mean) / (2 * stdev)));   // ±1 at ±2σ from column mean
  if (Math.abs(z) < 0.05) return {};
  const isDark = theme?.id !== "light";
  const c = scaleCell(diffPct(z), isDark, theme?.cardBg, isDark ? 0.3 : 0.4, 0.95);
  return c ? { background: c.bg, color: c.ink } : {};
};

export default function PitchModelingLeaderboard({ season, pitchers }) {
  const { theme: t } = useTheme();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [metric, setMetric] = useState("stuff");
  const [sortCol, setSortCol] = useState("Overall");
  const [sortDir, setSortDir] = useState("desc");
  const [search, setSearch] = useState("");
  const rookies = useRookies("/rookies_mlb.json", season);

  useEffect(() => {
    let cancelled = false;
    setData(null); setErr(null);
    fetch(`${PITCH_PLUS_API}/leaderboard?season=${season}`)
      .then(r => {
        if (!r.ok) throw new Error(`/leaderboard ${r.status}`);
        return r.json();
      })
      .then(j => { if (!cancelled) setData(j); })
      .catch(e => { if (!cancelled) setErr(e.message || String(e)); });
    return () => { cancelled = true; };
  }, [season]);

  // Build a player_id → {name, team} lookup from the existing pitchers list.
  const idLookup = useMemo(() => {
    const m = new Map();
    for (const p of pitchers || []) {
      if (p.player_id != null) m.set(Number(p.player_id), { name: p.displayName || p.name, team: p.team });
    }
    return m;
  }, [pitchers]);

  // Rows for the current metric
  const rows = useMemo(() => {
    if (!data?.pitchers) return [];
    const out = [];
    for (const p of data.pitchers) {
      const info = idLookup.get(Number(p.player_id)) || { name: `#${p.player_id}`, team: "" };
      const overall = p.overall?.[metric] ?? null;
      const types = {};
      for (const pt of PITCH_COLS) {
        types[pt] = p.by_pitch_type?.[pt]?.[metric] ?? null;
      }
      if (overall == null && PITCH_COLS.every(pt => types[pt] == null)) continue;
      out.push({
        player_id: p.player_id,
        name: info.name,
        team: info.team || "—",
        n: p.overall?.n ?? null,
        overall,
        types,
      });
    }
    return out;
  }, [data, metric, idLookup]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let arr = q
      ? rows.filter(r => (r.name || "").toLowerCase().includes(q) || (r.team || "").toLowerCase().includes(q))
      : rows.slice();
    if (rookies.on) arr = arr.filter(r => rookies.keep(r.player_id));
    const cmp = (a, b) => {
      let av, bv;
      if (sortCol === "name") { av = a.name; bv = b.name; }
      else if (sortCol === "team") { av = a.team; bv = b.team; }
      else if (sortCol === "n") { av = a.n; bv = b.n; }
      else if (sortCol === "Overall") { av = a.overall; bv = b.overall; }
      else { av = a.types[sortCol]; bv = b.types[sortCol]; }
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string") return sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      return sortDir === "asc" ? av - bv : bv - av;
    };
    arr.sort(cmp);
    return arr;
  }, [rows, rookies, sortCol, sortDir, search]);

  // Compute mean + stdev per column from actual data so coloring is relative to each pitch type.
  const colStats = useMemo(() => {
    const calc = (vals) => {
      if (vals.length < 2) return { mean: 100, stdev: null };
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const stdev = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1));
      return { mean, stdev };
    };
    const result = { Overall: calc(rows.map(r => r.overall).filter(v => v != null)) };
    for (const pt of PITCH_COLS) {
      result[pt] = calc(rows.map(r => r.types[pt]).filter(v => v != null));
    }
    return result;
  }, [rows]);

  const toggle = (col) => {
    if (sortCol === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortCol(col); setSortDir("desc"); }
  };

  // Export the current metric's table (filters + sort as displayed).
  const exportCsv = () => {
    const header = ["Pitcher", "Tm", "N", "Overall", ...PITCH_COLS];
    const body = filtered.map(r => [
      r.name, r.team === "—" ? "" : r.team, r.n ?? "",
      r.overall == null ? "" : Math.round(r.overall),
      ...PITCH_COLS.map(pt => (r.types[pt] == null ? "" : Math.round(r.types[pt]))),
    ]);
    exportRowsAsCsv([header, ...body], `pitch_modeling_${metric}_${season}${rookies.on ? "_rookies" : ""}.csv`);
  };

  const thS = {
    padding: "8px 6px", textAlign: "center", cursor: "pointer", fontSize: 10,
    fontWeight: 700, color: t.textMuted, borderBottom: `2px solid ${t.tableHeaderBorder}`,
    whiteSpace: "nowrap", userSelect: "none", position: "sticky", top: 0,
    background: t.tableHeaderBg, zIndex: 2,
  };
  const tdS = {
    padding: "4px 5px", textAlign: "center", fontSize: 10,
    borderBottom: `1px solid ${t.tableBorder}`, whiteSpace: "nowrap",
  };

  const currentMetricLabel = METRICS.find(m => m.id === metric)?.label || metric;

  return (
    <div>
      {/* Metric sub-tabs */}
      <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 12, flexWrap: "wrap" }}>
        {METRICS.map(m => (
          <button
            key={m.id}
            onClick={() => setMetric(m.id)}
            style={{
              padding: "7px 16px", fontSize: 12, fontWeight: metric === m.id ? 700 : 600,
              letterSpacing: "0.04em",
              color: metric === m.id ? "#fff" : t.textSecondary,
              background: metric === m.id ? t.accent : t.inputBg,
              border: `1px solid ${metric === m.id ? t.accent : t.inputBorder}`,
              borderRadius: 6, cursor: "pointer", fontFamily: "inherit",
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <input
          type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search pitcher or team…"
          style={{
            flex: "1 1 200px", maxWidth: 300, padding: "7px 12px",
            background: t.inputBg, border: `1px solid ${t.inputBorder}`, borderRadius: 6,
            color: t.text, fontSize: 12, outline: "none", fontFamily: "inherit",
          }}
        />
        <RookieToggle rookies={rookies} season={season} />
        <button
          onClick={exportCsv}
          title="Download this metric's leaderboard as a CSV"
          style={{
            padding: "7px 12px", fontSize: 11, fontWeight: 600, background: t.inputBg,
            color: t.textMuted, border: `1px solid ${t.inputBorder}`, borderRadius: 6,
            cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
          }}
        >⬇ CSV</button>
      </div>

      {err && (
        <div style={{ color: t.textMuted, padding: 24, textAlign: "center", fontSize: 12 }}>
          {err}. Deploy the /leaderboard endpoint on pitch-plus-api (see server.py snippet).
        </div>
      )}
      {!err && !data && (
        <div style={{ color: t.textMuted, padding: 24, textAlign: "center", fontSize: 12 }}>
          Loading {currentMetricLabel} leaderboard…
        </div>
      )}
      {!err && data && (
        <div style={{ overflowX: "auto", borderRadius: 8, border: `1px solid ${t.cardBorder}`, maxHeight: "72vh", overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", background: t.tableRowA }}>
            <thead>
              <tr>
                <th onClick={() => toggle("name")} style={{ ...thS, textAlign: "left", paddingLeft: 10 }}>
                  Pitcher {sortCol === "name" ? (sortDir === "desc" ? "▾" : "▴") : ""}
                </th>
                <th onClick={() => toggle("team")} style={thS}>Tm</th>
                <th onClick={() => toggle("n")}    style={thS}>N</th>
                <th onClick={() => toggle("Overall")} style={thS}>
                  Overall {sortCol === "Overall" ? (sortDir === "desc" ? "▾" : "▴") : ""}
                </th>
                {PITCH_COLS.map(pt => (
                  <th key={pt} onClick={() => toggle(pt)} style={{ ...thS, color: PITCH_COLORS[pt] || t.textMuted }}>
                    {pt} {sortCol === pt ? (sortDir === "desc" ? "▾" : "▴") : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => {
                const cell = (key, v) => {
                  if (v == null) return <td key={key} style={{ ...tdS, color: t.textFaintest }}>—</td>;
                  const { mean, stdev } = (key === "overall" ? colStats.Overall : colStats[key]) || {};
                  const cs = plusCellStyle(v, mean ?? 100, stdev, t);
                  return (
                    <td key={key} style={{ ...tdS, ...cs, fontWeight: 600 }}>
                      {Math.round(v)}
                    </td>
                  );
                };
                const nameCell = {
                  ...tdS, textAlign: "left", paddingLeft: 10, fontWeight: 600,
                  color: t.textSecondary, position: "sticky", left: 0,
                  background: i % 2 === 0 ? t.tableRowA : t.tableRowB, zIndex: 1,
                };
                return (
                  <tr key={r.player_id} style={{ background: i % 2 === 0 ? t.tableRowA : t.tableRowB }}>
                    <td style={nameCell}>{r.name}</td>
                    <td style={{ ...tdS, color: t.textMuted }}>{r.team}</td>
                    <td style={{ ...tdS, color: t.textMuted }}>{r.n ?? "—"}</td>
                    {cell("overall", r.overall)}
                    {PITCH_COLS.map(pt => cell(pt, r.types[pt]))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontSize: 10, color: t.textFaint, marginTop: 6 }}>
        {filtered.length} {rookies.on ? "rookie pitchers" : "pitchers"} · {currentMetricLabel} · 100 = MLB average · color scale = ±2σ of this metric
      </div>
    </div>
  );
}
