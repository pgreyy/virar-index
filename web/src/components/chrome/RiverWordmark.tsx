"use client";
// "River landing" for the intro wordmark. Everything lives in ONE svg, in the coordinate system of
// virar-wordmark.svg (the letters group at translate(56, 1)): each falling letter is its own path from that svg, and
// the splash and crossbar use the same coordinates, so the landed letters match the real wordmark exactly at any
// width. Motion is driven frame by frame through SVG attributes (no CSS transforms inside the svg, which browsers
// scale inconsistently). The water itself is the 3D point field in the intro scene (components/sculpture/water.ts),
// which gets a ring wave each time a letter lands (IntroCurtain reads LETTERS, landAt and BASELINE_FRACTION).
// Times from intro start:
//  1.3 s  V I R A R drop one by one from ~60px above, 110 ms apart: 320 ms ease-in fall to 4px below the waterline,
//         settle back over 300 ms; the A drops without its crossbar
//  right after the last R lands: a small splash rises from the crest under the A (7 droplets arc up and fall) while
//         one droplet's path draws an upward swoosh (400 ms) that ends on the crossbar's centerline and crossfades
//         into the real crossbar path (last 150 ms)
// Under reduced motion: the complete wordmark, static.
import { useEffect, useRef } from "react";
import { LETTER_DX, WORD, WORD_BOUNDS, mapped } from "@/components/Logo";

// Positions come from the wordmark file: the letters group sits at translate(56, 1) and each letter carries the file's
// tracking offset (LETTER_DX), so the landed letters sit exactly where virar-wordmark.svg draws them.
const GX = 56; // the letters group's x translate (outer = inner + 56)
// outer (viewBox) coordinates: the letters' bounds plus a 4-unit margin; room above for the drop, below for the splash
export const VB = { x: GX + WORD_BOUNDS.x0 - 4, y: -12, w: WORD_BOUNDS.x1 - WORD_BOUNDS.x0 + 8, h: 62 };
const BASE_Y = 40; // letter baseline (outer)
const PX = VB.w / 560; // user units per CSS pixel at a typical wordmark width
const DROP = 60 * PX, OVERSHOOT = 4 * PX;
/** Letter centers in outer x, from the file's letter centers plus its tracking offsets (used for the water impacts). */
export const LETTERS = [
  { id: "V", cx: GX + 20.3 + LETTER_DX.v }, { id: "I", cx: GX + 49.7 + LETTER_DX.i }, { id: "R1", cx: GX + 81 + LETTER_DX.r1 },
  { id: "A", cx: GX + 123.4 + LETTER_DX.a }, { id: "R2", cx: GX + 164 + LETTER_DX.r2 },
] as const;
// inside the letters group (inner coordinates = outer minus (56, 1)); the splash and crossbar follow the A's offset
const A_X = 123.4 + LETTER_DX.a, WATER_IN = BASE_Y - 1 + 0.6;
const sx = (x: number) => (x + LETTER_DX.bar).toFixed(2);
const SWOOSH = `M${sx(122.6)} 40.4 C ${sx(116.6)} 39.2, ${sx(109.2)} 35.4, ${sx(112.3)} 31.1 L ${sx(133.1)} 27.3`; // ends on the crossbar's centerline

export const RIVER = { DROP_AT: 1300, STAGGER: 110, FALL: 320, SETTLE: 300, SPLASH_DELAY: 40, SWOOSH: 400 };
const LAST_LAND = RIVER.DROP_AT + 4 * RIVER.STAGGER + RIVER.FALL;
const SPLASH_AT = LAST_LAND + RIVER.SPLASH_DELAY;
/** When the clean wordmark is complete (splash done). The hold starts here. */
export const RIVER_DONE_AT = SPLASH_AT + RIVER.SWOOSH;
/** Where the baseline (the waterline) sits, as a fraction of the svg's height. */
export const BASELINE_FRACTION = (BASE_Y - VB.y) / VB.h;
/** Landing time (ms from intro start) of letter i. */
export const landAt = (i: number) => RIVER.DROP_AT + i * RIVER.STAGGER + RIVER.FALL;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

export function RiverWordmark({ reduced }: { reduced: boolean }) {
  const root = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = root.current;
    if (!svg) return;
    const letters = LETTERS.map((l) => svg.querySelector<SVGGElement>(`.rw-${l.id}`)!);
    const drops = [...svg.querySelectorAll<SVGCircleElement>(".rw-drop")];
    const sw = svg.querySelector<SVGPathElement>(".rw-swoosh")!;
    const bar = svg.querySelector<SVGPathElement>(".rw-bar")!;
    const len = sw.getTotalLength();
    sw.setAttribute("stroke-dasharray", `${len}`);

    const draw = (t: number) => {
      letters.forEach((g, i) => {
        const start = RIVER.DROP_AT + i * RIVER.STAGGER;
        const u = (t - start) / RIVER.FALL;
        let y = 0, op = 1;
        if (u < 0) { y = -DROP; op = 0; }
        else if (u < 1) { y = -DROP + (DROP + OVERSHOOT) * u * u; op = clamp01(u / 0.35); }
        else { const v = (t - start - RIVER.FALL) / RIVER.SETTLE; y = v < 1 ? OVERSHOOT * (1 - easeOut(v)) : 0; }
        g.setAttribute("transform", `translate(0 ${y.toFixed(3)})`);
        g.setAttribute("opacity", op.toFixed(3));
      });
      drops.forEach((d, k) => {
        const p = (t - SPLASH_AT - k * 18) / 520;
        if (p <= 0 || p >= 1) { d.setAttribute("opacity", "0"); return; }
        const dx = (k - 3) * 2.2, up = 6 + (k % 3) * 2.2;
        d.setAttribute("transform", `translate(${(dx * p).toFixed(3)} ${(-up * 4 * p * (1 - p)).toFixed(3)})`);
        d.setAttribute("opacity", (0.9 * (p < 0.45 ? p / 0.45 : (1 - p) / 0.55)).toFixed(3));
      });
      const ps = (t - SPLASH_AT) / RIVER.SWOOSH;
      sw.setAttribute("stroke-dashoffset", `${(len * (1 - clamp01(ps / 0.66))).toFixed(3)}`);
      sw.setAttribute("opacity", ps <= 0 ? "0" : ps < 0.66 ? "1" : (1 - clamp01((ps - 0.66) / 0.34)).toFixed(3));
      bar.setAttribute("opacity", clamp01((t - (SPLASH_AT + RIVER.SWOOSH - 150)) / 150).toFixed(3));
    };

    if (reduced) { draw(RIVER_DONE_AT + 1); sw.setAttribute("opacity", "0"); return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = now - t0;
      draw(t);
      if (t < RIVER_DONE_AT + 100) raf = requestAnimationFrame(tick);
    };
    draw(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced]);

  const accent = "var(--brand-accent, #7C94B8)";
  const ink = "var(--ink-primary, #14243E)";
  return (
    <svg ref={root} viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} className="block h-auto w-full overflow-visible" style={mapped}
      xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VIRAR">
      <g transform="translate(56, 1)">
        {/* outer group: the falling motion (set per frame); inner group: the file's tracking offset */}
        <g className="rw-V" opacity="0"><g transform={`translate(${LETTER_DX.v},0)`}><path d={WORD.v} fill={ink} /></g></g>
        <g className="rw-I" opacity="0"><g transform={`translate(${LETTER_DX.i},0)`}><rect x="46" y="9" width="7.4" height="30" rx="1" fill={ink} /></g></g>
        <g className="rw-R1" opacity="0"><g transform={`translate(${LETTER_DX.r1},0)`}><path d={WORD.r1} fill={ink} /></g></g>
        <g className="rw-A" opacity="0"><g transform={`translate(${LETTER_DX.a},0)`}><path d={WORD.a} fill={ink} /></g></g>
        <g className="rw-R2" opacity="0"><g transform={`translate(${LETTER_DX.r2},0)`}><path d={WORD.r2} fill={ink} /></g></g>
        <path className="rw-bar" d={WORD.bar} transform={`translate(${LETTER_DX.bar},0)`} fill={accent} opacity="0" />
        {Array.from({ length: 7 }, (_, k) => (
          <circle key={k} className="rw-drop" cx={A_X + (k - 3) * 0.8} cy={WATER_IN} r={0.55} fill={accent} opacity="0" />
        ))}
        <path className="rw-swoosh" d={SWOOSH} fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round" opacity="0" />
      </g>
    </svg>
  );
}
