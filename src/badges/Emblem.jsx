import { useId } from "react";
import { TIER } from "./tiers.js";
import { ICONS } from "./icons.jsx";

// ═══════════════════════════════════════════════════════════
// EMBLEM: one badge in one tier, as inline SVG (viewBox 0 0 100 100).
// The tier sets the frame shape, its metal and its ornaments; the badge sets the drawing in the middle.
//   bronze     milled coin with rivets
//   silver     faceted hexagon with corner studs
//   gold       shield with a jewelled crown and laurel
//   master     cut-gem 8-point star with feathered wings and a violet gem
//   legendary  crest with a three-layer flame crown (animated), a ruby and a laurel wreath
// Everything is SVG, so it scales and is drawn into saved PNGs (html2canvas renders the SVG as a picture).
// ═══════════════════════════════════════════════════════════

const STYLE_ID = "ptet-badge-style-v2";
function ensureStyle() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
@keyframes ptetFlameA { 0%,100% { transform: translateY(0) scaleY(1) scaleX(1); } 50% { transform: translateY(-1.5px) scaleY(1.07) scaleX(.98); } }
@keyframes ptetFlameB { 0%,100% { transform: translateY(-.8px) scaleY(1.05); } 50% { transform: translateY(.6px) scaleY(.94); } }
@keyframes ptetFlameC { 0%,100% { transform: scaleY(.95); opacity: .9; } 50% { transform: scaleY(1.1); opacity: 1; } }
@keyframes ptetGlow { 0%,100% { opacity: .45; } 50% { opacity: .9; } }
@keyframes ptetEmber { 0% { transform: translateY(0); opacity: 0; } 20% { opacity: 1; } 100% { transform: translateY(-14px); opacity: 0; } }
.ptet-flame-a { transform-box: fill-box; transform-origin: 50% 100%; animation: ptetFlameA 1.15s ease-in-out infinite; }
.ptet-flame-b { transform-box: fill-box; transform-origin: 50% 100%; animation: ptetFlameB .9s ease-in-out infinite; }
.ptet-flame-c { transform-box: fill-box; transform-origin: 50% 100%; animation: ptetFlameC .7s ease-in-out infinite; }
.ptet-glow { animation: ptetGlow 1.8s ease-in-out infinite; }
.ptet-ember { transform-box: fill-box; animation: ptetEmber 1.6s linear infinite; }
.ptet-badges-still .ptet-flame-a, .ptet-badges-still .ptet-flame-b, .ptet-badges-still .ptet-flame-c,
.ptet-badges-still .ptet-glow, .ptet-badges-still .ptet-ember { animation: none; }
@media (prefers-reduced-motion: reduce) { .ptet-flame-a, .ptet-flame-b, .ptet-flame-c, .ptet-glow, .ptet-ember { animation: none; } }`;
  document.head.appendChild(s);
}

const f1 = v => v.toFixed(2);
const pts = (n, r, cx = 50, cy = 50, rot = -90) => Array.from({ length: n }, (_, i) => {
  const a = (rot + i * 360 / n) * Math.PI / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});
const poly = (n, r, cx, cy, rot) => pts(n, r, cx, cy, rot).map(p => p.map(f1).join(",")).join(" ");
const starPts = (n, ro, ri, cx = 50, cy = 50, rot = -90) => Array.from({ length: n * 2 }, (_, i) => {
  const a = (rot + i * 180 / n) * Math.PI / 180, r = i % 2 ? ri : ro;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});

// The engraved field every frame shares: a radial gradient, faint sunburst rays and an inner shadow ring.
function Field({ g, shape, T }) {
  return (
    <g>
      {shape(`url(#${g}field)`)}
      <g clipPath={`url(#${g}clip)`} opacity=".22">
        {Array.from({ length: 24 }, (_, i) => {
          const a = i * 15 * Math.PI / 180, b = (i * 15 + 6) * Math.PI / 180;
          return <path key={i} d={`M50 52 L${f1(50 + 60 * Math.cos(a))} ${f1(52 + 60 * Math.sin(a))} L${f1(50 + 60 * Math.cos(b))} ${f1(52 + 60 * Math.sin(b))} Z`} fill={T.rim} />;
        })}
      </g>
      {shape("none", { stroke: "#000", strokeOpacity: .45, strokeWidth: 2.2 })}
      {shape(`url(#${g}sheen)`)}
    </g>
  );
}

const SHIELD = "M50 9 L57 14 L82 17 C84 17 85 18.5 85 20.5 L85 47 C85 68 70 83 50 92 C30 83 15 68 15 47 L15 20.5 C15 18.5 16 17 18 17 L43 14 Z";
const SHIELD_IN = "M50 17 L55.5 21 L77 23.5 L77 47 C77 64 65 76.5 50 84 C35 76.5 23 64 23 47 L23 23.5 L44.5 21 Z";
const CREST = "M50 21 C63 21 79 26 83 34 L83 50 C83 69 69 83 50 91 C31 83 17 69 17 50 L17 34 C21 26 37 21 50 21 Z";
const CREST_IN = "M50 28 C61 28 73.5 32 76 38 L76 50 C76 65 65 76.5 50 83.5 C35 76.5 24 65 24 50 L24 38 C26.5 32 39 28 50 28 Z";

function Laurel({ side, color, dark, y0 = 88, y1 = 50, x0 = 50, spread = 34, n = 6 }) {
  // a branch of laurel leaves curving up one side
  const s = side === "L" ? -1 : 1, leaves = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.6) / n;
    const x = x0 + s * (8 + spread * Math.sin(t * Math.PI * 0.55)), y = y0 - (y0 - y1) * t;
    const ang = s * (25 + 50 * t);
    leaves.push(<ellipse key={i} cx={f1(x)} cy={f1(y)} rx="2.4" ry="5.6" fill={color} stroke={dark} strokeWidth=".6" transform={`rotate(${f1(ang)} ${f1(x)} ${f1(y)})`} />);
  }
  return <g>{leaves}</g>;
}

function Frame({ tier, g, still }) {
  const T = TIER[tier];
  const metal = `url(#${g}m)`, bevel = `url(#${g}bev)`, dark = T.stops[0];
  const flameA = still ? undefined : "ptet-flame-a", flameB = still ? undefined : "ptet-flame-b", flameC = still ? undefined : "ptet-flame-c";

  if (tier === "bronze") {
    const field = (fill, extra = {}) => <circle cx="50" cy="50" r="35" fill={fill} {...extra} />;
    return (
      <g>
        <circle cx="50" cy="51.5" r="46" fill="#000" opacity=".35" />
        <circle cx="50" cy="50" r="46" fill={metal} stroke={dark} strokeWidth="1.4" />
        {Array.from({ length: 72 }, (_, i) => {                        // milled edge
          const a = i * 5 * Math.PI / 180;
          return <line key={i} x1={f1(50 + 42.5 * Math.cos(a))} y1={f1(50 + 42.5 * Math.sin(a))} x2={f1(50 + 45.5 * Math.cos(a))} y2={f1(50 + 45.5 * Math.sin(a))} stroke={dark} strokeOpacity=".55" strokeWidth=".9" />;
        })}
        <circle cx="50" cy="50" r="42" fill="none" stroke={T.rim} strokeOpacity=".55" strokeWidth=".8" />
        <circle cx="50" cy="50" r="39.5" fill={bevel} stroke={dark} strokeWidth="1" />
        {pts(4, 37.3, 50, 50, -45).map(([x, y], i) => <g key={i}><circle cx={f1(x)} cy={f1(y)} r="1.9" fill={T.stops[3]} stroke={dark} strokeWidth=".6" /><circle cx={f1(x - .5)} cy={f1(y - .5)} r=".6" fill="#fff" opacity=".8" /></g>)}
        <Field g={g} T={T} shape={field} />
        <path d="M14 40 A37 37 0 0 1 66 13" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round" />
      </g>
    );
  }
  if (tier === "silver") {
    const outer = pts(6, 47.5), inner = pts(6, 37.5);
    const field = (fill, extra = {}) => <polygon points={poly(6, 35)} fill={fill} strokeLinejoin="round" {...extra} />;
    return (
      <g>
        <polygon points={poly(6, 47.5, 50, 51.5)} fill="#000" opacity=".35" />
        <polygon points={poly(6, 47.5)} fill={metal} stroke={dark} strokeWidth="1.4" strokeLinejoin="round" />
        {outer.map((p, i) => {                                         // bevelled facets, lit from the top left
          const q = outer[(i + 1) % 6], r = inner[(i + 1) % 6], s = inner[i];
          const light = [0.42, 0.22, -0.05, -0.28, -0.15, 0.3][i];
          return <polygon key={i} points={[p, q, r, s].map(v => v.map(f1).join(",")).join(" ")}
            fill={light > 0 ? "#fff" : "#000"} fillOpacity={Math.abs(light)} />;
        })}
        <polygon points={poly(6, 37.5)} fill="none" stroke={dark} strokeWidth="1" strokeLinejoin="round" />
        {outer.map(([x, y], i) => <g key={i}><circle cx={f1(50 + (x - 50) * .9)} cy={f1(50 + (y - 50) * .9)} r="2.2" fill={T.stops[3]} stroke={dark} strokeWidth=".6" /><circle cx={f1(50 + (x - 50) * .9 - .6)} cy={f1(50 + (y - 50) * .9 - .6)} r=".7" fill="#fff" /></g>)}
        <Field g={g} T={T} shape={field} />
      </g>
    );
  }
  if (tier === "gold") {
    const field = (fill, extra = {}) => <path d={SHIELD_IN} fill={fill} strokeLinejoin="round" {...extra} />;
    return (
      <g>
        <Laurel side="L" color="#5f8a3a" dark="#2d4a17" y0={92} y1={40} spread={30} n={6} />
        <Laurel side="R" color="#5f8a3a" dark="#2d4a17" y0={92} y1={40} spread={30} n={6} />
        <path d={SHIELD} transform="translate(0 1.8)" fill="#000" opacity=".35" />
        <path d={SHIELD} fill={metal} stroke={dark} strokeWidth="1.4" strokeLinejoin="round" />
        <path d={SHIELD} fill={bevel} opacity=".7" />
        <path d={SHIELD_IN} transform="translate(50 50) scale(1.07) translate(-50 -50)" fill="none" stroke={T.stops[3]} strokeOpacity=".7" strokeWidth="1" />
        {/* crown */}
        <path d="M34 15 L36 3 L43 9.5 L50 0.5 L57 9.5 L64 3 L66 15 Z" fill={metal} stroke={dark} strokeWidth="1.1" strokeLinejoin="round" />
        <rect x="34" y="12.5" width="32" height="4.2" rx="1.2" fill={metal} stroke={dark} strokeWidth=".9" />
        <circle cx="50" cy="5" r="2.3" fill="#d61f3c" stroke={dark} strokeWidth=".6" /><circle cx="49.3" cy="4.3" r=".7" fill="#fff" />
        <circle cx="36.2" cy="6.5" r="1.6" fill="#2a7de1" stroke={dark} strokeWidth=".5" /><circle cx="63.8" cy="6.5" r="1.6" fill="#2a7de1" stroke={dark} strokeWidth=".5" />
        {[40, 46, 54, 60].map(x => <circle key={x} cx={x} cy="14.6" r=".9" fill="#fff6cc" />)}
        <Field g={g} T={T} shape={field} />
      </g>
    );
  }
  if (tier === "master") {
    const S = starPts(8, 47, 36, 50, 52);
    const field = (fill, extra = {}) => <polygon points={poly(8, 33, 50, 52, -67.5)} fill={fill} strokeLinejoin="round" {...extra} />;
    const wing = s => (
      <g transform={s < 0 ? "translate(100 0) scale(-1 1)" : undefined}>
        {[0, 1, 2, 3].map(i => (
          <path key={i} d={`M${66 + i * 1.5} ${44 + i * 5} C${82 + i * 3} ${30 + i * 6} ${92 - i} ${22 + i * 8} ${98 - i * 3} ${18 + i * 9} C${90 - i * 2} ${36 + i * 6} ${82} ${44 + i * 5} ${70 + i} ${52 + i * 5} Z`}
            fill={metal} stroke={dark} strokeWidth=".8" opacity={1 - i * .08} />
        ))}
        {[0, 1, 2].map(i => <path key={"f" + i} d={`M${72 + i * 3} ${42 + i * 6} L${90 - i * 2} ${26 + i * 9}`} stroke="#fff" strokeOpacity=".45" strokeWidth=".7" />)}
      </g>
    );
    return (
      <g>
        <circle cx="50" cy="52" r="50" fill={`url(#${g}glow)`} className={still ? undefined : "ptet-glow"} />
        {wing(1)}{wing(-1)}
        <polygon points={S.map(v => v.map(f1).join(",")).join(" ")} transform="translate(0 1.8)" fill="#000" opacity=".35" />
        <polygon points={S.map(v => v.map(f1).join(",")).join(" ")} fill={metal} stroke={dark} strokeWidth="1.3" strokeLinejoin="round" />
        {S.map((p, i) => i % 2 === 0 && (                              // each point cut into a light and a dark facet
          <g key={i}>
            <polygon points={[p, S[(i + 1) % 16], [50, 52]].map(v => v.map(f1).join(",")).join(" ")} fill="#000" fillOpacity=".22" />
            <polygon points={[p, S[(i + 15) % 16], [50, 52]].map(v => v.map(f1).join(",")).join(" ")} fill="#fff" fillOpacity=".18" />
          </g>
        ))}
        <polygon points={poly(8, 35, 50, 52, -67.5)} fill="none" stroke={T.stops[3]} strokeOpacity=".8" strokeWidth="1" />
        <Field g={g} T={T} shape={field} />
        <polygon points="50,0.5 54.5,6 50,11.5 45.5,6" fill="#b48cff" stroke={dark} strokeWidth=".8" />
        <polygon points="50,0.5 54.5,6 50,6" fill="#fff" opacity=".55" />
      </g>
    );
  }
  // legendary
  const field = (fill, extra = {}) => <path d={CREST_IN} fill={fill} strokeLinejoin="round" {...extra} />;
  return (
    <g>
      <circle cx="50" cy="52" r="52" fill={`url(#${g}glow)`} className={still ? undefined : "ptet-glow"} />
      {/* flame crown: outer red, middle orange, inner yellow */}
      <path className={flameB} d="M15 38 C9 26 14 14 21 7 C21 16 25 19 30 22 C27 12 32 4 38 0 C38 9 42 13 46 16 C46 8 49 3 54 0 C54 7 58 11 61 15 C63 7 67 3 73 1 C72 10 75 15 79 20 C83 14 87 12 91 10 C88 20 88 30 85 38 Z" fill={`url(#${g}f1)`} />
      <path className={flameA} d="M22 36 C18 27 22 19 27 14 C27 21 30 24 34 26 C33 18 37 12 42 9 C42 16 45 19 49 22 C50 15 53 11 58 9 C57 16 60 20 64 23 C66 17 70 14 74 13 C72 21 74 28 78 34 Z" fill={`url(#${g}f2)`} />
      <path className={flameC} d="M31 34 C29 28 32 23 36 20 C36 25 39 27 42 28 C42 23 45 19 49 17 C49 22 52 25 55 27 C56 22 59 20 63 19 C61 25 63 29 67 33 Z" fill={`url(#${g}f3)`} />
      {!still && [[30, 18], [68, 14], [50, 8]].map(([x, y], i) => <circle key={i} className="ptet-ember" style={{ animationDelay: `${i * 0.5}s` }} cx={x} cy={y} r="1.1" fill="#ffd166" />)}
      <Laurel side="L" color="#e0a93a" dark="#6b4106" y0={94} y1={52} spread={33} n={6} />
      <Laurel side="R" color="#e0a93a" dark="#6b4106" y0={94} y1={52} spread={33} n={6} />
      <path d={CREST} transform="translate(0 1.8)" fill="#000" opacity=".4" />
      <path d={CREST} fill={metal} stroke={dark} strokeWidth="1.4" strokeLinejoin="round" />
      <path d={CREST} fill={bevel} opacity=".7" />
      <path d={CREST_IN} transform="translate(50 54) scale(1.08) translate(-50 -54)" fill="none" stroke={T.rim} strokeOpacity=".8" strokeWidth="1" />
      <Field g={g} T={T} shape={field} />
      <ellipse cx="50" cy="24.5" rx="3.8" ry="3" fill="#e01b2f" stroke="#5c0606" strokeWidth=".8" />
      <ellipse cx="49" cy="23.6" rx="1.2" ry=".8" fill="#fff" opacity=".85" />
    </g>
  );
}

const CLIP = {
  bronze: <circle cx="50" cy="50" r="35" />, silver: <polygon points={poly(6, 35)} />, gold: <path d={SHIELD_IN} />,
  master: <polygon points={poly(8, 33, 50, 52, -67.5)} />, legendary: <path d={CREST_IN} />,
};
// where the drawing sits in each frame's field (centre y, scale)
const ICON_POS = { bronze: [50, 1], silver: [50, 1], gold: [50.5, .92], master: [52, .9], legendary: [55, .86] };

export default function Emblem({ badge, tier, variant, size = 64, still = false, title }) {
  ensureStyle();
  const g = "b" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const T = TIER[tier] || TIER.bronze;
  const Icon = ICONS[badge] || ICONS.default;
  const s = T.stops;
  const [cy, sc] = ICON_POS[tier] || [50, 1];
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} style={{ display: "block", overflow: "visible" }}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`${g}m`} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor={s[3]} /><stop offset=".3" stopColor={s[2]} /><stop offset=".55" stopColor={s[1]} />
          <stop offset=".75" stopColor={s[2]} /><stop offset="1" stopColor={s[0]} />
        </linearGradient>
        <linearGradient id={`${g}bev`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".45" /><stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset=".7" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".35" />
        </linearGradient>
        <radialGradient id={`${g}field`} cx=".5" cy=".42" r=".7">
          <stop offset="0" stopColor={T.fieldHi || T.stops[1]} stopOpacity=".55" /><stop offset=".45" stopColor={T.inner} /><stop offset="1" stopColor="#000" />
        </radialGradient>
        <radialGradient id={`${g}sheen`} cx=".3" cy=".18" r=".75">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${g}f1`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#b3120a" /><stop offset="1" stopColor="#ff4a1c" /></linearGradient>
        <linearGradient id={`${g}f2`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff4a1c" /><stop offset="1" stopColor="#ff9d2b" /></linearGradient>
        <linearGradient id={`${g}f3`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ffb02e" /><stop offset="1" stopColor="#fff1a6" /></linearGradient>
        <radialGradient id={`${g}glow`} cx=".5" cy=".5" r=".5">
          <stop offset=".55" stopColor={T.glow || T.label} stopOpacity=".55" /><stop offset=".8" stopColor={T.glow || T.label} stopOpacity=".18" />
          <stop offset="1" stopColor={T.glow || T.label} stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${g}clip`}>{CLIP[tier]}</clipPath>
        {/* shared drawing paints (icons.jsx) */}
        <radialGradient id={`${g}ball`} cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#efe9df" /><stop offset="1" stopColor="#c9bfae" /></radialGradient>
        <linearGradient id={`${g}wood`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3d29a" /><stop offset=".5" stopColor="#d9a35c" /><stop offset="1" stopColor="#a8692b" /></linearGradient>
        <linearGradient id={`${g}leather`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e3a05c" /><stop offset=".55" stopColor="#b8672b" /><stop offset="1" stopColor="#7a3e14" /></linearGradient>
        <linearGradient id={`${g}dark`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7a5236" /><stop offset="1" stopColor="#3b2414" /></linearGradient>
        <linearGradient id={`${g}grass`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4fae4c" /><stop offset="1" stopColor="#2a7a2d" /></linearGradient>
        <linearGradient id={`${g}steel`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f4f6f8" /><stop offset=".5" stopColor="#b9c2cc" /><stop offset="1" stopColor="#6d7783" /></linearGradient>
        <linearGradient id={`${g}gold`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff1a8" /><stop offset=".5" stopColor="#f2c230" /><stop offset="1" stopColor="#b07a0a" /></linearGradient>
        <linearGradient id={`${g}fire`} x1="1" y1="0" x2="0" y2="0"><stop offset="0" stopColor="#fff1a6" /><stop offset=".35" stopColor="#ffb02e" /><stop offset=".7" stopColor="#ff4a1c" /><stop offset="1" stopColor="#ff4a1c" stopOpacity="0" /></linearGradient>
        <linearGradient id={`${g}zone`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" stopOpacity=".16" /><stop offset="1" stopColor="#ffffff" stopOpacity=".05" /></linearGradient>
      </defs>
      <Frame tier={tier} g={g} still={still} />
      <g transform={`translate(50 ${cy}) scale(${sc}) translate(-50 -50)`}>
        <Icon variant={variant} g={g} T={T} accent={tier === "legendary" ? "#ffd166" : T.rim} />
      </g>
    </svg>
  );
}
