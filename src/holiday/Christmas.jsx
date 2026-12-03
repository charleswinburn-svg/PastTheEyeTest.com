// ═══════════════════════════════════════════════════════════
// CHRISTMAS DRESS for the player cards (MLB + NHL)
// ═══════════════════════════════════════════════════════════
// From Dec 1 through Jan 6 the card headers show a big headshot (out of the circle),
// a Santa hat fitted to the player's head and to the team logo, a ring of lights around
// the logo, and a string of lights around the card's border. `?xmas=1` / `?xmas=0` in the
// URL forces it on / off (for previews).
//
// Everything is inline SVG (no CSS classes, no filters), so html2canvas draws it into the
// saved PNGs exactly as it looks on screen.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

function christmasSeason() {
  try {
    const q = new URLSearchParams(window.location.search).get("xmas");
    if (q === "1") return true;
    if (q === "0") return false;
  } catch { /* no window (build) */ }
  const d = new Date();
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
}
export const CHRISTMAS = christmasSeason();
// The frame (px, each side) a lit card gets around its content; FitToWidth allows for it.
export const XMAS_FRAME = 20;

const REDUCED_MOTION = (() => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return true; }
})();

// ─── Image fitting ─────────────────────────────────────────
// Finds where the head is in a headshot (or where a logo's artwork is) by reading the
// image's pixels: the topmost row of the subject, the widest part of the head above the
// chin/neck, and the subject's bounding box. Cutouts (transparent background) use the
// alpha channel; photos on a plain backdrop use the distance from the corner color.
// Fractions of the image (or, for `square`, of a square box the image is contained in).
const fitCache = new Map();

function analyze(img, square) {
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const N = 160;
  let W, H, dx = 0, dy = 0, dw, dh;
  if (square) {
    W = H = N;
    if (nw && nh) { const f = Math.min(N / nw, N / nh); dw = nw * f; dh = nh * f; dx = (N - dw) / 2; dy = (N - dh) / 2; }
    else { dw = dh = N; }   // an SVG with no intrinsic size scales itself to fit ("meet")
  } else {
    if (!nw || !nh) return null;
    const f = N / Math.max(nw, nh); W = Math.max(1, Math.round(nw * f)); H = Math.max(1, Math.round(nh * f)); dw = W; dh = H;
  }
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, dx, dy, dw, dh);
  const px = ctx.getImageData(0, 0, W, H).data;   // throws if the image is cross-origin without CORS
  const at = (x, y) => (y * W + x) * 4;

  // Transparent if the top corners are see-through; else sample the backdrop color there.
  const corners = [at(1, 1), at(W - 2, 1), at(2, 2), at(W - 3, 2)];
  const transparent = square || corners.every(i => px[i + 3] < 30);
  let bg = [0, 0, 0];
  if (!transparent) {
    for (const i of corners) for (let k = 0; k < 3; k++) bg[k] += px[i + k] / corners.length;
  }
  const fg = (x, y) => {
    const i = at(x, y);
    if (px[i + 3] < 60) return false;
    if (transparent) return true;
    const d = Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]);
    return d > 60;
  };

  const minRun = Math.max(2, Math.round(W * 0.02));
  const rows = [];
  let bl = W, br = -1, bt = -1, bb = -1;
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1, n = 0;
    for (let x = 0; x < W; x++) if (fg(x, y)) { n++; if (l < 0) l = x; r = x; }
    rows.push(n >= minRun ? [l, r] : null);
    if (n >= minRun) { if (bt < 0) bt = y; bb = y; bl = Math.min(bl, l); br = Math.max(br, r); }
  }
  if (bt < 0) return null;

  // Logos drawn on a disc (MLB "spot" logos): the artwork is what differs from the disc's
  // fill, so the logo's own box is found by color, not by the disc's outline.
  const outer = { l: bl / W, t: bt / H, r: (br + 1) / W, b: (bb + 1) / H };   // outline incl. any disc
  if (square) {
    const mx = Math.round((bl + br) / 2), my = Math.round((bt + bb) / 2), inset = Math.round((bb - bt) * 0.05);
    const probes = [[mx, bt + inset], [bl + inset, my], [mx, bb - inset], [br - inset, my]];
    const cols = probes.map(([x, y]) => { const i = at(x, y); return px[i + 3] > 200 ? [px[i], px[i + 1], px[i + 2]] : null; });
    const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    if (cols.every(Boolean) && cols.every(cl => dist(cl, cols[0]) < 30)) {
      const fill = cols[0];
      let al = W, ar = -1, atp = -1, ab = -1;
      for (let y = bt + inset; y <= bb - inset; y++) for (let x = bl + inset; x <= br - inset; x++) {
        const i = at(x, y);
        if (px[i + 3] > 200 && dist([px[i], px[i + 1], px[i + 2]], fill) > 90) {
          if (atp < 0) atp = y; ab = y; al = Math.min(al, x); ar = Math.max(ar, x);
        }
      }
      if (atp >= 0 && ar - al > W * 0.1) { bl = al; br = ar; bt = atp; bb = ab; }
    }
  }

  // Head: widest row from the top until the outline narrows (chin / neck) or half-way down.
  let m = 0, cx = W / 2;
  for (let y = bt; y < H && y < bt + H * 0.5; y++) {
    const s = rows[y];
    if (!s) continue;
    const w = s[1] - s[0] + 1;
    if (w > m) { m = w; cx = (s[0] + s[1] + 1) / 2; }
    else if (y > bt + H * 0.04 && w < 0.85 * m) break;
  }
  // Cap brim: going down from the top of the cap the outline widens to the brim, then
  // narrows a little at the forehead before the ears widen it again. The brim is that
  // first peak; the head's width is taken across the cap a quarter of the way up from it.
  const wAt = y => (rows[y] ? rows[y][1] - rows[y][0] + 1 : 0);
  let brim = null, pk = 0, pkY = bt;
  for (let y = bt; y < H && y < bt + H * 0.45; y++) {
    const w = wAt(y);
    if (w > pk) { pk = w; pkY = y; }
    else if (y > bt + H * 0.05 && w < 0.96 * pk) { brim = pkY; break; }
  }
  let cap = null;
  if (brim != null) {
    const yc = Math.round(bt + 0.75 * (brim - bt));
    const s = rows[yc] || rows[brim];
    cap = { brim: brim / H, brimW: pk / W, w: wAt(yc) / W, cx: (s[0] + s[1] + 1) / 2 / W };
  }
  return {
    aspect: square ? 1 : W / H, transparent, cap, outer,
    top: bt / H, cx: cx / W, headW: Math.min(m, W) / W,
    box: { l: bl / W, t: bt / H, r: (br + 1) / W, b: (bb + 1) / H },
  };
}

// Loads `src` (with CORS, so the pixels can be read) and analyzes it once per address.
export function useImageFit(src, square = false) {
  const key = src ? `${square ? "sq" : "img"}|${src}` : null;
  const [fit, setFit] = useState(() => (key ? fitCache.get(key) : undefined));
  useEffect(() => {
    if (!key) { setFit(undefined); return; }
    if (fitCache.has(key)) { setFit(fitCache.get(key)); return; }
    let live = true;
    const img = new Image();
    if (/^https?:/i.test(src) && !src.startsWith(window.location.origin)) img.crossOrigin = "anonymous";
    img.onload = () => {
      let f = null;
      try { f = analyze(img, square); } catch { f = null; }
      fitCache.set(key, f);
      if (live) setFit(f);
    };
    img.onerror = () => { fitCache.set(key, null); if (live) setFit(null); };
    img.src = src;
    return () => { live = false; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return fit;
}

// ─── Santa hat ─────────────────────────────────────────────
// viewBox 120 × 100. The fur band spans x 6–114 (108 wide); its center is (60, 81).
const HAT_VB_W = 120, HAT_VB_H = 100, HAT_BAND_W = 108, HAT_BAND_CX = 60, HAT_BAND_CY = 81;

// Lighten (amt > 0) or darken (amt < 0) a hex color.
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16), t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  const ch = s => Math.round((t - s) * p + s);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
const lum = hex => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};
const HEX = /^#[0-9a-f]{6}$/i;

// `color`: the hat (team primary); `trim`: the fur band and pom-pom (team secondary).
// The hat is outlined in a lighter shade so it still reads on a header of the same color.
// The hat as a standalone SVG document (drawn into a <canvas>: see SantaHat).
function hatSvg(color, trim) {
  if (!HEX.test(color)) color = "#d8121c";
  if (!HEX.test(trim)) trim = "#ffffff";
  const edge = shade(color, lum(color) < 0.25 ? 0.55 : -0.45);
  const furLight = lum(trim) > 0.85;
  const puffFill = furLight ? "#ececec" : shade(trim, -0.08);
  const puffs = [];
  for (let i = 0; i <= 12; i++) {
    const x = 8 + i * 8.67;
    puffs.push([x, 70 + (i % 2) * 1.2, 4.2], [x + 2, 92 - (i % 2) * 1.2, 4.2]);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    puffs.push([107 + Math.cos(a) * 9, 49 + Math.sin(a) * 9, 3.6]);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${HAT_PAD_VB.join(" ")}" width="${HAT_PAD_VB[2]}" height="${HAT_PAD_VB[3]}">
<defs>
<linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(color, 0.28)}"/><stop offset="0.55" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.35)}"/></linearGradient>
<radialGradient id="w" cx="0.4" cy="0.35" r="0.8"><stop offset="0" stop-color="${furLight ? "#ffffff" : shade(trim, 0.3)}"/><stop offset="0.7" stop-color="${furLight ? "#f1f1f1" : trim}"/><stop offset="1" stop-color="${shade(trim, -0.2)}"/></radialGradient>
</defs>
<ellipse cx="60" cy="90" rx="52" ry="7" fill="rgba(0,0,0,0.22)"/>
<path d="M6,78 C3,40 26,7 62,5 C90,3 108,18 112,42 C104,36 97,35 92,39 C101,52 108,64 114,78 Z" fill="url(#r)" stroke="${edge}" stroke-width="2.2" stroke-linejoin="round"/>
<path d="M92,38 C88,30 80,24 70,24 C82,28 88,34 90,44 Z" fill="rgba(0,0,0,0.3)"/>
<path d="M30,62 C36,40 48,24 64,17" stroke="rgba(255,255,255,0.28)" stroke-width="3" fill="none" stroke-linecap="round"/>
${puffs.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${puffFill}"/>`).join("")}
<rect x="6" y="69" width="108" height="24" rx="12" fill="url(#w)"/>
<circle cx="107" cy="49" r="10" fill="url(#w)"/>
<path d="M14,88 C40,92 80,92 108,87" stroke="rgba(0,0,0,0.1)" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`;
}
// The drawing spills a little outside the 120×100 box (fur puffs, outline), so the
// canvas covers a padded box.
const HAT_PAD_VB = [-6, -6, 132, 112];

// `color`: the hat (team primary); `trim`: the fur band and pom-pom (team secondary).
// The hat is outlined in a lighter or darker shade so it still reads on a header of the
// same color. Drawn into a <canvas> at 3× its size: html2canvas copies canvases exactly
// (it mis-sizes inline SVGs like this one), so the saved PNG matches the screen.
export function SantaHat({ style, color = "#d8121c", trim = "#ffffff" }) {
  const ref = useRef(null);
  const svg = useMemo(() => hatSvg(color, trim), [color, trim]);
  const { left = 0, top = 0, width = 0, height = 0, transformOrigin, ...rest } = style || {};
  const sx = width / HAT_VB_W, sy = height / HAT_VB_H;
  const box = { left: left + HAT_PAD_VB[0] * sx, top: top + HAT_PAD_VB[1] * sy, width: HAT_PAD_VB[2] * sx, height: HAT_PAD_VB[3] * sy };
  useEffect(() => {
    const c = ref.current;
    if (!c || !box.width) return;
    const k = 3;
    c.width = Math.max(1, Math.round(box.width * k)); c.height = Math.max(1, Math.round(box.height * k));
    const img = new Image();
    let live = true;
    img.onload = () => {
      if (!live) return;
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return () => { live = false; };
  }, [svg, box.width, box.height]);   // eslint-disable-line react-hooks/exhaustive-deps
  const origin = `${((HAT_BAND_CX - HAT_PAD_VB[0]) / HAT_PAD_VB[2]) * 100}% ${((HAT_BAND_CY - HAT_PAD_VB[1]) / HAT_PAD_VB[3]) * 100}%`;
  return (
    <canvas ref={ref} aria-hidden="true"
      style={{ position: "absolute", pointerEvents: "none", ...rest, ...box, transformOrigin: origin }} />
  );
}

// Places a hat on a head: `bandPx` wide band centered at (cx, cy) px, tilted `tilt` degrees.
function hatStyle(cx, cy, bandPx, tilt) {
  const w = bandPx * HAT_VB_W / HAT_BAND_W, h = w * HAT_VB_H / HAT_VB_W;
  return {
    left: cx - w * HAT_BAND_CX / HAT_VB_W, top: cy - h * HAT_BAND_CY / HAT_VB_H, width: w, height: h, zIndex: 3,
    transform: `rotate(${tilt}deg)`, transformOrigin: `${(HAT_BAND_CX / HAT_VB_W) * 100}% ${(HAT_BAND_CY / HAT_VB_H) * 100}%`,
  };
}

// ─── Big headshot with a hat ───────────────────────────────
// Cutouts (FanGraphs / ESPN / NHL, transparent) stand on the header's bottom edge, with no
// frame. Photos on a backdrop (Baseball-Reference) get a rounded frame. The hat follows the
// head found in the image; until that's known (or if the image can't be read) a typical
// head position is used.
const DEFAULT_FIT = {
  cutout: { aspect: 1, transparent: true, top: 0.06, cx: 0.5, headW: 0.46 },
  photo:  { aspect: 2 / 3, transparent: false, top: 0.03, cx: 0.5, headW: 0.82 },
};

// The hat is sized to the head, so it looks worn. With a cap (`capped`, MLB), the fur band
// sits on the brim, exactly as wide as the cap there, and the red body covers the crown, so
// the player's own cap is hidden. Without one (NHL), the band goes across the forehead at
// the head's width.
export function HolidayHeadshot({ src, height, initials, ring, onError, tilt = 0, capped = true, hatColor, hatTrim, frameColor = "rgba(255,255,255,0.85)" }) {
  const fit = useImageFit(src);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  const guessCutout = !src || !/baseball-reference\.com/.test(src);
  const f = fit || DEFAULT_FIT[guessCutout ? "cutout" : "photo"];
  const show = src && !failed;
  const cutout = show ? f.transparent : false;

  // Photos are shown a bit smaller than cutouts (they're only 120×180, and framed).
  const h = cutout ? height : Math.round(height * 0.86);
  const w = show ? Math.round(h * f.aspect) : h;
  // Cutouts are framed differently by each source (NHL's leave lots of room around the
  // player), so they're zoomed until the head is half the box wide, the top of the head
  // just under the box's top, and cropped at the box's bottom (the header's bottom edge).
  const zoom = cutout && fit ? Math.min(2.4, Math.max(1, 0.5 / fit.headW)) : 1;
  const Dw = w * zoom, Dh = h * zoom;
  const offX = cutout ? w / 2 - f.cx * Dw : 0;
  const offY = cutout ? Math.min(0, Math.max(h - Dh, h * 0.06 - f.top * Dh)) : 0;
  const X = fx => offX + fx * Dw, Y = fy => offY + fy * Dh;

  let cx, bandCy, bandPx;
  if (!show) {                          // initials circle
    bandPx = w * 0.8; cx = w / 2; bandCy = h * 0.2;
  } else if (capped && f.cap) {         // on the cap's brim, as wide as the cap (and its bill)
    bandPx = Math.max(f.cap.w, f.cap.brimW * 0.92) * Dw;
    cx = X(f.cap.cx);
    bandCy = Y(f.cap.brim) - bandPx * 0.1;     // the band's bottom edge rests on the brim
  } else {                              // no cap found: across the forehead (ears left out)
    bandPx = f.headW * Dw * 0.92;
    cx = X(f.cx);
    bandCy = Y(f.top) + bandPx * (capped ? 0.4 : 0.32);
  }
  const hs = hatStyle(cx, bandCy, bandPx, tilt);
  const room = Math.max(0, -hs.top) + 2;   // headroom so the hat isn't cut off by the card

  return (
    <div style={{ position: "relative", width: w, height: h, marginTop: room, flexShrink: 0 }}>
      {show ? (
        <div style={{ position: "absolute", inset: 0, overflow: cutout ? "hidden" : "visible", zIndex: 1 }}>
          <img key={src} src={src} alt="" onError={e => { setFailed(true); onError?.(e); }}
            style={{
              position: "absolute", left: offX, top: offY, width: Dw, height: Dh, objectFit: "cover",
              opacity: cutout && fit === undefined ? 0 : 1,   // don't show it before it's placed
              ...(cutout
                ? { filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.35))" }
                : { borderRadius: 12, border: `3px solid ${frameColor}`, boxSizing: "border-box", boxShadow: "0 4px 14px rgba(0,0,0,0.35)" }),
            }} />
        </div>
      ) : (
        <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: ring, display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: Math.round(h * 0.3), fontWeight: 700, color: "rgba(255,255,255,0.35)" }}>{initials}</div>
      )}
      <SantaHat style={hs} color={hatColor} trim={hatTrim} />
    </div>
  );
}

// ─── String of bulbs ───────────────────────────────────────
const BULB_COLORS = ["#ff2b2b", "#21c55d", "#2f80ff", "#ffb000", "#fff3c4", "#e040fb"];

// One bulb at (x, y) pointing along angle `a` (radians): a green socket, then the glass.
function Bulb({ x, y, a, color, gid, i, size = 1 }) {
  const deg = (a * 180) / Math.PI - 90;   // the bulb is drawn pointing down (+y)
  const dur = 1.6 + ((i * 37) % 13) / 10, begin = ((i * 53) % 17) / 10;
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg.toFixed(1)}) scale(${size})`}>
      <circle cx="0" cy="9" r="11" fill={`url(#${gid}g${color.slice(1)})`}>
        {!REDUCED_MOTION && <animate attributeName="opacity" values="1;0.35;1" dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" />}
      </circle>
      <rect x="-2.6" y="-1" width="5.2" height="5" rx="1" fill="#1f5f3a" stroke="#0f3a22" strokeWidth="0.6" />
      <path d="M0,3.6 C3.8,4.6 4.6,9 3.6,12.4 C2.8,15.2 1.2,16.6 0,17 C-1.2,16.6 -2.8,15.2 -3.6,12.4 C-4.6,9 -3.8,4.6 0,3.6 Z"
            fill={`url(#${gid}b${color.slice(1)})`} />
      <ellipse cx="-1.3" cy="8.2" rx="0.9" ry="2.4" fill="rgba(255,255,255,0.75)" />
    </g>
  );
}

function BulbDefs({ gid }) {
  return (
    <defs>
      {BULB_COLORS.map(c => (
        <g key={c}>
          <radialGradient id={`${gid}g${c.slice(1)}`}>
            <stop offset="0" stopColor={c} stopOpacity="0.55" />
            <stop offset="1" stopColor={c} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${gid}b${c.slice(1)}`} cx="0.4" cy="0.45" r="0.7">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.35" stopColor={c} />
            <stop offset="1" stopColor={c} stopOpacity="0.85" />
          </radialGradient>
        </g>
      ))}
    </defs>
  );
}

// Wire + bulbs along a polyline of edges. Each edge sags inward between clips, with a
// bulb hanging at the bottom of every sag, pointing into the card.
function lightsAlong(edges, spacing, sag) {
  let d = "", bulbs = [];
  for (const [[x1, y1], [x2, y2]] of edges) {
    const len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.round(len / spacing));
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const nx = -uy, ny = ux;   // inward normal for a clockwise loop
    if (!d) d = `M${x1.toFixed(1)},${y1.toFixed(1)}`;
    for (let k = 0; k < n; k++) {
      const ax = x1 + (x2 - x1) * (k / n), ay = y1 + (y2 - y1) * (k / n);
      const bx = x1 + (x2 - x1) * ((k + 1) / n), by = y1 + (y2 - y1) * ((k + 1) / n);
      const mx = (ax + bx) / 2 + nx * sag * 2, my = (ay + by) / 2 + ny * sag * 2;
      d += ` Q${mx.toFixed(1)},${my.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`;
      bulbs.push({ x: (ax + bx) / 2 + nx * sag, y: (ay + by) / 2 + ny * sag, a: Math.atan2(ny, nx) });
    }
  }
  return { d, bulbs };
}

function BorderLightsSvg({ w, h }) {
  const gid = useId().replace(/:/g, "");
  const { d, bulbs } = useMemo(() => {
    const i = 4;
    // clockwise: top (left→right), right (top→bottom), bottom (right→left), left (bottom→top)
    const tl = [i, i], tr = [w - i, i], br = [w - i, h - i], bl = [i, h - i];
    return lightsAlong([[tl, tr], [tr, br], [br, bl], [bl, tl]], 40, 2.5);
  }, [w, h]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"
         style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", zIndex: 20, overflow: "visible" }}>
      <BulbDefs gid={gid} />
      <path d={d} fill="none" stroke="#174d2c" strokeWidth="2.2" strokeLinecap="round" />
      <path d={d} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="0.7" />
      {bulbs.map((b, k) => <Bulb key={k} {...b} i={k} gid={gid} color={BULB_COLORS[k % BULB_COLORS.length]} size={0.78} />)}
    </svg>
  );
}

// Drop this inside a card header: it finds the card around it (the nearest rounded,
// clipped ancestor) and draws a string of lights around that card's border. With
// `parent`, the lights go around the element it is placed in (for cards that don't clip).
export function CardBorderLights({ parent = false }) {
  const probe = useRef(null);
  const [card, setCard] = useState(null);
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    let el = probe.current?.parentElement;
    for (let n = 0; el && !parent && n < 8; n++, el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflow === "hidden" && parseFloat(cs.borderTopLeftRadius) >= 8) break;
    }
    if (!el || el.dataset.ptetLights) return;   // no card, or another header already lit it
    el.dataset.ptetLights = "1";
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    // A frame for the lights: XMAS_FRAME px of padding around the content, the content
    // keeping its width (content-box), so the bulbs hang over the frame, not the numbers.
    const cs = getComputedStyle(el);
    const prev = { boxSizing: el.style.boxSizing, padding: el.style.padding };
    el.style.boxSizing = "content-box";
    el.style.padding = ["Top", "Right", "Bottom", "Left"].map(k => `${parseFloat(cs[`padding${k}`]) + XMAS_FRAME}px`).join(" ");
    setCard(el);
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => { ro.disconnect(); delete el.dataset.ptetLights; el.style.boxSizing = prev.boxSizing; el.style.padding = prev.padding; };
  }, []);
  return (
    <>
      <span ref={probe} style={{ display: "none" }} />
      {card && size && size.w > 0 && createPortal(<BorderLightsSvg w={size.w} h={size.h} />, card)}
    </>
  );
}

// ─── Team logo with a hat and a ring of lights ─────────────
export function HolidayLogo({ src, size, alt, onError, tilt = 0, hatColor, hatTrim, imgStyle }) {
  const gid = useId().replace(/:/g, "");
  const fit = useImageFit(src, true);
  const box = fit?.box || { l: 0.08, t: 0.08, r: 0.92, b: 0.92 };
  const pad = Math.round(size * 0.2);            // room for the ring around the logo
  const outer = size + pad * 2;
  // the ring hugs the artwork (NHL logos are wide and short inside their square box)
  const ob = fit?.outer || box;
  const art = Math.max(ob.r - ob.l, ob.b - ob.t) * size;
  const R = Math.min(size / 2 + pad * 0.55, art / 2 + 10), c = outer / 2;
  const n = Math.max(10, Math.round((2 * Math.PI * R) / 26));
  const ring = useMemo(() => {
    let d = "";
    const bulbs = [];
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2 - Math.PI / 2, a1 = ((k + 1) / n) * Math.PI * 2 - Math.PI / 2, am = (a0 + a1) / 2;
      const p0 = [c + R * Math.cos(a0), c + R * Math.sin(a0)], p1 = [c + R * Math.cos(a1), c + R * Math.sin(a1)];
      const sag = R + 7;   // the wire droops outward between clips; bulbs hang outward
      if (!k) d = `M${p0[0].toFixed(1)},${p0[1].toFixed(1)}`;
      d += ` Q${(c + sag * Math.cos(am)).toFixed(1)},${(c + sag * Math.sin(am)).toFixed(1)} ${p1[0].toFixed(1)},${p1[1].toFixed(1)}`;
      bulbs.push({ x: c + (R + 3.5) * Math.cos(am), y: c + (R + 3.5) * Math.sin(am), a: am });
    }
    return { d, bulbs };
  }, [n, R, c]);

  const bw = box.r - box.l, bh = box.b - box.t;
  // on top of the artwork itself (not the disc behind it), centered, band across its top edge
  const bandPx = Math.min(0.7, Math.max(0.3, bw * 0.75)) * size;
  const cx = pad + (box.l + bw / 2) * size, cy = pad + (box.t + bh * 0.04) * size;

  return (
    <div style={{ position: "relative", width: outer, height: outer, flexShrink: 0, margin: -pad * 0.6 }}>
      <svg width={outer} height={outer} viewBox={`0 0 ${outer} ${outer}`} aria-hidden="true"
           style={{ position: "absolute", inset: 0, overflow: "visible", pointerEvents: "none", zIndex: 2 }}>
        <BulbDefs gid={gid} />
        <path d={ring.d} fill="none" stroke="#174d2c" strokeWidth="2" strokeLinecap="round" />
        {ring.bulbs.map((b, k) => <Bulb key={k} {...b} i={k + 3} gid={gid} color={BULB_COLORS[k % BULB_COLORS.length]} size={0.8} />)}
      </svg>
      {src && <img src={src} alt={alt} onError={onError}
        style={{ position: "absolute", left: pad, top: pad, width: size, height: size, objectFit: "contain", zIndex: 1,
                 filter: "drop-shadow(0 2px 8px rgba(0,0,0,0.4))", ...imgStyle }} />}
      {src && <SantaHat style={hatStyle(cx, cy, bandPx, tilt)} color={hatColor} trim={hatTrim} />}
    </div>
  );
}

// ─── Hat for a small round avatar ──────────────────────────
// For a headshot cropped into a `size`-px circle (object-fit: cover, top-aligned, as
// HEADSHOT_IMG_STYLE does): returns the hat to put over it, fitted the same way as on the
// big headers. Place it in a position: relative box the size of the circle.
export function AvatarHat({ src, size, color, trim }) {
  const fit = useImageFit(src);
  if (!src || fit === undefined) return null;
  const f = fit || DEFAULT_FIT.cutout;
  // cover into a square: the shorter side fills it; centered across, top-aligned
  const Dw = f.aspect >= 1 ? size * f.aspect : size, Dh = f.aspect >= 1 ? size : size / f.aspect;
  const offX = (size - Dw) / 2;
  let cx, bandCy, bandPx;
  if (f.cap) {
    bandPx = Math.max(f.cap.w, f.cap.brimW * 0.92) * Dw;
    cx = offX + f.cap.cx * Dw;
    bandCy = f.cap.brim * Dh - bandPx * 0.1;
  } else {
    bandPx = f.headW * Dw * 0.92;
    cx = offX + f.cx * Dw;
    bandCy = f.top * Dh + bandPx * 0.4;
  }
  return <SantaHat style={hatStyle(cx, bandCy, bandPx, 0)} color={color} trim={trim} />;
}
