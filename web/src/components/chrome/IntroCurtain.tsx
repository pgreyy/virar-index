"use client";
// Intro, same feel as the footer: the extruded mark (components/sculpture/build.ts) rises into the studio light and
// makes one full tack (-35° to +35°) while the key light sweeps the bevels; at 2 s the wordmark wipes in beside it
// (900 ms mask reveal); hold 2.8 s; the curtain lifts (700 ms). About 6 s in all. Light theme uses the footer's
// light "gallery" materials so the two match.
// The head script decides before the first paint (html[data-intro]), so the curtain shows from the first frame in the
// visitor's theme: first visit only (localStorage), ?intro=1 forces it, the footer's "Replay intro" replays it.
// The flat SVG mark shows at once while three.js loads; without WebGL the flat mark stays and the wordmark still
// wipes in. Under reduced motion: mark and wordmark shown still for 1.5 s, then a fade. Esc or the button skips.
import { useCallback, useEffect, useRef, useState } from "react";
import { LogoMark, Wordmark } from "@/components/Logo";
import { SHOW_INTRO } from "@/components/providers";
import { buildSculpture, ease, loadThree, materialsFor, rad, sweepLight } from "@/components/sculpture/build";

const WIPE_AT = 2000, WIPE_MS = 900, HOLD_MS = 2800, LIFT_MS = 700;
const LIFT_AT = WIPE_AT + WIPE_MS + HOLD_MS;
const REDUCED_SHOW_MS = 1500;
export const REPLAY_EVENT = "virar:intro";

function Run({ onDone }: { onDone: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"in" | "wipe" | "lift">("in");
  const [threeReady, setThreeReady] = useState(false);
  const [reduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const doneRef = useRef(false);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setPhase("lift");
    setTimeout(onDone, LIFT_MS);
  }, [onDone]);

  // timeline
  useEffect(() => {
    const timers = reduced
      ? [setTimeout(finish, REDUCED_SHOW_MS)]
      : [setTimeout(() => setPhase("wipe"), WIPE_AT), setTimeout(finish, LIFT_AT)];
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") finish(); };
    window.addEventListener("keydown", onKey);
    return () => { timers.forEach(clearTimeout); window.removeEventListener("keydown", onKey); };
  }, [reduced, finish]);

  // 3D sculpture, framed exactly where the flat mark sits
  useEffect(() => {
    if (reduced) return;
    const el = host.current;
    if (!el) return;
    let alive = true, raf = 0, dispose = () => {};
    const t0 = performance.now();
    loadThree().then(({ THREE, SVGLoader }) => {
      if (!alive) return;
      let s;
      try { s = buildSculpture(THREE, SVGLoader, el, materialsFor(document.documentElement.dataset.theme)); } catch { return; } // no WebGL: flat fallback
      const frameTo = () => {
        s.resize();
        const r = flat.current!.getBoundingClientRect();
        const W = el.clientWidth || 1, H = el.clientHeight || 1;
        const iconPx = (r.height * 35) / 44; // the mark spans y 5 to 40 of its 44-unit box
        s.pivot.scale.setScalar(((iconPx / H) * s.visH) / s.iconH);
        return { x: ((r.left + r.width / 2) / W - 0.5) * s.visW, y: (0.5 - (r.top + r.height * (22.45 / 44)) / H) * s.visH };
      };
      let base = frameTo();
      const onResize = () => { base = frameTo(); };
      window.addEventListener("resize", onResize);
      const tackOf = (ms: number) => -35 + 70 * ease((ms - 300) / 1700);
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        const ms = now - t0;
        const rise = ease(ms / 1200);
        const y = tackOf(ms);
        s.pivot.rotation.y = rad(y);
        s.pivot.rotation.x = rad(4 * Math.sin((2 * Math.PI * ms) / 9000));
        s.pivot.position.set(base.x, base.y - (1 - rise) * 0.12 * s.visH, 0);
        sweepLight(s, y / 35, Math.min(1, Math.abs(tackOf(ms + 50) - tackOf(ms - 50)) / 4));
        s.key.intensity *= 0.25 + 0.75 * rise; // rises into the light
        s.render();
      };
      raf = requestAnimationFrame(tick);
      setThreeReady(true);
      dispose = () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); s.dispose(); };
    }).catch(() => { /* three failed to load: flat fallback */ });
    return () => { alive = false; dispose(); };
  }, [reduced]);

  const wordVisible = reduced || phase !== "in";
  return (
    <div id="intro" role="dialog" aria-label="Intro"
      className="intro-curtain fixed inset-0 z-50 flex-col"
      style={{ transform: phase === "lift" ? "translateY(-100%)" : "none", transition: `transform ${LIFT_MS}ms var(--ease-standard), opacity ${LIFT_MS}ms` , opacity: phase === "lift" && reduced ? 0 : 1 }}>
      {/* canvas fades in from black */}
      <div ref={host} className="absolute inset-0" style={{ opacity: threeReady ? 1 : 0, transition: "opacity 600ms ease" }} aria-hidden="true" />
      <div className="intro-fade pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative z-10 flex w-full items-center justify-between p-6 sm:p-10">
        <span className="num text-xs text-muted">BASE MAINNET</span>
        <button onClick={finish} className="num rounded-[2px] border border-line-strong px-3 py-1.5 text-xs text-ink">Skip intro [Esc]</button>
      </div>
      {/* composition: mark left, wordmark right (stacked on phones) */}
      <div className="relative flex flex-1 flex-col items-center justify-center gap-8 px-6 pb-20 md:flex-row md:gap-12">
        <div ref={flat} className="h-[30vh] max-h-[300px] min-h-[160px] shrink-0" style={{ aspectRatio: "1 / 1", opacity: threeReady ? 0 : 1, transition: "opacity 400ms ease" }}>
          <LogoMark size={300} className="h-full w-full" />
        </div>
        <div className="w-[70vw] max-w-[560px] md:w-[38vw]"
          style={{ clipPath: wordVisible ? "inset(0 0 0 0)" : "inset(0 100% 0 0)", transition: reduced ? "none" : `clip-path ${WIPE_MS}ms var(--ease-standard)` }}>
          <Wordmark className="block h-auto w-full" />
        </div>
      </div>
    </div>
  );
}

export function IntroCurtain() {
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (document.documentElement.dataset.intro) setRun(1);
    const replay = () => { document.documentElement.dataset.intro = "force"; setRun((r) => r + 1); };
    window.addEventListener(REPLAY_EVENT, replay);
    return () => window.removeEventListener(REPLAY_EVENT, replay);
  }, []);
  const done = useCallback(() => {
    try { localStorage.setItem("virar-intro-seen", "1"); } catch { /* private mode */ }
    delete document.documentElement.dataset.intro;
    setRun(0);
  }, []);
  if (!SHOW_INTRO) return null;
  // before hydration the head script's html[data-intro] shows this static first frame (flat mark, theme colors)
  if (!run) {
    return (
      <div id="intro" className="intro-curtain fixed inset-0 z-50 flex-col" aria-hidden="true">
        <div className="relative flex flex-1 flex-col items-center justify-center gap-8 px-6 pb-20 pt-24 md:flex-row md:gap-12">
          <div className="h-[30vh] max-h-[300px] min-h-[160px] shrink-0" style={{ aspectRatio: "1 / 1" }}><LogoMark size={300} className="h-full w-full" /></div>
          <div className="w-[70vw] max-w-[560px] md:w-[38vw]" />
        </div>
      </div>
    );
  }
  return <Run key={run} onDone={done} />;
}

export const replayIntro = () => window.dispatchEvent(new Event(REPLAY_EVENT));
