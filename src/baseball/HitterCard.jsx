import BadgeRow from "../badges/BadgeRow.jsx";
import { useTheme } from "./ThemeContext.jsx";
import { useRef, useCallback, useMemo, useState, useEffect } from "react";
import { PercentileBoxRow, PlayerHeader, saveCardAsPng, useBio, buildBioSubtitle, useISwingNew, adjSpread, projShow, projViewDef, projLine, useProjView, ProjViewSelect, useProjPools } from "./SharedComponents.jsx";
import RollingChart from "./RollingChart.jsx";
import HitterDistributions from "./HitterDistributions.jsx";
import SimilarPlayers from "./SimilarPlayers.jsx";
import HitterBattedBallPanel from "./HitterBattedBallPanel.jsx";
import CountingStatsTable from "./CountingStatsTable.jsx";
import FitToWidth from "../FitToWidth.jsx";
import { useDateRangeStats, computeXrvDateRange, buildXrvPctileLookup, buildPctileLookup, interpolatePctile } from "./statsCompute.js";
import { mmddFromDate } from "./kde.js";
import { loadISwingGames, iswingForWindow } from "./iswingGames.js";

// Fixed display order for the xRV / 600 PA column (matches build_hitter_xrv.py).
const XRV_LABELS = [
  "xRV/600", "Contact Quality", "Whiff", "Decision",
  "Fastball", "Breaking", "Offspeed",
  "Inner", "Middle (vertical)", "Outer",
  "Upper", "Middle (horizontal)", "Lower",
  "Chase",
];

export default function HitterCard({ player, season, isAAA = false, dateFrom = "", dateTo = "", allHitters = [], xrvAll = null, xrvGames = null, xrvGamesLoading = false, onSelectPlayer = null }) {
  const { theme: t } = useTheme();
  const cardRef = useRef(null);
  const bio = useBio(player?.player_id);

  const { categories: rangeCategories, loading: rangeLoading } =
    useDateRangeStats(player, season, "hitter", dateFrom, dateTo, allHitters);

  const displayCategories = rangeCategories ?? player?.categories;
  const isDateRange = !!(dateFrom || dateTo);

  // Date-range xRV/600: aggregate the player's per-game sums over the window and
  // rank each metric against the full-season distribution (xrvAll). Falls back to
  // season values (player.xrv) when no range is active. Computed before the early
  // return so hook order stays stable.
  const xrvRange = useMemo(() => {
    if (!isDateRange || !Array.isArray(xrvGames)) return null;
    const r = computeXrvDateRange(xrvGames, dateFrom, dateTo);
    if (!r) return null;
    if (!r.values) return { pa: 0, metrics: null };
    const metrics = {};
    XRV_LABELS.forEach((label, i) => {
      const v = r.values[i];
      const pctile = interpolatePctile(buildXrvPctileLookup(xrvAll, label), v);
      metrics[label] = { value: v, display: `${v >= 0 ? "+" : ""}${v.toFixed(1)}`, pctile };
    });
    return { pa: r.pa, metrics };
  }, [isDateRange, xrvGames, xrvAll, dateFrom, dateTo]);

  // Date-range iSwing+ bubble: the season formula over the window's swings (per-game
  // file), ranked against the season iSwing+ distribution. Below the season's
  // 25-swing minimum the bubble keeps the season value.
  const [iswingGames, setIswingGames] = useState(null);
  const iswingNew = useISwingNew(season);
  useEffect(() => {
    if (!isDateRange || !player?.player_id || isAAA) { setIswingGames(null); return; }
    let cancelled = false;
    loadISwingGames(season).then(g => { if (!cancelled) setIswingGames(g || null); });
    return () => { cancelled = true; };
  }, [isDateRange, player?.player_id, season, isAAA]);

  const windowedIswing = useMemo(() => {
    if (!isDateRange || !iswingGames || !player?.player_id) return null;
    const w = iswingForWindow(iswingGames[String(player.player_id)], iswingGames.meta,
                              mmddFromDate(dateFrom) ?? 0, mmddFromDate(dateTo) ?? 9999);
    if (!w) return null;
    const pctile = interpolatePctile(buildPctileLookup(allHitters, "iSwing+"), w.value);
    return { value: Math.round(w.value), pctile, n: w.n };
  }, [isDateRange, iswingGames, player?.player_id, dateFrom, dateTo, allHitters]);

  // Projected seasons ("Show" picks the view — see PROJ_VIEWS): every projected
  // hitter's value per stat, for shading the change lines and for ranking the
  // views' change lines (see PROJ_VIEWS).
  const [projView, setProjView] = useProjView();
  const projPools = useProjPools(season);
  const projGroups = useMemo(() => {
    const out = {};
    for (const hh of allHitters || []) {
      for (const [label, cat] of Object.entries(hh.categories || {})) {
        if (cat?.last || cat?.parts) (out[label] ||= []).push(cat);
      }
    }
    for (const id in xrvAll || {}) {
      for (const [label, m] of Object.entries(xrvAll[id]?.metrics || {})) {
        if (m?.last || m?.parts) (out[`xrv:${label}`] ||= []).push(m);
      }
    }
    return out;
  }, [allHitters, xrvAll]);
  const deltaSpreads = useMemo(
    () => Object.fromEntries(Object.entries(projGroups).map(([k, v]) => [k, adjSpread(v, projView)])),
    [projGroups, projView]);

  const saveCard = useCallback(async () => {
    if (!player) return;
    const safeName = player.name.replace(/\s+/g, "_");
    await saveCardAsPng(cardRef, `${safeName}_hitter_${season}.png`);
  }, [player, season]);

  if (!player) {
    return (
      <div style={{ color: "#666", padding: 40, textAlign: "center" }}>
        Select a player
      </div>
    );
  }

  const cats = Object.entries(displayCategories || {})
    .filter(([k]) => !k.startsWith("_"))
    .map(([label, cat]) => (
      label === "iSwing+" && windowedIswing
        ? [label, { display: String(windowedIswing.value), pctile: windowedIswing.pctile }]
        : [label, cat]
    ));

  // xRV/600 PA metrics (season-precomputed, merged onto player.xrv by player_id).
  // Right column only renders when present, so the card stays single-column until
  // the hitter_xrv_{season}.json pipeline output exists.
  const xrv = player?.xrv;
  const hasXrv = !!(xrv && Object.keys(xrv).length > 0);
  // Column presence stays tied to season qualification (hasXrv). When a date range
  // is active we swap in range-computed metrics once the per-game file loads.
  // xrvRange is: null = no per-game data (file missing or not loaded yet),
  //   {pa:0, metrics:null} = player has games but none in the window,
  //   {pa>0, metrics} = computed range values.
  const xrvShowRange = isDateRange && hasXrv;
  const xrvLoading = xrvShowRange && xrvGamesLoading && !xrvRange?.metrics;
  const xrvGamesMissing = xrvShowRange && !xrvGamesLoading && xrvRange == null;
  // Fall back to season values (honestly labeled) when not in range mode or when the
  // per-game file isn't available — so this never blanks out the column unnecessarily.
  const seasonFallback = !xrvShowRange || xrvGamesMissing;
  const xrvScope = seasonFallback ? "season" : "date range";
  const xrvMetrics = xrvRange?.metrics ?? (seasonFallback ? xrv : null);

  const dateSubtitle = isDateRange
    ? `${dateFrom || "start"} → ${dateTo || "now"} | ${rangeCategories?._pa ?? "—"} PA`
    : null;

  // Projected seasons ("2027P"): label them "2027 Projected" and show the age they'll play at.
  const isProjection = typeof season === "string" && season.endsWith("P");
  const seasonLabel = isProjection ? `${season.slice(0, -1)} Projected` : season;
  const subtitle = isProjection && !isDateRange
    ? `${seasonLabel}${player.proj?.age ? ` | Age ${player.proj.age}` : ""}${player.pa ? ` | ${String(season).slice(0, 4) - 1}: ${player.pa} PA` : ""}`
    : isAAA
    ? `Parent Org: ${player.parent_org_name || player.parent_org_abbr || "—"} | ${season} | ${player.pa || "—"} PA`
    : (dateSubtitle || buildBioSubtitle(bio, "bats") || `${season} | ${player.pa || "—"} PA`);

  return (
    <div>
      {isProjection && !isDateRange && (
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
          <ProjViewSelect value={projView} onChange={setProjView} />
        </div>
      )}
      {/* === SAVEABLE CARD (scaled to fit width so it's never clipped on mobile) === */}
      <FitToWidth designWidth={1040}>
      <div
        ref={cardRef}
        style={{
          background: t.cardBg,
          borderRadius: 12,
          border: `1px solid ${t.cardBorder}`,
          overflow: "hidden",
          boxShadow: `0 4px 24px ${t.shadow}`,
          maxWidth: 1040,   // match the pitcher card so both share the same dimensions
          margin: "0 auto",
        }}
      >
        <PlayerHeader
          name={player.name}
          team={player.team}
          teamId={player.team_id}
          season={season}
          playerId={player.player_id}
          subtitle={subtitle}
        />
        <BadgeRow card="statcast_hitter" season={season} playerId={isAAA ? null : player.player_id} />
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", padding: "8px 12px 4px", position: "relative", minHeight: rangeLoading ? 80 : undefined }}>
          {/* Left column — existing percentile bars (Savant + FanGraphs) */}
          <div style={{ flex: "1 1 320px", minWidth: 280 }}>
            {rangeLoading ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 80 }}>
                <style>{`@keyframes ptet-spin2{to{transform:rotate(360deg)}}`}</style>
                <div style={{
                  width: 24, height: 24,
                  border: `2px solid ${t.divider}`,
                  borderTopColor: t.accent,
                  borderRadius: "50%",
                  animation: "ptet-spin2 0.8s linear infinite",
                }} />
              </div>
            ) : (
              cats.filter(([, cat]) => cat.pctile != null).map(([label, cat]) => {
                // Projected seasons: show the projection built from the parts picked in "Show"
                const sh = isProjection && !isDateRange
                  ? projShow(cat, projView, projPools?.hitters?.[label], projPools?.hitterLower?.has(label)) : null;
                return (
                  <PercentileBoxRow
                    key={label}
                    label={label}
                    pctile={sh ? sh.pctile : cat.pctile}
                    display={sh ? sh.display : cat.display}
                    badge={label === "iSwing+" && iswingNew}
                    delta={sh ? projLine(cat, sh, projView, deltaSpreads[label]) : null}
                  />
                );
              })
            )}
          </div>

          {/* Right column — xRV / 600 PA (season, or date range when a window is set) */}
          {hasXrv && (
            <div style={{ flex: "1 1 360px", minWidth: 300 }}>
              <div style={{
                fontSize: 10, fontWeight: 700, color: t.textFaint,
                textTransform: "uppercase", letterSpacing: "0.06em",
                textAlign: "right", padding: "0 50px 4px 0",
              }}>
                xRV / 600 PA · {xrvScope}
              </div>
              {xrvLoading ? (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 80 }}>
                  <style>{`@keyframes ptet-spin2{to{transform:rotate(360deg)}}`}</style>
                  <div style={{
                    width: 24, height: 24,
                    border: `2px solid ${t.divider}`,
                    borderTopColor: t.accent,
                    borderRadius: "50%",
                    animation: "ptet-spin2 0.8s linear infinite",
                  }} />
                </div>
              ) : (
                XRV_LABELS.map((label) => {
                  const m = xrvMetrics?.[label];
                  const sh = isProjection && seasonFallback && m
                    ? projShow(m, projView, projPools?.xrv?.[label], false) : null;
                  return (
                    <PercentileBoxRow
                      key={label}
                      label={label}
                      pctile={sh ? sh.pctile : (m?.pctile ?? null)}
                      display={sh ? sh.display : (m?.display ?? "—")}
                      delta={sh ? projLine(m, sh, projView, deltaSpreads[`xrv:${label}`]) : null}
                    />
                  );
                })
              )}
            </div>
          )}
        </div>
        {/* === DISTRIBUTIONS (iSwing+ KDE + intercept heatmap) — inside cardRef so Save-as-PNG captures them === */}
        <HitterDistributions
          playerId={player.player_id}
          team={player.team}
          season={season}
          isAAA={isAAA}
          dateFrom={dateFrom}
          dateTo={dateTo}
        />
        <div style={{
          padding: "8px 16px 10px",
          display: "flex", justifyContent: "space-between",
          fontSize: 10, color: t.textFaint,
        }}>
          <span>{isDateRange ? "Date range" : isProjection ? (
            <>
              {seasonLabel} ·{" "}
              {/* which "Show" view the card is on — saved PNGs carry it too */}
              <span style={{ color: t.accent, fontWeight: 700 }}>{projViewDef(projView).label}</span>
            </>
          ) : `${season} Season`}</span>
          <span style={{ fontStyle: "italic" }}>PastTheEyeTest | Savant + FanGraphs</span>
        </div>
      </div>
      </FitToWidth>

      {/* === SAVE BUTTON (outside card) === */}
      <div style={{ textAlign: "center", marginTop: 12 }}>
        <button
          onClick={saveCard}
          style={{
            padding: "6px 16px", fontSize: 11, fontWeight: 600,
            background: t.inputBg, color: t.textMuted,
            border: `1px solid ${t.inputBorder}`, borderRadius: 6,
            cursor: "pointer", transition: "all 0.15s",
          }}
          onMouseEnter={e => { e.target.style.background = t.divider; e.target.style.color = t.text; }}
          onMouseLeave={e => { e.target.style.background = t.inputBg; e.target.style.color = t.textMuted; }}
        >
          📥 Save as PNG
        </button>
      </div>

      {/* === ROLLING 50-PA CHART === */}
      <RollingChart
        playerId={player.player_id}
        playerName={player.name}
        season={season}
        type="hitter"
        cardMetrics={Object.keys(player.categories || {})}
      />

      {/* === BATTED BALLS: spray chart + 95+ EV / whiff zone plots (MLB, non-projection) === */}
      {!isAAA && !isProjection && (
        <HitterBattedBallPanel player={player} season={season} subtitle={subtitle} dateFrom={dateFrom} dateTo={dateTo} />
      )}

      {/* === SEASON TOTALS (FanGraphs, one row per season) === */}
      {!isAAA && !isProjection && (
        <CountingStatsTable playerId={player.player_id} type="hitter" season={season} />
      )}

      {/* === SIMILAR PLAYERS (MLB, non-projection seasons only) === */}
      {!isAAA && !isProjection && (
        <SimilarPlayers player={player} season={season} type="hitter" onSelect={onSelectPlayer} />
      )}

    </div>
  );
}
