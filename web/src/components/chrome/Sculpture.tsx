"use client";
// Footer art: the extruded mark (components/sculpture/build.ts), large on the right, cropped by the right and bottom
// edges. It "tacks": Y rotation -35° to +35° in 3 s (ease in-out), hold 1.2 s, back, forever; the key light sweeps
// with each tack. A slow drift runs on top (X rotation ±4° over 9 s, bob 2% over 6 s), so it is never fully still.
// Under reduced motion only the drift runs. 30 fps cap, pixel ratio max 1.5. The loop runs only while the footer is
// on screen (threshold 0.05, rootMargin 200px) and resumes when it comes back. Below 768px: one still frame.
// The container's data-state ("loading", "running", "paused", "still") shows what the loop is doing.
import { useEffect, useRef, type RefObject } from "react";
import { useTheme } from "@/components/providers";
import { buildSculpture, ease, loadThree, materialsFor, rad, sweepLight, type Sculpture as S } from "@/components/sculpture/build";

const TURN = 3, HOLD = 1.2, AMP = 35;
/** Tacking angle (degrees) at time t (s): 3 s turn, 1.2 s hold, 3 s turn back, 1.2 s hold. */
function tack(t: number) {
  const p = t % (2 * (TURN + HOLD));
  if (p < TURN) return -AMP + 2 * AMP * ease(p / TURN);
  if (p < TURN + HOLD) return AMP;
  if (p < 2 * TURN + HOLD) return AMP - 2 * AMP * ease((p - TURN - HOLD) / TURN);
  return -AMP;
}

export function Sculpture({ bandRef }: { bandRef: RefObject<HTMLElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<{ s: S; redraw: () => void } | null>(null);
  const { theme } = useTheme();
  // the theme toggle recolors the scene in place (no reload)
  useEffect(() => {
    if (!scene.current) return;
    scene.current.s.applyTheme(materialsFor(theme));
    scene.current.redraw();
  }, [theme]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cleanup = () => {};
    let started = false, alive = true;
    const near = new IntersectionObserver((entries) => {
      if (started || !entries.some((e) => e.isIntersecting)) return;
      started = true;
      near.disconnect();
      loadThree().then(({ THREE, SVGLoader }) => {
        if (!alive) return;
        try {
          const s = buildSculpture(THREE, SVGLoader, el, materialsFor(document.documentElement.dataset.theme));
          const m = mount(s, el, bandRef);
          scene.current = { s, redraw: m.redraw };
          cleanup = () => { scene.current = null; m.dispose(); };
        } catch { el.dataset.state = "no-webgl"; }
      });
    }, { rootMargin: "600px 0px" });
    near.observe(el);
    return () => { alive = false; near.disconnect(); cleanup(); };
  }, [bandRef]);
  return <div ref={box} data-state="loading" className="pointer-events-none absolute inset-0" aria-hidden="true" />;
}

function mount(s: S, el: HTMLDivElement, bandRef: RefObject<HTMLElement | null>): { dispose: () => void; redraw: () => void } {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const still = window.innerWidth < 768;

  // framing: ~1.4x the footer height, on the right half, top just under the link band, cropped right and bottom
  let base = { x: 0, y: 0 };
  const layout = () => {
    s.resize();
    s.pivot.scale.setScalar((1.4 * s.visH) / s.iconH);
    const band = bandRef.current ? bandRef.current.getBoundingClientRect().height / (el.clientHeight || 1) : 0.3;
    const top = s.visH / 2 - (band + 0.05) * s.visH;
    base = { x: s.visW * 0.27, y: top - 0.7 * s.visH };
  };
  layout();

  const pose = (t: number) => {
    const turning = !still && !reduced;
    const y = turning ? tack(t) : -18;
    const drift = still ? 0 : 1;
    s.pivot.rotation.y = rad(y);
    s.pivot.rotation.x = rad(4 * Math.sin((2 * Math.PI * t) / 9)) * drift;
    s.pivot.position.set(base.x, base.y + 0.02 * s.visH * Math.sin((2 * Math.PI * t) / 6) * drift, 0);
    sweepLight(s, y / AMP, turning ? Math.min(1, Math.abs(tack(t + 0.05) - tack(t - 0.05)) / 4) : 0);
  };

  let raf = 0, last = 0;
  const t0 = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / 30) return;
    last = now;
    pose((now - t0) / 1000);
    s.render();
  };
  const start = () => { if (!raf && !still) { el.dataset.state = "running"; raf = requestAnimationFrame(frame); } };
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } if (!still) el.dataset.state = "paused"; };
  pose(0);
  s.render();
  el.dataset.state = still ? "still" : "paused";

  const seen = new IntersectionObserver((e) => (e.some((x) => x.isIntersecting) ? start() : stop()), { threshold: 0.05, rootMargin: "200px 0px" });
  seen.observe(el);
  const resize = () => { layout(); if (still || !raf) { pose((performance.now() - t0) / 1000); s.render(); } };
  window.addEventListener("resize", resize);

  return {
    redraw: () => { if (!raf) { pose((performance.now() - t0) / 1000); s.render(); } },
    dispose: () => {
      stop();
      seen.disconnect();
      window.removeEventListener("resize", resize);
      s.dispose();
    },
  };
}
