"use client";
// Footer art: the Virar mark as an extruded studio sculpture. The 4 icon paths of virar-lockup.svg go through three's
// SVGLoader and ExtrudeGeometry (depth 4 on the 44-unit icon, small bevel), lit by a warm key from the upper left, a
// faint cool rim from behind right and a low ambient. It "tacks": Y rotation -35° to +35° in 3 s (ease in-out), hold
// 1.2 s, back, forever; the key light sweeps with each tack so the bevels flash as it turns. A slow drift runs on top
// (X rotation ±4° over 9 s, bob 2% over 6 s), so it is never fully still. Under reduced motion only the drift runs.
// 30 fps cap, pixel ratio max 1.5. The loop runs only while the footer is on screen (threshold 0.05, rootMargin
// 200px) and resumes when it comes back. Below 768px: one still frame. Three.js loads only when the footer comes near.
// The container's data-state ("loading", "running", "paused", "still") shows what the loop is doing.
import { useEffect, useRef, type RefObject } from "react";
import { LOGO_PATHS } from "@/components/Logo";

export function Sculpture({ bandRef }: { bandRef: RefObject<HTMLElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cleanup = () => {};
    let started = false, alive = true;
    const near = new IntersectionObserver((entries) => {
      if (started || !entries.some((e) => e.isIntersecting)) return;
      started = true;
      near.disconnect();
      Promise.all([import("three"), import("three/examples/jsm/loaders/SVGLoader.js")]).then(([THREE, { SVGLoader }]) => {
        if (alive) cleanup = mount(THREE, SVGLoader, el, bandRef);
      });
    }, { rootMargin: "600px 0px" });
    near.observe(el);
    return () => { alive = false; near.disconnect(); cleanup(); };
  }, [bandRef]);
  return <div ref={box} data-state="loading" className="pointer-events-none absolute inset-0" aria-hidden="true" />;
}

const rad = (d: number) => (d * Math.PI) / 180;
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

const TURN = 3, HOLD = 1.2, AMP = 35;
/** Tacking angle (degrees) at time t (s): 3 s turn, 1.2 s hold, 3 s turn back, 1.2 s hold. */
function tack(t: number) {
  const p = t % (2 * (TURN + HOLD));
  if (p < TURN) return -AMP + 2 * AMP * ease(p / TURN);
  if (p < TURN + HOLD) return AMP;
  if (p < 2 * TURN + HOLD) return AMP - 2 * AMP * ease((p - TURN - HOLD) / TURN);
  return -AMP;
}

function mount(
  THREE: typeof import("three"),
  SVGLoader: typeof import("three/examples/jsm/loaders/SVGLoader.js").SVGLoader,
  el: HTMLDivElement,
  bandRef: RefObject<HTMLElement | null>,
): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const still = window.innerWidth < 768;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(el.clientWidth, el.clientHeight);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const FOV = 30, DIST = 100;
  const camera = new THREE.PerspectiveCamera(FOV, el.clientWidth / el.clientHeight, 1, 1000);
  camera.position.set(0, 0, DIST);

  // the 4 icon paths, in svg order: pennant, left sail, right sail, hull
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44">${[LOGO_PATHS.pennant, LOGO_PATHS.leftSail, LOGO_PATHS.rightSail, LOGO_PATHS.hull]
    .map((d) => `<path d="${d}"/>`).join("")}</svg>`;
  const data = new SVGLoader().parse(svg);
  const light = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.55, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x9aa3af, roughness: 0.55, metalness: 0.1 });
  const mark = new THREE.Group();
  const geos: InstanceType<typeof THREE.ExtrudeGeometry>[] = [];
  data.paths.forEach((p, i) => {
    const geo = new THREE.ExtrudeGeometry(SVGLoader.createShapes(p), {
      depth: 4, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.25, bevelSegments: 4, curveSegments: 32,
    });
    geos.push(geo);
    mark.add(new THREE.Mesh(geo, i === 2 ? dark : light));
  });
  mark.scale.set(1, -1, 1); // svg y points down
  const bb = new THREE.Box3().setFromObject(mark);
  const c = bb.getCenter(new THREE.Vector3());
  mark.position.sub(c); // centered on the origin
  const iconH = bb.max.y - bb.min.y;
  const pivot = new THREE.Group();
  pivot.add(mark);
  scene.add(pivot);

  scene.add(new THREE.AmbientLight(0xffffff, 0.08));
  const key = new THREE.DirectionalLight(0xfff1e0, 2.6); // warm white, upper left
  key.position.set(-40, 50, 60);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb8cdf0, 0.9); // faint cool rim, behind right
  rim.position.set(50, 15, -60);
  scene.add(rim);

  // framing: ~1.4x the footer height, on the right half, top just under the link band, cropped right and bottom
  let visH = 1, base = { x: 0, y: 0 };
  const layout = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    visH = 2 * DIST * Math.tan(rad(FOV / 2));
    const visW = visH * camera.aspect;
    const s = (1.4 * visH) / iconH;
    pivot.scale.setScalar(s);
    const band = bandRef.current ? bandRef.current.getBoundingClientRect().height / h : 0.3;
    const top = visH / 2 - (band + 0.05) * visH; // world y of the object's top
    base = { x: visW * 0.27, y: top - 0.7 * visH };
  };
  layout();

  const pose = (t: number) => {
    const turning = !still && !reduced;
    const y = turning ? tack(t) : -18;
    const drift = still ? 0 : 1;
    pivot.rotation.y = rad(y);
    pivot.rotation.x = rad(4 * Math.sin((2 * Math.PI * t) / 9)) * drift;
    pivot.position.set(base.x, base.y + 0.02 * visH * Math.sin((2 * Math.PI * t) / 6) * drift, 0);
    // the key light follows the tack a little and brightens while the mark is turning, so the bevels flash
    const a = y / AMP;
    const speed = turning ? Math.min(1, Math.abs(tack(t + 0.05) - tack(t - 0.05)) / 4) : 0;
    key.position.set(-40 + 22 * a, 50 - 6 * a, 60 - 12 * Math.abs(a));
    key.intensity = 2.4 + 1.4 * speed;
  };

  // the loop runs only while the footer is on screen
  let raf = 0, last = 0;
  const t0 = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / 30) return;
    last = now;
    pose((now - t0) / 1000);
    renderer.render(scene, camera);
  };
  const start = () => { if (!raf && !still) { el.dataset.state = "running"; raf = requestAnimationFrame(frame); } };
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } if (!still) el.dataset.state = "paused"; };
  pose(0);
  renderer.render(scene, camera);
  el.dataset.state = still ? "still" : "paused";

  const seen = new IntersectionObserver((e) => (e.some((x) => x.isIntersecting) ? start() : stop()), { threshold: 0.05, rootMargin: "200px 0px" });
  seen.observe(el);
  const resize = () => { layout(); if (still || !raf) { pose((performance.now() - t0) / 1000); renderer.render(scene, camera); } };
  window.addEventListener("resize", resize);

  return () => {
    stop();
    seen.disconnect();
    window.removeEventListener("resize", resize);
    geos.forEach((g) => g.dispose());
    light.dispose(); dark.dispose(); renderer.dispose();
    renderer.domElement.remove();
  };
}
