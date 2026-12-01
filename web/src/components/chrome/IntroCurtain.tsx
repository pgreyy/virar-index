"use client";
// Intro, same feel as the footer: the extruded mark (components/sculpture/build.ts) rises into the studio light and
// makes one full tack (-35° to +35°, 0 to 1.4 s) while the key light sweeps the bevels; the water line draws and the
// wordmark lands on it (RiverWordmark); hold 1.5 s on the finished wordmark; the curtain lifts (600 ms). About 4.6 s.
// Light theme uses the footer's light "gallery" materials so the two match.
// The head script decides before the first paint (html[data-intro]), so the curtain shows from the first frame in the
// visitor's theme: first visit only (localStorage), ?intro=1 forces it, the footer's "Replay intro" replays it.
// The flat SVG mark shows at once while three.js loads; without WebGL the flat mark stays and the wordmark still
// lands. Under reduced motion: the mark and the complete wordmark fade in, stay 1.5 s, then fade. Esc or a click or tap anywhere skips it.
import { useCallback, useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { SHOW_INTRO } from "@/components/providers";
import { buildSculpture, ease, loadThree, materialsFor, rad, sweepLight } from "@/components/sculpture/build";
import { buildWater } from "@/components/sculpture/water";
import { BASELINE_FRACTION, LETTERS, RIVER_DONE_AT, RiverWordmark, VB, landAt } from "./RiverWordmark";

const HOLD_MS = 1500, LIFT_MS = 600;
// the wordmark's river landing (RiverWordmark) finishes at RIVER_DONE_AT; the hold starts there
const LIFT_AT = RIVER_DONE_AT + HOLD_MS;
const REDUCED_SHOW_MS = 1500;
const SETTLE_MS = 600; // the sculpture touches the water: the large ring wave starts here
// One centered group. Portrait: the sculpture slot on top (a 40vh box, so the mark itself is ~32vh), the wordmark
// below at 78vw, pulled up so the gap below the hull is ~4vh. Landscape (phones and tablets too): side by side.
const COMPOSITION = "relative flex flex-1 items-center justify-center px-6 portrait:flex-col landscape:flex-row landscape:gap-12";
const MARK_BOX = "shrink-0 portrait:h-[40vh] landscape:h-[30vh] landscape:max-h-[300px] landscape:min-h-[120px]";
const WORD_BOX = "relative z-10 portrait:-mt-[6vw] portrait:w-[78vw] landscape:w-[38vw] landscape:max-w-[560px]";
export const REPLAY_EVENT = "virar:intro";

function Run({ onDone }: { onDone: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const wordBox = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"in" | "lift">("in");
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
      : [setTimeout(finish, LIFT_AT)];
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") finish(); };
    window.addEventListener("keydown", onKey);
    return () => { timers.forEach(clearTimeout); window.removeEventListener("keydown", onKey); };
  }, [reduced, finish]);

  // 3D scene: the sculpture, framed where the flat mark sits, settling onto a field of glowing points whose surface
  // carries ring waves from each impact (water.ts). Under reduced motion: one static final frame.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let alive = true, raf = 0, dispose = () => {};
    const t0 = performance.now();
    loadThree().then(({ THREE, SVGLoader }) => {
      if (!alive) return;
      const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
      let s;
      try { s = buildSculpture(THREE, SVGLoader, el, materialsFor(theme)); } catch { return; } // no WebGL: flat fallback
      const water = buildWater(THREE, s.scene, { count: window.innerWidth < 768 ? 8000 : 25000, theme, pixelRatio: s.renderer.getPixelRatio() });
      let base = { x: 0, y: 0 };
      // Framing. The camera's view is shifted (setViewOffset) so the water's horizon sits just above the wordmark
      // baseline, with the eye EYE units above the water: the surface reaches the baseline at the letters' depth and
      // spreads below it. Portrait (taller than wide): the sculpture stays in its slot above the wordmark (nothing
      // overlaps). Landscape: the sculpture sits on the water beside the wordmark.
      const EYE = 1;
      const frameTo = () => {
        s.resize();
        const W = el.clientWidth || 1, H = el.clientHeight || 1;
        const portrait = H > W;
        const r = flat.current!.getBoundingClientRect();
        const wr = wordBox.current?.querySelector("svg")?.getBoundingClientRect();
        const lineY = wr ? wr.top + wr.height * BASELINE_FRACTION : r.top + (r.height * 40) / 44;
        const pxPerUnit = H / s.visH;
        const dy = lineY - H / 2 - EYE * pxPerUnit; // shifts the horizon from mid-screen to just above the baseline
        s.camera.setViewOffset(W, H, 0, -dy, W, H);
        const toWorld = (sx: number, sy: number) => ({ x: (sx / W - 0.5) * s.visW, y: (0.5 - (sy - dy) / H) * s.visH });
        const iconPx = (r.height * 35) / 44; // the mark spans y 5 to 40 of its 44-unit box
        const scale = ((iconPx / H) * s.visH) / s.iconH;
        s.pivot.scale.setScalar(scale);
        const halfH = (s.iconH * scale) / 2;
        water.setLevel(-EYE);
        const slot = toWorld(r.left + r.width / 2, r.top + (r.height * 22.45) / 44);
        base = portrait ? slot : { x: slot.x, y: -EYE + halfH * 0.9 }; // landscape: hull slightly in the water
        const impacts = [{ x: base.x, z: 0, t0: SETTLE_MS / 1000, amp: 2.2 }];
        if (wr) LETTERS.forEach((l, i) => impacts.push({ x: toWorld(wr.left + ((l.cx - VB.x) / VB.w) * wr.width, 0).x, z: 0, t0: landAt(i) / 1000, amp: 0.75 }));
        water.setImpacts(impacts);
      };
      frameTo();
      const onResize = () => { frameTo(); if (reduced) draw(LIFT_AT); };
      window.addEventListener("resize", onResize);
      const tackOf = (ms: number) => -35 + 70 * ease((ms - 200) / 1200); // one full tack within 0 to 1.4 s
      const draw = (ms: number) => {
        const rise = ease(ms / 1000);
        const y = tackOf(ms);
        s.pivot.rotation.y = rad(y);
        s.pivot.rotation.x = rad(4 * Math.sin((2 * Math.PI * ms) / 9000));
        // settles onto the water, then a small decaying bob
        const drop = (1 - ease(ms / SETTLE_MS)) * 0.1 * s.visH;
        const after = (ms - SETTLE_MS) / 1000;
        const bob = after > 0 ? 0.012 * s.visH * Math.sin(after * 2 * Math.PI * 1.1) * Math.exp(-after * 1.6) : 0;
        s.pivot.position.set(base.x, base.y + drop - bob, 0);
        sweepLight(s, y / 35, Math.min(1, Math.abs(tackOf(ms + 50) - tackOf(ms - 50)) / 4));
        s.key.intensity *= 0.25 + 0.75 * rise; // rises into the light
        water.setTime(reduced ? 30 : ms / 1000);
        s.render();
      };
      if (reduced) {
        draw(LIFT_AT);
      } else {
        const tick = (now: number) => { raf = requestAnimationFrame(tick); draw(now - t0); };
        raf = requestAnimationFrame(tick);
      }
      setThreeReady(true);
      dispose = () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); water.dispose(); s.dispose(); };
    }).catch(() => { /* three failed to load: flat fallback */ });
    return () => { alive = false; dispose(); };
  }, [reduced]);

  return (
    <div id="intro" role="dialog" aria-label="Intro. Press Escape or click to skip." onClick={finish}
      className="intro-curtain fixed inset-0 z-50 cursor-pointer flex-col"
      style={{ transform: phase === "lift" ? "translateY(-100%)" : "none", transition: `transform ${LIFT_MS}ms var(--ease-standard), opacity ${LIFT_MS}ms` , opacity: phase === "lift" && reduced ? 0 : 1 }}>
      {/* canvas fades in from black */}
      <div ref={host} className="absolute inset-0" style={{ opacity: threeReady ? 1 : 0, transition: "opacity 600ms ease" }} aria-hidden="true" />
      <div className="intro-fade pointer-events-none absolute inset-0" aria-hidden="true" />
      {/* composition: mark left, wordmark right (stacked on phones) */}
      <div className={COMPOSITION}>
        <div ref={flat} className={MARK_BOX} style={{ aspectRatio: "1 / 1", opacity: threeReady ? 0 : 1, transition: "opacity 400ms ease" }}>
          <LogoMark size={300} className="h-full w-full" />
        </div>
        <div ref={wordBox} className={WORD_BOX}>
          <RiverWordmark reduced={reduced} />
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
        <div className={COMPOSITION}>
          <div className={MARK_BOX} style={{ aspectRatio: "1 / 1" }}><LogoMark size={300} className="h-full w-full" /></div>
          <div className={WORD_BOX} />
        </div>
      </div>
    );
  }
  return <Run key={run} onDone={done} />;
}

export const replayIntro = () => window.dispatchEvent(new Event(REPLAY_EVENT));
