"use client";
// "River landing" for the intro wordmark (SVG + Web Animations API). The water itself is the 3D point field in the
// intro scene (components/sculpture/water.ts), which gets a ring wave each time a letter lands (IntroCurtain reads
// LETTERS, RIVER and BASELINE_FRACTION to place them). Times are from intro start:
//  1.3 s  V I R A R drop one by one from ~60px above, 110 ms apart: 320 ms ease-in fall to 4px below the waterline,
//         settle back over 300 ms; the A drops without its crossbar
//  right after the last R lands: a small splash rises from the crest under the A (7 droplets arc up and fall) while
//         one droplet's path draws an upward swoosh (400 ms) that ends on the crossbar and crossfades into the real
//         crossbar path from virar-wordmark.svg (last 150 ms)
// Under reduced motion: the complete wordmark, static.
import { useEffect, useRef } from "react";
import { WORD, mapped } from "@/components/Logo";

// geometry in the wordmark's outer coordinates (the letters group sits at translate(56, 1))
const BASE_Y = 40; // letter baseline
const WATER_Y = 41.6;
const PX = 175.4 / 560; // user units per CSS pixel at the intro's full wordmark width
const DROP = 60 * PX, OVERSHOOT = 4 * PX;
export const LETTERS = [
  { id: "V", cx: 76.3 }, { id: "I", cx: 105.7 }, { id: "R1", cx: 137 }, { id: "A", cx: 179.4 }, { id: "R2", cx: 220 },
];
// crossbar: drawn as a stroke along its centerline, then replaced by the real filled shape
const SWOOSH = "M178.6 41.4 C 172.6 40.2, 165.2 36.4, 168.3 32.1 L 189.1 28.3";

export const RIVER = { DROP_AT: 1300, STAGGER: 110, FALL: 320, SETTLE: 300, SPLASH_DELAY: 40, SWOOSH: 400, FADE: 400 };
const LAST_LAND = RIVER.DROP_AT + 4 * RIVER.STAGGER + RIVER.FALL;
const SPLASH_AT = LAST_LAND + RIVER.SPLASH_DELAY;
/** Where the baseline (the waterline) sits, as a fraction of the svg's height. */
export const BASELINE_FRACTION = (BASE_Y - (BASE_Y - 30 - 22)) / (30 + 22 + 10);
/** Landing time (ms from intro start) of letter i. */
export const landAt = (i: number) => RIVER.DROP_AT + i * RIVER.STAGGER + RIVER.FALL;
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

    if (reduced) return; // the final frame, static

    // letter drop with a hull-like settle (each landing also starts a ring wave in the 3D water)
    LETTERS.forEach((l, i) => {
      const start = RIVER.DROP_AT + i * RIVER.STAGGER;
      const total = RIVER.FALL + RIVER.SETTLE;
      run(q(`.rw-${l.id}`), [
        { transform: `translateY(${-DROP}px)`, opacity: 0, offset: 0, easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
        { opacity: 1, offset: (RIVER.FALL * 0.35) / total },
        { transform: `translateY(${OVERSHOOT}px)`, opacity: 1, offset: RIVER.FALL / total, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        { transform: "translateY(0px)", opacity: 1, offset: 1 },
      ], { delay: start, duration: total });
    });

    // splash under the A, one droplet drawing the crossbar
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

    return () => anims.forEach((a) => a.cancel());
  }, [reduced]);

  const accent = "var(--brand-accent, #7C94B8)";
  const ink = "var(--ink-primary, #14243E)";
  const hidden = { opacity: 0 }; // first frame before the animations take over
  return (
    <svg ref={root} viewBox={`56 ${BASE_Y - 30 - 22} 183.4 ${30 + 22 + 10}`} className="block h-auto w-full overflow-visible" style={mapped}
      xmlns="http://www.w3.org/2000/svg" role="img" aria-label="VIRAR">
      <g className="rw-water">
        {Array.from({ length: 7 }, (_, k) => (
          <circle key={k} className="rw-drop" cx={179.4 + (k - 3) * 0.8} cy={WATER_Y - 0.4} r={0.55} fill={accent} style={{ opacity: 0 }} />
        ))}
      </g>
      <g className="rw-letters">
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
