"use client";
// "River landing" for the intro wordmark (SVG + Web Animations API, no dependencies). Times are from intro start:
//  1.8 s  a 1px water line (brand accent at 50%) draws left to right under the baseline (500 ms), a faint second
//         wave line drifts beneath it
//  1.8 s  V I R A R drop one by one from ~60px above, 140 ms apart: 380 ms ease-in fall to 4px below the line,
//         settle back over 300 ms; the A drops without its crossbar
//         as each letter lands, 2 thin elliptical ripples spread from its base and fade (600 ms)
//  +150ms after the last R lands: a small splash under the A (7 droplets arc up and fall) while one droplet's path
//         draws an upward swoosh (450 ms) across the A that ends on the crossbar, then crossfades into the real
//         crossbar path from virar-wordmark.svg (last 150 ms)
//  then   the water lines fade (400 ms), leaving the clean wordmark
// Under reduced motion: no drop or splash, the complete wordmark fades in.
import { useEffect, useRef } from "react";
import { WORD, mapped } from "@/components/Logo";

// geometry in the wordmark's outer coordinates (the letters group sits at translate(56, 1))
const BASE_Y = 40; // letter baseline
const WATER_Y = 41.6;
const PX = 175.4 / 560; // user units per CSS pixel at the intro's full wordmark width
const DROP = 60 * PX, OVERSHOOT = 4 * PX;
const LETTERS = [
  { id: "V", cx: 76.3 }, { id: "I", cx: 105.7 }, { id: "R1", cx: 137 }, { id: "A", cx: 179.4 }, { id: "R2", cx: 220 },
];
// crossbar: drawn as a stroke along its centerline, then replaced by the real filled shape
const SWOOSH = "M178.6 41.4 C 172.6 40.2, 165.2 36.4, 168.3 32.1 L 189.1 28.3";

export const RIVER = { LINE_AT: 1800, DROP_AT: 1800, STAGGER: 140, FALL: 380, SETTLE: 300, SPLASH_DELAY: 150, SWOOSH: 450, FADE: 400 };
const LAST_LAND = RIVER.DROP_AT + 4 * RIVER.STAGGER + RIVER.FALL;
const SPLASH_AT = LAST_LAND + RIVER.SPLASH_DELAY;
/** When the clean wordmark is complete (splash done). The hold starts here. */
export const RIVER_DONE_AT = SPLASH_AT + RIVER.SWOOSH;

export function RiverWordmark({ reduced }: { reduced: boolean }) {
  const root = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = root.current;
    if (!svg) return;
    const q = <T extends Element>(sel: string) => svg.querySelector(sel) as T;
    const all = (sel: string) => [...svg.querySelectorAll(sel)] as SVGElement[];
    const anims: Animation[] = [];
    const run = (el: Element | null, k: Keyframe[], o: KeyframeAnimationOptions) => { if (el) anims.push(el.animate(k, { fill: "both", ...o })); };

    if (reduced) {
      run(q(".rw-letters"), [{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
      return () => anims.forEach((a) => a.cancel());
    }

    // 1. water lines
    const line = q<SVGLineElement>(".rw-line");
    const len = line.getTotalLength();
    line.style.strokeDasharray = `${len}`;
    run(line, [{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { delay: RIVER.LINE_AT, duration: 500, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    run(q(".rw-wave"), [{ opacity: 0, transform: "translateX(-6px)" }, { opacity: 0.22, transform: "translateX(0px)" }, { opacity: 0.22, transform: "translateX(6px)" }],
      { delay: RIVER.LINE_AT + 200, duration: RIVER_DONE_AT - RIVER.LINE_AT, easing: "linear" });

    // 2. letter drop with a hull-like settle, 3. ripples on landing
    LETTERS.forEach((l, i) => {
      const start = RIVER.DROP_AT + i * RIVER.STAGGER;
      const total = RIVER.FALL + RIVER.SETTLE;
      run(q(`.rw-${l.id}`), [
        { transform: `translateY(${-DROP}px)`, opacity: 0, offset: 0, easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
        { opacity: 1, offset: (RIVER.FALL * 0.35) / total },
        { transform: `translateY(${OVERSHOOT}px)`, opacity: 1, offset: RIVER.FALL / total, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        { transform: "translateY(0px)", opacity: 1, offset: 1 },
      ], { delay: start, duration: total });
      all(`.rw-ripple-${l.id}`).forEach((r, k) =>
        run(r, [{ opacity: 0.45, transform: "scale(0.15, 0.3)" }, { opacity: 0, transform: "scale(1, 1)" }],
          { delay: start + RIVER.FALL + k * 140, duration: 600, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }));
    });

    // 4. splash under the A, one droplet drawing the crossbar
    all(".rw-drop").forEach((d, k) => {
      const dx = (k - 3) * 2.2, up = 6 + (k % 3) * 2.2;
      run(d, [
        { transform: "translate(0px, 0px)", opacity: 0 },
        { transform: `translate(${dx * 0.5}px, ${-up}px)`, opacity: 0.9, offset: 0.45, easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
        { transform: `translate(${dx}px, 0px)`, opacity: 0 },
      ], { delay: SPLASH_AT + k * 18, duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    });
    const sw = q<SVGPathElement>(".rw-swoosh");
    const swl = sw.getTotalLength();
    sw.style.strokeDasharray = `${swl}`;
    run(sw, [{ strokeDashoffset: swl, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: 0.66 }, { strokeDashoffset: 0, opacity: 0 }],
      { delay: SPLASH_AT, duration: RIVER.SWOOSH, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
    run(q(".rw-bar"), [{ opacity: 0 }, { opacity: 1 }], { delay: SPLASH_AT + RIVER.SWOOSH - 150, duration: 150 });

    // 5. water fades, leaving the clean wordmark
    run(q(".rw-water"), [{ opacity: 1 }, { opacity: 0 }], { delay: RIVER_DONE_AT, duration: RIVER.FADE });
    return () => anims.forEach((a) => a.cancel());
  }, [reduced]);

  const accent = "var(--brand-accent, #7C94B8)";
  const ink = "var(--ink-primary, #14243E)";
  const hidden = { opacity: 0 }; // first frame before the animations take over
  return (
    <svg ref={root} viewBox={`56 ${BASE_Y - 30 - 22} 183.4 ${30 + 22 + 10}`} className="block h-auto w-full overflow-visible" style={mapped}
      xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VIRAR">
      <g className="rw-water">
        <line className="rw-line" x1="58" x2="237.4" y1={WATER_Y} y2={WATER_Y} stroke={accent} strokeOpacity="0.5" strokeWidth={PX}
          strokeDasharray="180" strokeDashoffset="180" />
        <path className="rw-wave" d={`M58 ${WATER_Y + 2.6} q 5 -0.9 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0 t 10 0`}
          fill="none" stroke={accent} strokeWidth="1" vectorEffect="non-scaling-stroke" style={{ opacity: 0 }} />
        {LETTERS.map((l) => [0, 1].map((k) => (
          <ellipse key={`${l.id}${k}`} className={`rw-ripple-${l.id}`} cx={l.cx} cy={WATER_Y} rx={11 + k * 4} ry={1.6 + k * 0.6} fill="none" stroke={accent}
            strokeWidth="1" vectorEffect="non-scaling-stroke" style={{ opacity: 0, transformBox: "fill-box", transformOrigin: "center" }} />
        )))}
        {Array.from({ length: 7 }, (_, k) => (
          <circle key={k} className="rw-drop" cx={179.4 + (k - 3) * 0.8} cy={WATER_Y - 0.4} r={0.55} fill={accent} style={{ opacity: 0 }} />
        ))}
      </g>
      <g className="rw-letters" style={reduced ? hidden : undefined}>
        <g transform="translate(56, 1)">
          <g className="rw-V" style={reduced ? undefined : hidden}><path d={WORD.v} fill={ink} /></g>
          <g className="rw-I" style={reduced ? undefined : hidden}><rect x="46" y="9" width="7.4" height="30" rx="1" fill={ink} /></g>
          <g className="rw-R1" style={reduced ? undefined : hidden}><path d={WORD.r1} fill={ink} /></g>
          <g className="rw-A" style={reduced ? undefined : hidden}><path d={WORD.a} fill={ink} /></g>
          <g className="rw-R2" style={reduced ? undefined : hidden}><path d={WORD.r2} fill={ink} /></g>
          <path className="rw-bar" d={WORD.bar} fill={accent} style={reduced ? undefined : hidden} />
        </g>
        <path className="rw-swoosh" d={SWOOSH} fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round"
          strokeDasharray="60" strokeDashoffset="60" style={{ opacity: 0 }} />
      </g>
    </svg>
  );
}
