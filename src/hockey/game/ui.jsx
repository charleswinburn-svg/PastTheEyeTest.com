import { useState } from "react";
import { HEADSHOT_IMG_STYLE, hexLuminance, mixHex } from "../../baseball/SharedComponents.jsx";

// ═══════════════════════════════════════════════════════════
// Small pieces the NHL game card (Card.jsx, FlowCharts.jsx) shares: number formats, the player photo, the team colour
// on a light card, and the section title.
// ═══════════════════════════════════════════════════════════

export const sgn = (v, d = 2) => (v == null || !isFinite(v) ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}`);
export const fmt1 = v => (v == null || !isFinite(v) ? "–" : v.toFixed(1));
export const niceMax = (v, min = 2) => Math.max(min, Math.ceil(v + 0.25));
export const initials = s => String(s || "").replace(/[,.]/g, " ").split(/\s+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";

// the player's photo: the URLs to try in order (season mug, then the latest one); initials when none loads. NHL mugs are
// transparent and loosely framed, so they get a solid backing and a closer crop.
export function Avatar({ size, ring, fallback, src: srcs }) {
  const [miss, setMiss] = useState(0);
  const list = [].concat(srcs || []);
  const src = list[miss] || null;
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", border: `2px solid ${ring}`, overflow: "hidden", flexShrink: 0, position: "relative",
                  background: "#ffffff12", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ fontSize: size * 0.34, fontWeight: 900, color: ring, position: "absolute" }}>{fallback}</span>
      {src && <img key={src} src={src} alt="" onError={() => setMiss(k => k + 1)}
        style={{ ...HEADSHOT_IMG_STYLE, position: "relative", background: ring, transform: "scale(1.35)", transformOrigin: "50% 12%" }} />}
    </div>
  );
}

// a team colour readable on this theme: very light colours are darkened on a light card
export function forTheme(c, t) {
  if (!c || t?.id === "dark") return c;
  let x = c;
  for (let i = 0; i < 12 && hexLuminance(x) > 0.32; i++) x = mixHex(x, "#000000", 0.14);
  return x;
}

// headings use the site's text font (Inter, as on every player card); numbers keep NUM_FONT
export const HEAD_FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
// a section title: bright, bold, one line, with a thin team-coloured marker
export const SectionTitle = ({ children, t, acc, size = 15 }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: HEAD_FONT, lineHeight: 1.2, minWidth: 0 }}>
    <span style={{ width: 3.5, alignSelf: "stretch", borderRadius: 2, background: acc || t.text, flexShrink: 0 }} />
    <span style={{ fontSize: size, fontWeight: 800, color: t.text, letterSpacing: "-0.01em", whiteSpace: "nowrap" }}>{children}</span>
  </div>
);
