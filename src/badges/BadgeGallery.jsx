import { useEffect, useMemo, useState } from "react";
import { useTheme } from "../baseball/ThemeContext.jsx";
import { Link } from "../router.jsx";
import Emblem from "./Emblem.jsx";
import { BADGES, GROUPS, PT_K, inputsOf, tabsOf } from "./catalog.js";
import { holders } from "./compute.js";
import { loadSeason } from "./data.js";
import { BadgeTip } from "./BadgeRow.jsx";
import { TIERS, TIER } from "./tiers.js";

// ═══════════════════════════════════════════════════════════
// BADGE GALLERY (preview): every badge in all five tiers, its components, where its data comes from,
// and who holds the top two tiers this season.
// ═══════════════════════════════════════════════════════════

const TIER_RULE = { legendary: "top 5 (about top 3% in pools under 150)", master: "90th pct, below Legendary", gold: "80th–90th pct", silver: "60th–80th pct", bronze: "50th–60th pct" };
const CARD_OF = { hitting: "hitters", pitching: "pitchers", fielding: "fielders" };

export default function BadgeGallery({ season }) {
  const { theme: t } = useTheme();
  const [ctx, setCtx] = useState(null);
  const [still, setStill] = useState(false);
  const [open, setOpen] = useState(null);
  useEffect(() => { let live = true; setCtx(null); loadSeason(season).then(c => live && setCtx(c)); return () => { live = false; }; }, [season]);

  const nameOf = id => ctx?.hitters.get(id)?.name || ctx?.pitchers.get(id)?.name || ctx?.fielders.get(id)?.name || String(id);

  const card = { background: t.cardBg, border: `1px solid ${t.cardBorder}`, borderRadius: 12, boxShadow: `0 4px 24px ${t.shadow}` };

  return (
    <div className={still ? "ptet-badges-still" : undefined} style={{ display: "grid", gap: 16, color: t.text }}>
      <div style={{ ...card, padding: "16px 18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Player badges · {season}</div>
          <label style={{ fontSize: 12, color: t.textMuted, display: "inline-flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
            <input type="checkbox" checked={still} onChange={e => setStill(e.target.checked)} /> Pause the flames
          </label>
        </div>
        <div style={{ fontSize: 13, color: t.textSecondary, margin: "6px 0 14px", lineHeight: 1.5 }}>
          Each badge ranks a player in the same pool as the card's percentiles: hitters and pitchers as on the Statcast cards
          ({ctx?.poolMin?.pa ?? 100}+ PA, {ctx?.poolMin?.ip ?? 10}+ IP; starters and relievers separately), fielders at their own position
          ({ctx?.poolMin?.inn ?? 50}+ innings). Less playing time pulls a hitter's
          or pitcher's score toward average (half weight at {PT_K.PA} PA, {PT_K.SP} IP for a starter, {PT_K.RP} IP for a reliever).
          Below the 50th percentile there is no badge.
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 18 }}>
          {TIERS.map(T => (
            <div key={T.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Emblem badge="slugger" tier={T.id} size={76} still={still} />
              <div>
                <div style={{ fontWeight: 800, color: T.label }}>{T.name}</div>
                <div style={{ fontSize: 11.5, color: t.textMuted }}>{TIER_RULE[T.id]}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {GROUPS.map(([g, gName]) => (
        <div key={g} style={{ ...card, padding: "14px 18px 6px" }}>
          <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 6 }}>{gName}</div>
          {BADGES.filter(b => b.group === g).map(def => {
            const soon = !!def.comingSoon;
            const top = ctx && !soon ? holders(ctx, def, ["legendary", "master"]) : [];
            const leg = top.filter(r => r.tier === "legendary"), mas = top.filter(r => r.tier === "master");
            const link = r => `/mlb/${CARD_OF[def.group]}?player=${r.playerId}&season=${season}`;
            const tabs = tabsOf(def.id);
            return (
              <div key={def.id} style={{ position: "relative", borderTop: `1px solid ${t.divider}` }}>
              {soon && (
                <div style={{ position: "absolute", inset: 0, zIndex: 2, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <div style={{ fontSize: 34, fontWeight: 900, letterSpacing: "0.08em", textTransform: "uppercase", color: t.text,
                                padding: "8px 26px", borderRadius: 14, background: t.id === "dark" ? "rgba(10,14,22,0.72)" : "rgba(255,255,255,0.78)",
                                border: `1px solid ${t.cardBorder}`, boxShadow: `0 6px 24px ${t.shadow}` }}>Coming soon</div>
                </div>
              )}
              <div aria-hidden={soon || undefined} style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) auto", gap: "10px 18px", alignItems: "center",
                                         padding: "12px 0", ...(soon ? { filter: "blur(7px)", pointerEvents: "none", userSelect: "none" } : {}) }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15, fontWeight: 800 }}>{def.name}</span>
                    {def.positions && <span style={{ fontSize: 11, color: t.textMuted, fontWeight: 700 }}>{def.positions.join(" · ")}</span>}
                  </div>
                  {tabs.length > 0 && <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 3 }}><b>Tabs found in:</b> {tabs.join(", ")}</div>}
                  <div style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 3 }}>{def.desc}</div>
                  {def.inputs && <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 3 }}><b>What goes into it:</b> {inputsOf(def).join(", ")}</div>}
                  {def.variants && <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 3 }}>Variants: {Object.values(def.variants).join(" · ")}</div>}
                  <div style={{ fontSize: 12, marginTop: 6, color: t.textSecondary, lineHeight: 1.6 }}>
                    {soon ? null : !ctx ? <span style={{ color: t.textFaint }}>Loading holders…</span> : !leg.length && !mas.length
                      ? <span style={{ color: t.textFaint }}>Nobody scored this season.</span>
                      : <>
                        {[["legendary", leg], ["master", mas.slice(0, 8)]].map(([tid, list]) => list.length > 0 && (
                          <div key={tid}>
                            <b style={{ color: TIER[tid].label }}>{TIER[tid].name}:</b>{" "}
                            {list.map((r, i) => (
                              <span key={r.playerId + (r.pos || "")} style={{ position: "relative" }}
                                onPointerEnter={() => setOpen(`${def.id}|${r.playerId}|${r.pos}`)} onPointerLeave={() => setOpen(null)}>
                                {i ? ", " : ""}
                                <Link to={link(r)} style={{ color: t.text, textDecoration: "none", fontWeight: 600 }}>
                                  {nameOf(r.playerId)}{r.pos ? ` (${r.pos})` : ""}{r.variant && def.variants ? ` · ${def.variants[r.variant]}` : ""}
                                </Link>
                                {open === `${def.id}|${r.playerId}|${r.pos}` && <BadgeTip b={r} t={t} style={{ top: 20, left: 0 }} />}
                              </span>
                            ))}
                            {tid === "master" && mas.length > 8 ? ` +${mas.length - 8} more` : ""}
                          </div>
                        ))}
                      </>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
                  {TIERS.map(T => (
                    <div key={T.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, width: 92 }}>
                      <Emblem badge={def.icon || def.id} tier={T.id} size={88} still={still}
                        variant={def.iconVariant || (def.variants ? Object.keys(def.variants)[TIERS.indexOf(T) % Object.keys(def.variants).length] : null)}
                        title={`${def.name}: ${T.name}`} />
                      <div style={{ fontSize: 9.5, fontWeight: 800, color: T.label, textTransform: "uppercase", letterSpacing: "0.06em" }}>{T.name}</div>
                    </div>
                  ))}
                </div>
              </div>
              </div>
            );
          })}
        </div>
      ))}
      <div style={{ fontSize: 11.5, color: t.textFaint, lineHeight: 1.6 }}>
        A hitter's card shows at most one spray badge, one height badge and one side badge: his best of each.
      </div>
    </div>
  );
}
