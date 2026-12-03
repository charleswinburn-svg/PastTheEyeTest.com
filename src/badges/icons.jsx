import { useId } from "react";
// ═══════════════════════════════════════════════════════════
// BADGE DRAWINGS (viewBox 0 0 100 100, drawn in about 24..76). Full-colour illustrations: wood bats with grain and
// grip tape, leather gloves with laces, pocket and webbing, baseballs with red stitching. Props:
//   g       the emblem's id prefix (shared gradients: ball, wood, leather, dark, grass, steel, gold, fire, zone)
//   T       the tier (its colours), accent = the tier's highlight colour, variant = the badge variant
// ═══════════════════════════════════════════════════════════

const OL = "#1b120b";                 // outline for the drawings
const CREAM = "#fff6e6";
const RED = "#d8342c";
const f = v => (+v).toFixed(2);

function bez(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return [0, 1].map(k => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
}

// ── shared pieces ──
// A baseball: two seams curving in from the edges (as on a real ball), each with a row of
// V-shaped red stitches; small balls (or stitches={false}) keep bold seam lines only.
const SEAM_RED = "#c8271f";
export function Ball({ g, cx, cy, r, stitches = true }) {
  const seam = s => [[cx + s * r * .62, cy - r * .78], [cx + s * r * .12, cy - r * .32], [cx + s * r * .12, cy + r * .32], [cx + s * r * .62, cy + r * .78]];
  const vs = [];
  if (stitches && r >= 4.5) {
    const n = Math.max(4, Math.min(9, Math.round(r * .75))), k = r * .17;
    for (const s of [-1, 1]) {
      const P = seam(s);
      for (let i = 0; i < n; i++) {
        const t = .1 + .8 * i / (n - 1), [x, y] = bez(...P, t), [x2, y2] = bez(...P, Math.min(1, t + .01));
        const L = Math.hypot(x2 - x, y2 - y) || 1, ux = (x2 - x) / L, uy = (y2 - y) / L, nx = -uy, ny = ux;
        vs.push(<path key={`${s}${i}`} d={`M${f(x + nx * k - ux * k * .6)} ${f(y + ny * k - uy * k * .6)} L${f(x)} ${f(y)} L${f(x - nx * k - ux * k * .6)} ${f(y - ny * k - uy * k * .6)}`}
          fill="none" stroke={RED} strokeWidth={f(Math.max(.5, r * .075))} strokeLinecap="round" strokeLinejoin="round" />);
      }
    }
  }
  const seamW = Math.max(.7, r * (vs.length ? .07 : .11));
  const outline = Math.max(.8, r * .1);
  const clip = `${g}bc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <g>
      <clipPath id={clip}><circle cx={cx} cy={cy} r={f(r - outline / 2)} /></clipPath>
      <circle cx={cx} cy={cy} r={r} fill={`url(#${g}ball)`} />
      {/* shine first, so it sits under the seams (white over red turned pink) */}
      <ellipse cx={f(cx - r * .38)} cy={f(cy - r * .42)} rx={f(r * .24)} ry={f(r * .14)} fill="#fff" opacity=".8" transform={`rotate(-30 ${f(cx - r * .38)} ${f(cy - r * .42)})`} />
      {/* seams and stitches stay inside the ball (the end stitches used to poke out) */}
      <g clipPath={`url(#${clip})`}>
        {[-1, 1].map(s => { const P = seam(s).map(p => p.map(f).join(" ")); return <path key={s} d={`M${P[0]} C${P[1]} ${P[2]} ${P[3]}`} fill="none" stroke={SEAM_RED} strokeWidth={f(seamW)} strokeLinecap="round" />; })}
        {vs}
      </g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={OL} strokeWidth={f(outline)} />
    </g>
  );
}

// a bat from the knob (x1, y1) to the end of the barrel (x2, y2); w = barrel width
export function Bat({ g, x1, y1, x2, y2, w = 9 }) {
  const L = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  const h = w / 2, hh = w * .17;
  const body = `M0 ${-hh} L${L * .42} ${-hh} C${L * .62} ${-hh} ${L * .7} ${-h} ${L * .82} ${-h} L${L - h} ${-h} A${h} ${h} 0 0 1 ${L - h} ${h} L${L * .82} ${h} C${L * .7} ${h} ${L * .62} ${hh} ${L * .42} ${hh} L0 ${hh} Z`;
  return (
    <g transform={`translate(${f(x1)} ${f(y1)}) rotate(${f(ang)})`}>
      <path d={body} fill={`url(#${g}wood)`} stroke={OL} strokeWidth="1.3" strokeLinejoin="round" />
      {[-.45, 0, .4].map((k, i) => <path key={i} d={`M${f(L * .66)} ${f(k * h)} C${f(L * .78)} ${f(k * h - .6)} ${f(L * .88)} ${f(k * h + .5)} ${f(L - h * 1.2)} ${f(k * h)}`} stroke="#8a5420" strokeOpacity=".55" strokeWidth=".55" fill="none" />)}
      <path d={`M${f(L * .74)} ${f(-h * .62)} L${f(L - h * 1.1)} ${f(-h * .62)}`} stroke="#fff" strokeOpacity=".5" strokeWidth={f(h * .3)} strokeLinecap="round" />
      {[0, 1, 2, 3, 4].map(i => <path key={"t" + i} d={`M${f(L * (.05 + i * .055))} ${f(-hh - .2)} L${f(L * (.08 + i * .055))} ${f(hh + .2)}`} stroke="#222" strokeWidth={f(L * .03)} />)}
      <ellipse cx="0" cy="0" rx={f(w * .2)} ry={f(w * .36)} fill={`url(#${g}wood)`} stroke={OL} strokeWidth="1.2" />
    </g>
  );
}

// an open fielder's glove, palm side, in a 44 x 48 box (fingers up); webbing between the thumb and index finger
export function Glove({ g, x = 28, y = 26, s = 1, web = true }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M7 31 C3.5 23 4 13 7 7.5 C8.6 4.6 12.4 4.8 13 8 L19.5 4.6 C19.8 1.2 25 .8 25.5 4.4 L26 3 C26.6 -.4 31.6 -.4 32.1 3 L32.6 4.4 C33.4 1.4 38.2 1.9 38.2 5.4 L38.7 8.4 C39.8 5.8 43.4 6.8 43 10.4 L41.4 31 C40.9 40.5 34.6 46.6 25.5 47.4 C16 48 9 42.6 7 31 Z"
        fill={`url(#${g}leather)`} stroke={OL} strokeWidth="1.5" strokeLinejoin="round" />
      {web && (
        <g>
          <path d="M13 8 L19.5 4.6 L19 20.5 L14.2 22 Z" fill={`url(#${g}dark)`} stroke={OL} strokeWidth="1" strokeLinejoin="round" />
          {[8.6, 12.4, 16.2].map(yy => <path key={yy} d={`M13.3 ${yy} L19.3 ${yy - 2.4}`} stroke="#c88a52" strokeWidth="1.5" />)}
          {[15.2, 17.4].map(xx => <path key={xx} d={`M${xx} ${5.8 + (xx - 15.2) * .5} L${xx - .3} ${21.4 - (xx - 15.2) * .4}`} stroke="#c88a52" strokeWidth="1.5" />)}
          {[[15.2, 9.6], [17.4, 8.6], [15.1, 13.4], [17.3, 12.3], [15, 17.2], [17.2, 16.1]].map(([a, b], i) => (
            <path key={i} d={`M${a - .9} ${b - .9} L${a + .9} ${b + .9} M${a + .9} ${b - .9} L${a - .9} ${b + .9}`} stroke={CREAM} strokeWidth=".7" />
          ))}
        </g>
      )}
      {[[25.8, 4.2, 26.3, 23], [32.3, 4.4, 31.9, 23.5], [38.4, 8, 36.8, 25]].map(([a, b, c, d], i) => (
        <path key={i} d={`M${a} ${b} C${a + .4} ${b + 7} ${c} ${d - 7} ${c} ${d}`} stroke="#5e2f0e" strokeWidth="1.1" fill="none" />
      ))}
      <ellipse cx="27" cy="31" rx="10" ry="8.5" fill="#5e2f0e" opacity=".35" />
      <ellipse cx="25.5" cy="29.5" rx="5.5" ry="4" fill="#fff" opacity=".12" />
      {[[21, 3.2], [23, 2.2], [27.5, 1.4], [30, 1.3], [33.8, 3], [36.6, 3], [40, 7.6], [42.2, 8.8], [8.5, 6.4], [11.4, 5.9]].map(([a, b], i) => (
        <path key={"l" + i} d={`M${a - .7} ${b + .7} L${a + .7} ${b - .7}`} stroke={CREAM} strokeWidth="1" strokeLinecap="round" />
      ))}
      <path d="M9.5 34 C12 41 18 45 25.5 45.2 C33 45 38 40 39.4 33" stroke={CREAM} strokeWidth=".9" strokeDasharray="1.6 1.4" fill="none" />
      <path d="M12 41.5 C17 45 33 45.6 37.5 41" stroke={OL} strokeWidth="1" fill="none" opacity=".6" />
      <ellipse cx="25" cy="42.8" rx="3.4" ry="1.8" fill="#f2d9a6" stroke={OL} strokeWidth=".6" />
      <path d="M10 12 C9 17 9.2 23 10.6 28" stroke="#fff" strokeOpacity=".3" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </g>
  );
}

const Spark = ({ x, y, r = 6, color = "#ffe27a", n = 8 }) => (
  <g>
    {Array.from({ length: n }, (_, i) => {
      const a = i * 2 * Math.PI / n, l = i % 2 ? r * .55 : r;
      return <path key={i} d={`M${f(x + Math.cos(a) * r * .3)} ${f(y + Math.sin(a) * r * .3)} L${f(x + Math.cos(a) * l)} ${f(y + Math.sin(a) * l)}`} stroke={color} strokeWidth="1.6" strokeLinecap="round" />;
    })}
    <circle cx={x} cy={y} r={f(r * .28)} fill="#fff" />
  </g>
);
const Arrow = ({ x1, y1, x2, y2, color = CREAM, w = 2.6, head = 5 }) => {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = s => [x2 - head * Math.cos(a + s * .55), y2 - head * Math.sin(a + s * .55)];
  return (
    <g>
      <path d={`M${f(x1)} ${f(y1)} L${f(x2 - Math.cos(a) * head * .6)} ${f(y2 - Math.sin(a) * head * .6)}`} stroke={color} strokeWidth={w} strokeLinecap="round" />
      <path d={`M${f(p(1)[0])} ${f(p(1)[1])} L${f(x2)} ${f(y2)} L${f(p(-1)[0])} ${f(p(-1)[1])} Z`} fill={color} stroke={color} strokeWidth="1" strokeLinejoin="round" />
    </g>
  );
};
const Ribbon = ({ text, accent }) => (
  <g>
    <path d="M27 63 L73 63 L70.5 68.5 L73 74 L27 74 L29.5 68.5 Z" fill="#1b120b" opacity=".35" transform="translate(0 1)" />
    <path d="M27 62 L73 62 L70.5 67.5 L73 73 L27 73 L29.5 67.5 Z" fill={accent} stroke={OL} strokeWidth="1" strokeLinejoin="round" />
    <text x="50" y="70.6" textAnchor="middle" fontSize="8.4" fontWeight="900" fontFamily="Inter, Arial, sans-serif" fill={OL} letterSpacing=".6">{text}</text>
  </g>
);
// strike zone 3 x 3 with a highlighted area
function Zone({ x = 34, y = 27, w = 32, h = 38, hi = [], accent }) {
  const cw = w / 3, ch = h / 3;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="2" fill="#0b0f18" fillOpacity=".55" stroke={CREAM} strokeWidth="1.6" />
      {hi.map(([c, r, cs = 1, rs = 1], i) => <rect key={i} x={f(x + c * cw + .8)} y={f(y + r * ch + .8)} width={f(cs * cw - 1.6)} height={f(rs * ch - 1.6)} rx="1" fill={accent} fillOpacity=".75" />)}
      {[1, 2].map(i => <g key={i}><path d={`M${f(x + i * cw)} ${y} L${f(x + i * cw)} ${y + h}`} stroke={CREAM} strokeOpacity=".45" strokeWidth=".8" /><path d={`M${x} ${f(y + i * ch)} L${x + w} ${f(y + i * ch)}`} stroke={CREAM} strokeOpacity=".45" strokeWidth=".8" /></g>)}
    </g>
  );
}
const Plate = ({ x = 50, y = 74, w = 12 }) => (
  <path d={`M${x - w / 2} ${y - 3} L${x + w / 2} ${y - 3} L${x + w / 2} ${y} L${x} ${y + 3.5} L${x - w / 2} ${y} Z`} fill={CREAM} stroke={OL} strokeWidth="1" strokeLinejoin="round" />
);
const Base = ({ x, y, s = 6, fill = CREAM }) => (
  <g>
    <path d={`M${x} ${y - s} L${x + s} ${y} L${x} ${y + s} L${x - s} ${y} Z`} transform={`translate(0 ${s * .22})`} fill="#000" opacity=".35" />
    <path d={`M${x} ${y - s} L${x + s} ${y} L${x} ${y + s} L${x - s} ${y} Z`} fill={fill} stroke={OL} strokeWidth="1.1" strokeLinejoin="round" />
    <path d={`M${x} ${y - s * .6} L${x + s * .6} ${y}`} stroke="#fff" strokeWidth=".9" opacity=".8" />
  </g>
);
const Star = ({ x, y, r, fill, stroke = OL }) => {
  const p = Array.from({ length: 10 }, (_, i) => { const a = (-90 + i * 36) * Math.PI / 180, rr = i % 2 ? r * .45 : r; return `${f(x + rr * Math.cos(a))},${f(y + rr * Math.sin(a))}`; }).join(" ");
  return <polygon points={p} fill={fill} stroke={stroke} strokeWidth=".8" strokeLinejoin="round" />;
};

// ═══════════════════════════════════════════════════════════
export const ICONS = {
  default: ({ g }) => <Ball g={g} cx={50} cy={50} r={14} />,

  // ── hitting ──
  slugger: ({ g }) => (
    <g>
      <path d="M58 37 C64 31 70 28 76 27" stroke="#ffe27a" strokeOpacity=".6" strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M60 41 C66 36 71 34 76 34" stroke="#ffe27a" strokeOpacity=".35" strokeWidth="3" strokeLinecap="round" fill="none" />
      <Bat g={g} x1={27} y1={73} x2={62} y2={36} w={11} />
      <Spark x={60} y={34} r={9} />
      <Ball g={g} cx={70} cy={27} r={7.5} />
    </g>
  ),
  spray: ({ g, variant, accent }) => {
    const rays = { pull: [27, 33], middle: [50, 26], oppo: [73, 33] };
    const on = v => variant === "balanced" || variant === v;
    return (
      <g>
        <path d="M50 72 L23 45 C30 32 40 27 50 27 C60 27 70 32 77 45 Z" fill={`url(#${g}grass)`} stroke={OL} strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M50 72 L36 58 C40 52 45 50 50 50 C55 50 60 52 64 58 Z" fill="#c98a52" stroke={OL} strokeWidth=".9" />
        <path d="M50 66 L43 59 L50 52 L57 59 Z" fill="#4fae4c" stroke={CREAM} strokeWidth=".8" />
        {[[50, 52], [57, 59], [43, 59]].map(([x, y], i) => <rect key={i} x={x - 1.3} y={y - 1.3} width="2.6" height="2.6" fill={CREAM} transform={`rotate(45 ${x} ${y})`} />)}
        {Object.entries(rays).map(([k, [x, y]]) => (
          <g key={k}>
            <path d={`M50 69 L${x} ${y}`} stroke={on(k) ? accent : CREAM} strokeOpacity={on(k) ? 1 : .35} strokeWidth={on(k) ? 3.2 : 1.6} strokeLinecap="round" strokeDasharray={on(k) ? "0" : "2.5 2.5"} />
            {on(k) && <Ball g={g} cx={x} cy={y} r={4.6} stitches={false} />}
          </g>
        ))}
        <Plate x={50} y={71} w={8} />
      </g>
    );
  },
  bat_to_ball: ({ g }) => (
    <g>
      <Bat g={g} x1={25} y1={64} x2={63} y2={46} w={10.5} />
      <Spark x={59} y={44} r={9} />
      <Ball g={g} cx={67} cy={40} r={9} />
      <path d="M76 31 C79 28 81 27 83 26 M78 37 C81 36 83 35.5 85 35.5" stroke="#ffe27a" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".8" />
    </g>
  ),
  eagle_eye: ({ accent }) => (
    <g>
      <path d="M24 39 C34 29 50 27 64 31" stroke={OL} strokeWidth="3.4" fill="none" strokeLinecap="round" />
      <path d="M24 39 C34 29 50 27 64 31" stroke="#f4e2c6" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M22 52 C30 40 41 35 51 35 C62 35 72 41 79 52 C72 63 62 68 51 68 C41 68 30 63 22 52 Z" fill="#fbf7f0" stroke={OL} strokeWidth="1.6" />
      <circle cx="51" cy="51.5" r="13" fill="#c98a1c" stroke={OL} strokeWidth="1.3" />
      <circle cx="51" cy="51.5" r="13" fill="none" stroke="#7a4a06" strokeWidth="2.4" strokeOpacity=".5" />
      {Array.from({ length: 12 }, (_, i) => { const a = i * 30 * Math.PI / 180; return <path key={i} d={`M${f(51 + 7 * Math.cos(a))} ${f(51.5 + 7 * Math.sin(a))} L${f(51 + 11.5 * Math.cos(a))} ${f(51.5 + 11.5 * Math.sin(a))}`} stroke="#ffd27a" strokeOpacity=".6" strokeWidth=".8" />; })}
      <circle cx="51" cy="51.5" r="6.2" fill="#100a05" />
      <circle cx="47.5" cy="47.8" r="2.6" fill="#fff" />
      <circle cx="55" cy="55" r="1.1" fill="#fff" opacity=".8" />
      {[[26, 47, 21, 43], [33, 41.5, 30, 36.5], [42, 38, 41, 32.5], [60, 37.5, 62, 32.5], [69, 41, 73, 37]].map(([a, b, c, d], i) => <path key={i} d={`M${a} ${b} L${c} ${d}`} stroke={OL} strokeWidth="1.5" strokeLinecap="round" />)}
      <rect x="63" y="58" width="11" height="13" rx="1" fill="none" stroke={accent} strokeWidth="1.4" strokeDasharray="2 1.6" />
    </g>
  ),
  batted_ball: ({ g, variant, accent }) => (
    <g>
      <path d="M20 66 L80 66 L80 72 C70 74 30 74 20 72 Z" fill={`url(#${g}grass)`} stroke={OL} strokeWidth="1" />
      <path d="M20 66 L80 66" stroke="#9fe08a" strokeWidth="1" />
      <Bat g={g} x1={20} y1={66} x2={33} y2={53} w={6} />
      {variant === "fly" && <path d="M33 54 C40 18 63 16 72 48" stroke={accent} strokeWidth="2.6" strokeDasharray="3.5 2.6" fill="none" strokeLinecap="round" />}
      {variant === "liner" && <path d="M33 54 L71 37" stroke={accent} strokeWidth="2.8" strokeDasharray="3.5 2.6" strokeLinecap="round" />}
      {variant === "ground" && <path d="M33 56 C38 64 41 64 44 60 C47 56 49 56 52 61 C55 65 57 65 60 61 C62 58 64 58 66 62" stroke={accent} strokeWidth="2.6" strokeDasharray="3 2.4" fill="none" strokeLinecap="round" />}
      {!variant && <path d="M33 54 C40 22 63 20 72 48" stroke={accent} strokeWidth="2.6" strokeDasharray="3.5 2.6" fill="none" />}
      <Ball g={g} cx={variant === "liner" ? 74 : variant === "ground" ? 70 : 73} cy={variant === "liner" ? 35.5 : variant === "ground" ? 61 : 50} r={6} />
    </g>
  ),
  height: ({ g, variant, accent }) => {
    const hi = variant === "high" ? [[0, 0, 3, 1.5]] : variant === "low" ? [[0, 1.5, 3, 1.5]] : [[0, 0, 3, 1.5], [0, 1.5, 3, 1.5]];
    return (
      <g>
        <Zone x={33} y={26} w={34} h={42} hi={hi} accent={accent} />
        <path d="M31 47 L69 47" stroke={CREAM} strokeWidth="1.4" strokeDasharray="3 2" />
        {(variant === "high" || variant === "both" || !variant) && <Arrow x1={50} y1={42} x2={50} y2={30} color={CREAM} />}
        {(variant === "low" || variant === "both" || !variant) && <Arrow x1={50} y1={52} x2={50} y2={64} color={CREAM} />}
        <Ball g={g} cx={variant === "low" ? 61 : 61} cy={variant === "low" ? 61 : 33} r={5.2} />
        <Plate x={50} y={75} w={14} />
      </g>
    );
  },
  side: ({ g, variant, accent }) => {
    const hi = variant === "inner" ? [[0, 0, 1.5, 3]] : variant === "outer" ? [[1.5, 0, 1.5, 3]] : [[0, 0, 1.5, 3], [1.5, 0, 1.5, 3]];
    return (
      <g>
        <Zone x={31} y={27} w={38} h={38} hi={hi} accent={accent} />
        <path d="M50 25 L50 67" stroke={CREAM} strokeWidth="1.4" strokeDasharray="3 2" />
        {(variant === "inner" || variant === "both" || !variant) && <Arrow x1={46} y1={46} x2={34} y2={46} color={CREAM} />}
        {(variant === "outer" || variant === "both" || !variant) && <Arrow x1={54} y1={46} x2={66} y2={46} color={CREAM} />}
        <Ball g={g} cx={variant === "outer" ? 62 : 38} cy={34} r={5} />
        <Plate x={50} y={74} w={18} />
      </g>
    );
  },
  // Dead Red: a fastball on fire, centred on a red bullseye, met square by the barrel
  dead_red: ({ g }) => (
    <g>
      <circle cx="58" cy="44" r="19" fill="#7a0f0c" fillOpacity=".55" stroke="#ff4a3a" strokeWidth="2.2" />
      <circle cx="58" cy="44" r="12.5" fill="none" stroke="#ff4a3a" strokeWidth="2" />
      <path d="M58 21 L58 27 M58 61 L58 67 M35 44 L41 44 M75 44 L81 44" stroke="#ff4a3a" strokeWidth="2" strokeLinecap="round" />
      <path d="M86 30 C78 32 72 36 66 42 C72 40 76 42 80 44 C76 46 72 49 67 50 C74 52 80 56 86 60 C78 62 70 58 62 51 Z" fill={`url(#${g}fire)`} stroke={OL} strokeWidth=".6" strokeOpacity=".4" />
      <path d="M80 38 C74 40 70 43 66 46 C70 47 73 49 76 52 C71 51 67 49 63 48 Z" fill="#fff1a6" opacity=".85" />
      <Bat g={g} x1={24} y1={76} x2={56} y2={52} w={10} />
      <Spark x={52} y={47} r={7} color="#ffe27a" />
      <Ball g={g} cx={60} cy={44} r={8} />
    </g>
  ),
  // Spin Savant: a breaking ball dropping off a dotted path, spin arrows round it, the bat staying through it
  spin_savant: ({ g, accent }) => (
    <g>
      <path d="M80 22 C66 22 58 28 56 38" stroke={accent} strokeWidth="2.6" strokeDasharray="3.4 2.6" fill="none" strokeLinecap="round" />
      {[[76, 22.4], [68, 24], [61.5, 28.5]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2.2 + i * .7} fill={CREAM} opacity={.22 + i * .14} />)}
      <path d="M44.5 36 C47 28 58 26 64 33" stroke={CREAM} strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M61.5 29.6 L64.4 33.6 L59.6 34.6" stroke={CREAM} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M68 50 C66 58 55 61 49 55" stroke={CREAM} strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M51.6 58.6 L48.6 54.6 L53.4 53.6" stroke={CREAM} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Ball g={g} cx={56} cy={45} r={10} />
      <Bat g={g} x1={22} y1={62} x2={72} y2={70} w={9} />
      <Spark x={58} y={61} r={6} />
    </g>
  ),
  // Changeup Crusher: a slow pitch (ghost trail, floating) caught out front and crushed, the ball cracking
  changeup_crusher: ({ g, accent }) => (
    <g>
      {[[80, 30, .16], [72, 33, .26], [64, 36.5, .38]].map(([x, y, o], i) => <circle key={i} cx={x} cy={y} r={7.5} fill={CREAM} opacity={o} />)}
      <path d="M74 22 C76 20 78 24 80 22 M64 26 C66 24 68 28 70 26" stroke={accent} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <Bat g={g} x1={24} y1={74} x2={58} y2={42} w={11} />
      {[[38, 32, 30, 24], [44, 28, 41, 18], [36, 40, 26, 38]].map(([a, b, c, d], i) => <path key={i} d={`M${a} ${b} L${c} ${d}`} stroke="#ffe27a" strokeWidth="2.4" strokeLinecap="round" />)}
      <Ball g={g} cx={52} cy={40} r={9.5} />
      <path d="M47 33.5 L50.5 38 L48 41 L52.5 45.5 L51 48" stroke={OL} strokeWidth="1.3" fill="none" strokeLinejoin="round" />
      <Spark x={44} y={46} r={6.5} />
    </g>
  ),
  hitting_mastery: ({ g }) => (
    <g>
      <Bat g={g} x1={28} y1={74} x2={68} y2={40} w={9} />
      <Bat g={g} x1={72} y1={74} x2={32} y2={40} w={9} />
      <path d="M31 36 L35 20 L43 28 L50 15 L57 28 L65 20 L69 36 Z" fill={`url(#${g}gold)`} stroke={OL} strokeWidth="1.3" strokeLinejoin="round" />
      <rect x="31" y="34" width="38" height="6" rx="1.5" fill={`url(#${g}gold)`} stroke={OL} strokeWidth="1.1" />
      <circle cx="50" cy="37" r="2.2" fill="#d61f3c" stroke={OL} strokeWidth=".6" />
      <circle cx="40" cy="37" r="1.6" fill="#2a7de1" stroke={OL} strokeWidth=".5" /><circle cx="60" cy="37" r="1.6" fill="#2a7de1" stroke={OL} strokeWidth=".5" />
      {[[35, 20], [50, 15], [65, 20]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2" fill="#fff6cc" stroke={OL} strokeWidth=".6" />)}
      <Ball g={g} cx={50} cy={57} r={8} />
    </g>
  ),

  flawless: ({ g }) => {
    // brilliant-cut diamond (crown facets on top, pavilion facets below), a baseball at its heart, six stars around it
    const crown = [[30, 38], [38, 28], [50, 25], [62, 28], [70, 38]];
    const tip = [50, 76];
    const facet = (pts, fill, o = 1) => <polygon points={pts.map(p => p.join(",")).join(" ")} fill={fill} fillOpacity={o} stroke="#2a5f86" strokeWidth=".7" strokeLinejoin="round" />;
    return (
      <g>
        {Array.from({ length: 6 }, (_, i) => {
          const a = (-90 + i * 60) * Math.PI / 180;
          return <Star key={i} x={50 + 30 * Math.cos(a)} y={51 + 30 * Math.sin(a)} r={4.2} fill={`url(#${g}gold)`} />;
        })}
        <polygon points="30,38 38,28 62,28 70,38 50,76" transform="translate(1.5 2)" fill="#000" opacity=".35" />
        {/* crown (top) facets */}
        {facet([[30, 38], [38, 28], [44, 38]], "#e9f8ff")}
        {facet([[38, 28], [50, 25], [44, 38]], "#b9e6ff")}
        {facet([[50, 25], [62, 28], [56, 38]], "#d6f1ff")}
        {facet([[50, 25], [56, 38], [44, 38]], "#ffffff")}
        {facet([[62, 28], [70, 38], [56, 38]], "#8fd3ff")}
        {/* pavilion (bottom) facets */}
        {facet([[30, 38], [44, 38], tip], "#8fd3ff")}
        {facet([[44, 38], [56, 38], tip], "#c9ecff")}
        {facet([[56, 38], [70, 38], tip], "#5bb6f0")}
        <polyline points={crown.map(p => p.join(",")).join(" ") + ` ${tip.join(",")} 30,38`} fill="none" stroke={OL} strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M30 38 L70 38" stroke={OL} strokeWidth="1" />
        <Ball g={g} cx={50} cy={48} r={8} />
        <path d="M33 33 L36 31" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        <Star x={64} y={24} r={3.2} fill="#fff" stroke="none" />
        <Star x={33} y={58} r={2.4} fill="#fff" stroke="none" />
      </g>
    );
  },

  // ── baserunning ──
  base_thief: ({ g, accent }) => (
    <g>
      {[[26, 38, 44], [22, 46, 42], [27, 54, 40]].map(([x, y, x2], i) => <path key={i} d={`M${x} ${y} L${x2} ${y}`} stroke={CREAM} strokeOpacity={.9 - i * .2} strokeWidth="2.4" strokeLinecap="round" />)}
      {[[58, 66, 5.5], [66, 68, 4.5], [52, 69, 4], [72, 63, 3.5]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#c99a6a" opacity=".75" stroke={OL} strokeWidth=".6" />)}
      <Base x={62} y={56} s={11} />
      <path d="M38 58 C42 50 48 46 56 45" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M52 41 L58 45 L52 49.5" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 63 L46 63 C49 63 50 65 48 67 L32 67 C29 67 28 63 30 63 Z" fill="#20252e" stroke={OL} strokeWidth="1" />
      {[33, 37, 41, 45].map(x => <path key={x} d={`M${x} 67 L${x - .8} 69.5`} stroke="#c8ced6" strokeWidth="1.2" />)}
    </g>
  ),
  extra_base: ({ g, accent }) => (
    <g>
      <path d="M30 70 C30 46 44 34 68 32" stroke={accent} strokeWidth="2.6" strokeDasharray="3.5 2.6" fill="none" strokeLinecap="round" />
      <Base x={30} y={64} s={9} />
      <Base x={68} y={36} s={9} fill={accent} />
      <path d="M57 26 L69 31.5 L60 40" stroke={CREAM} strokeWidth="2.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <text x="30" y="80" textAnchor="middle" fontSize="7" fontWeight="900" fontFamily="Inter, Arial" fill={CREAM}>1B</text>
      <text x="68" y="52" textAnchor="middle" fontSize="7" fontWeight="900" fontFamily="Inter, Arial" fill={CREAM}>2B</text>
    </g>
  ),

  // ── fielding ──
  // Strike Stealer: a round catcher's mitt framing a pitch at the edge of the zone
  strike_stealer: ({ g, accent }) => (
    <g>
      <rect x="22" y="22" width="34" height="34" rx="1.5" fill="none" stroke={CREAM} strokeOpacity=".7" strokeWidth="1.4" strokeDasharray="3 2.2" />
      <circle cx="51" cy="57" r="21" fill={`url(#${g}dark)`} stroke={OL} strokeWidth="1.5" />
      {Array.from({ length: 18 }, (_, i) => {
        const a = (i * 20 - 80) * Math.PI / 180, x = 51 + 21 * Math.cos(a), y = 57 + 21 * Math.sin(a);
        return <path key={i} d={`M${f(x - 1.1 * Math.cos(a + .7))} ${f(y - 1.1 * Math.sin(a + .7))} L${f(x + 1.1 * Math.cos(a + .7))} ${f(y + 1.1 * Math.sin(a + .7))}`} stroke={CREAM} strokeWidth="1.2" strokeLinecap="round" />;
      })}
      <circle cx="51" cy="57" r="14.5" fill={`url(#${g}leather)`} stroke={OL} strokeWidth="1.1" />
      <circle cx="51" cy="58" r="8.5" fill="#5e2f0e" opacity=".4" />
      <path d="M40 50 C43 45 47 43 51 43" stroke="#fff" strokeOpacity=".25" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      <Ball g={g} cx={52} cy={55} r={7.5} />
      <path d="M22 30 L28 22" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M22 22 L22 30 L30 30" stroke={accent} strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" transform="rotate(180 26 26)" />
    </g>
  ),
  rocket_arm: ({ g }) => (
    <g>
      <path d="M36 64 C30 70 25 74 20 77 C22 71 26 66 31 59 Z" fill={`url(#${g}fire)`} />
      <path d="M38 66 C34 72 31 76 27 80" stroke="#ffb02e" strokeWidth="2.4" strokeLinecap="round" opacity=".8" />
      <path d="M33 60 C30 64 27 66 24 67" stroke="#ff7a1c" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      <g transform="rotate(45 52 46)">
        <path d="M52 18 C60 26 62 40 61 56 L43 56 C42 40 44 26 52 18 Z" fill={`url(#${g}steel)`} stroke={OL} strokeWidth="1.4" />
        <path d="M52 18 C56 22 58.5 27 59.6 32 L44.4 32 C45.5 27 48 22 52 18 Z" fill="#d8342c" stroke={OL} strokeWidth="1.1" />
        <circle cx="52" cy="41" r="4.6" fill="#7fd0ff" stroke={OL} strokeWidth="1.2" /><circle cx="50.6" cy="39.6" r="1.4" fill="#fff" />
        <path d="M43 50 L36 60 L43 58 Z M61 50 L68 60 L61 58 Z" fill="#d8342c" stroke={OL} strokeWidth="1" strokeLinejoin="round" />
        <rect x="46" y="56" width="12" height="4" rx="1" fill="#555" stroke={OL} strokeWidth=".9" />
        <path d="M47 24 C46 33 46 44 46.5 54" stroke="#fff" strokeOpacity=".6" strokeWidth="1.3" fill="none" />
      </g>
      <Ball g={g} cx={73} cy={27} r={6} />
    </g>
  ),
  brick_wall: ({ g }) => (
    <g>
      {[0, 1, 2, 3, 4].map(r => [0, 1, 2, 3].map(c => {
        const off = r % 2 ? -6 : 0, x = 22 + c * 14 + off, y = 24 + r * 9.4;
        if (x < 18 || x > 70) return null;
        const w = Math.min(13, 78 - x);
        return <g key={`${r}${c}`}><rect x={x} y={y} width={w} height="8.4" rx="1" fill={(r + c) % 3 ? "#b4482c" : "#9c3a22"} stroke={OL} strokeWidth=".9" />
          <path d={`M${x + 1} ${y + 1.4} L${x + w - 1} ${y + 1.4}`} stroke="#e98a63" strokeOpacity=".6" strokeWidth=".9" /></g>;
      }))}
      <rect x="20" y="23" width="58" height="48" fill="none" stroke={OL} strokeWidth="1.2" rx="1.5" />
      <Ball g={g} cx={45} cy={50} r={8.5} />
      {[[33, 38, 37, 43], [32, 59, 36, 55], [57, 37, 53, 42], [58, 60, 54, 56]].map(([a, b, c, d], i) => <path key={i} d={`M${a} ${b} L${c} ${d}`} stroke="#ffe27a" strokeWidth="1.8" strokeLinecap="round" />)}
    </g>
  ),
  soft_hands: ({ g }) => (
    <g>
      {/* a first baseman scooping a low throw out of the dirt */}
      <path d="M18 72 C30 76 70 76 82 72 L82 77 L18 77 Z" fill="#c98a52" stroke={OL} strokeWidth="1" />
      {[[62, 66, 2.2], [68, 63, 1.6], [57, 63.5, 1.4], [72, 67, 1.3]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#d9a06a" stroke={OL} strokeWidth=".4" />)}
      <path d="M40 30 C48 32 54 40 56 50" stroke={CREAM} strokeWidth="1.6" strokeDasharray="2.4 2" fill="none" />
      <g transform="rotate(-62 46 54)"><Glove g={g} x={25} y={30} s={.9} /></g>
      <Ball g={g} cx={58} cy={57} r={7} />
    </g>
  ),
  fielding_drs: ({ g, accent }) => <g><Glove g={g} x={30} y={21} s={.92} /><Ribbon text="DRS" accent={accent} /></g>,
  fielding_oaa: ({ g, accent }) => <g><Glove g={g} x={30} y={21} s={.92} /><Ribbon text="OAA" accent={accent} /></g>,
  fielding_drp: ({ g, accent }) => <g><Glove g={g} x={30} y={21} s={.92} /><Ribbon text="DRP" accent={accent} /></g>,
  dp_master: ({ g, accent }) => (
    <g>
      <path d="M50 74 L24 48 L50 22 L76 48 Z" fill="#c98a52" fillOpacity=".35" stroke={CREAM} strokeOpacity=".5" strokeWidth="1" />
      <Base x={50} y={24} s={6.5} />
      <Base x={74} y={48} s={6.5} />
      <Base x={26} y={48} s={6.5} />
      <path d="M33 42 C38 31 43 27 47 26" stroke={accent} strokeWidth="2.8" fill="none" strokeLinecap="round" />
      <path d="M43.5 23.2 L48 26 L44.2 29.8" stroke={accent} strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M54 27 C61 30 66 36 69 42" stroke={accent} strokeWidth="2.8" fill="none" strokeLinecap="round" />
      <path d="M65.6 41.6 L69.6 43.8 L71 39.4" stroke={accent} strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <text x="50" y="60" textAnchor="middle" fontSize="9" fontWeight="900" fontFamily="Inter, Arial" fill={CREAM}>6·4·3</text>
      <Ball g={g} cx={50} cy={70} r={5} stitches={false} />
    </g>
  ),
  of_range: ({ g, accent }) => (
    <g>
      <path d="M50 76 L18 44 C26 30 38 24 50 24 C62 24 74 30 82 44 Z" fill={`url(#${g}grass)`} stroke={OL} strokeWidth="1.2" />
      {[0, 1, 2].map(i => <path key={i} d={`M${23 + i * 3} ${48 + i * 3} C${32 + i * 3} ${36 + i * 3} ${42} ${32 + i * 2} ${50} ${32 + i * 2} C${58} ${32 + i * 2} ${68 - i * 3} ${36 + i * 3} ${77 - i * 3} ${48 + i * 3}`} stroke="#3f9a40" strokeWidth="2.6" fill="none" opacity=".7" />)}
      <circle cx="50" cy="52" r="15" fill={accent} fillOpacity=".18" stroke={accent} strokeWidth="1.5" strokeDasharray="3 2.2" />
      {[[50, 52, 36, 40], [50, 52, 64, 40], [50, 52, 50, 35], [50, 52, 35, 58], [50, 52, 65, 58]].map(([a, b, c, d], i) => <Arrow key={i} x1={a} y1={b} x2={c} y2={d} color={CREAM} w={2} head={4} />)}
      <circle cx="50" cy="52" r="3.4" fill={CREAM} stroke={OL} strokeWidth="1" />
      <Ball g={g} cx={68} cy={32} r={4.4} stitches={false} />
    </g>
  ),
  of_arm: ({ g, accent }) => (
    <g>
      <path d="M22 66 C34 44 50 34 66 32" stroke={`url(#${g}fire)`} strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M26 64 C36 47 50 38 64 35" stroke="#fff3c4" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity=".8" />
      <Ball g={g} cx={68} cy={32} r={8.5} />
      <Base x={30} y={68} s={6} fill={accent} />
      {[[50, 26, 58, 24], [45, 30, 52, 28.5]].map(([a, b, c, d], i) => <path key={i} d={`M${a} ${b} L${c} ${d}`} stroke="#ffe27a" strokeWidth="1.6" strokeLinecap="round" />)}
    </g>
  ),
  jump: ({ g }) => (
    <g>
      {[[22, 36, 34], [20, 46, 32], [24, 56, 34]].map(([x, y, x2], i) => <path key={i} d={`M${x} ${y} L${x2} ${y}`} stroke={CREAM} strokeOpacity={.85 - i * .2} strokeWidth="2.4" strokeLinecap="round" />)}
      <path d="M56 17 L36 50 L50 50 L42 79 L68 41 L54 41 L63 17 Z" transform="translate(1.5 1.5)" fill="#000" opacity=".35" />
      <path d="M56 17 L36 50 L50 50 L42 79 L68 41 L54 41 L63 17 Z" fill={`url(#${g}gold)`} stroke={OL} strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M57 20.5 L41 47.5" stroke="#fff" strokeOpacity=".75" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  ),
  spectacular: ({ g }) => (
    <g>
      <g transform="rotate(-28 50 50)"><Glove g={g} x={27} y={24} s={.92} /></g>
      <Ball g={g} cx={53} cy={33} r={6.5} />
      <Star x={74} y={28} r={6.5} fill="#ffd23f" />
      <Star x={79} y={44} r={4.2} fill="#ffd23f" />
      <Star x={24} y={30} r={4} fill="#ffd23f" />
      <Star x={70} y={66} r={3.4} fill="#ffd23f" />
      <Star x={28} y={70} r={3.2} fill="#ffd23f" />
    </g>
  ),

  // ── pitching ──
  contact_suppressor: ({ g }) => (
    <g>
      <path d="M36 42 L36 34 C36 22 64 22 64 34 L64 42" fill="none" stroke={OL} strokeWidth="6.5" />
      <path d="M36 42 L36 34 C36 22 64 22 64 34 L64 42" fill="none" stroke={`url(#${g}steel)`} strokeWidth="4.2" />
      <rect x="28" y="40" width="44" height="34" rx="5" fill={`url(#${g}gold)`} stroke={OL} strokeWidth="1.5" />
      <rect x="31" y="43" width="38" height="4" rx="2" fill="#fff" opacity=".35" />
      <Ball g={g} cx={50} cy={57} r={9.5} />
      <path d="M50 66 L50 70" stroke={OL} strokeWidth="2.2" strokeLinecap="round" />
    </g>
  ),
  whiffs: ({ g, accent }) => (
    <g>
      <path d="M22 34 C34 24 52 22 66 28 C76 32 79 40 74 45 C69 50 61 46 63 40" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M22 46 C32 40 44 39 54 42" stroke={CREAM} strokeOpacity=".8" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M24 56 C34 52 44 52 52 55" stroke={CREAM} strokeOpacity=".55" strokeWidth="2" fill="none" strokeLinecap="round" />
      <Bat g={g} x1={30} y1={74} x2={76} y2={58} w={8} />
      <Ball g={g} cx={48} cy={67} r={6} />
      <text x="70" y="78" textAnchor="middle" fontSize="12" fontWeight="900" fontFamily="Inter, Arial" fill={CREAM} stroke={OL} strokeWidth=".8">K</text>
    </g>
  ),
  stuff: ({ g, accent }) => (
    <g>
      <path d="M26 44 C28 28 42 20 56 22" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M52 17 L58 22 L51.5 26.5" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M74 56 C72 72 58 80 44 78" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M48 83 L42 78 L48.5 73.5" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Ball g={g} cx={50} cy={50} r={16} />
      {[[30, 66], [70, 32], [28, 30]].map(([x, y], i) => <Star key={i} x={x} y={y} r={3} fill="#fff3c4" stroke="none" />)}
    </g>
  ),
  command: ({ g, accent }) => (
    <g>
      <Zone x={30} y={26} w={40} h={46} hi={[[2, 0]]} accent={accent} />
      <circle cx="63.3" cy="33.7" r="9" fill="none" stroke="#ff5a4a" strokeWidth="1.8" />
      <circle cx="63.3" cy="33.7" r="4.5" fill="none" stroke="#ff5a4a" strokeWidth="1.4" />
      <path d="M63.3 21 L63.3 27 M63.3 40.5 L63.3 46.5 M50.5 33.7 L56.5 33.7 M70 33.7 L76 33.7" stroke="#ff5a4a" strokeWidth="1.8" strokeLinecap="round" />
      <Ball g={g} cx={63.3} cy={33.7} r={3.6} stitches={false} />
    </g>
  ),
  deception: ({ accent }) => (
    <g>
      <path d="M18 42 C28 34 40 36 50 43 C60 36 72 34 82 42 C82 56 74 64 64 64 C57 64 53 59 50 55 C47 59 43 64 36 64 C26 64 18 56 18 42 Z" fill="#1f1530" stroke={OL} strokeWidth="1.5" />
      <path d="M18 42 C28 34 40 36 50 43 C60 36 72 34 82 42" stroke={accent} strokeWidth="1.8" fill="none" />
      <path d="M28 49 C31 45 38 45 41 49 C38 53 31 53 28 49 Z M59 49 C62 45 69 45 72 49 C69 53 62 53 59 49 Z" fill="#0a0612" stroke={accent} strokeWidth="1.2" />
      <circle cx="34.5" cy="49" r="1.6" fill="#fff" /><circle cx="65.5" cy="49" r="1.6" fill="#fff" />
      <path d="M22 44 C30 40 38 41 44 45" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" fill="none" />
      <path d="M82 42 C88 40 91 44 89 48 M18 42 C12 40 9 44 11 48" stroke={accent} strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {[[36, 72], [50, 75], [64, 72]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.8" fill={accent} opacity={.9 - i * .25} />)}
    </g>
  ),
  fb_mastery: ({ g }) => (
    <g>
      <path d="M58 50 C44 36 30 34 18 38 C26 42 30 45 32 50 C30 55 26 58 18 62 C30 66 44 64 58 50 Z" fill={`url(#${g}fire)`} />
      <path d="M56 50 C46 43 38 42 30 44 C35 47 36 49 36 50 C36 51 35 53 30 56 C38 58 46 57 56 50 Z" fill="#fff1a6" opacity=".85" />
      <Ball g={g} cx={64} cy={50} r={12.5} />
      {[[24, 30, 34, 33], [22, 70, 32, 67]].map(([a, b, c, d], i) => <path key={i} d={`M${a} ${b} L${c} ${d}`} stroke="#ffb02e" strokeWidth="1.8" strokeLinecap="round" />)}
    </g>
  ),
  bb_mastery: ({ g, accent }) => (
    <g>
      <path d="M22 26 C44 22 58 30 62 48" stroke={accent} strokeWidth="2.8" strokeDasharray="3.6 2.6" fill="none" strokeLinecap="round" />
      {[[30, 25], [41, 25.6], [51, 30], [58, 38]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2.2 + i * .5} fill={CREAM} opacity={.25 + i * .15} />)}
      <Ball g={g} cx={62} cy={60} r={12} />
      <path d="M48 70 C46 77 52 83 60 82" stroke={accent} strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M57.5 79 L61 82.2 L57.2 85" stroke={accent} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M76 52 C80 58 79 66 74 70" stroke={accent} strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </g>
  ),
  os_mastery: ({ g, accent }) => (
    <g>
      {[[28, 38, .18], [38, 42, .3], [48, 46, .45]].map(([x, y, o], i) => <g key={i} opacity={o}><circle cx={x} cy={y} r={9} fill={CREAM} /></g>)}
      <Ball g={g} cx={60} cy={51} r={12} />
      <path d="M22 66 C27 61 32 71 37 66 C42 61 47 71 52 66 C57 61 62 71 67 66" stroke={accent} strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <path d="M72 30 L72 38 M77 30 L77 38" stroke={CREAM} strokeWidth="2.6" strokeLinecap="round" />
    </g>
  ),
};
