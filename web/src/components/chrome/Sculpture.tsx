"use client";
// Footer art: the Virar mark as an extruded studio sculpture. The 4 icon paths of virar-lockup.svg go through three's
// SVGLoader and ExtrudeGeometry (depth 4 on the 44-unit icon, small bevel), lit by a warm key from the upper left, a
// faint cool rim from behind right and a low ambient. It "tacks": Y rotation -28° to +28° over 4 s (ease in-out),
// hold 3 s, back, forever, with a tiny bob. 30 fps cap, pixel ratio max 1.5, paused off screen; one still frame at
// -18° under reduced motion and below 768px. Three.js loads only when the footer comes near.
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
  return <div ref={box} className="pointer-events-none absolute inset-0" aria-hidden="true" />;
}

const rad = (d: number) => (d * Math.PI) / 180;
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/** Tacking angle at time t (s): 4 s swing, 3 s hold, 4 s swing back, 3 s hold. */
function tack(t: number) {
  const p = t % 14;
  if (p < 4) return -28 + 56 * ease(p / 4);
  if (p < 7) return 28;
  if (p < 11) return 28 - 56 * ease((p - 7) / 4);
  return -28;
}

function mount(
  THREE: typeof import("three"),
  SVGLoader: typeof import("three/examples/jsm/loaders/SVGLoader.js").SVGLoader,
  el: HTMLDivElement,
  bandRef: RefObject<HTMLElement | null>,
): () => void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.innerWidth < 768;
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
    pivot.rotation.y = rad(still ? -18 : tack(t));
    pivot.position.set(base.x, base.y + (still ? 0 : Math.sin(t * 0.9) * 0.006 * visH), 0);
  };

  let raf = 0, last = 0, visible = true;
  const t0 = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible || now - last < 1000 / 30) return;
    last = now;
    pose((now - t0) / 1000);
    renderer.render(scene, camera);
  };
  pose(0);
  renderer.render(scene, camera);
  if (!still) raf = requestAnimationFrame(frame);

  const seen = new IntersectionObserver((e) => { visible = e.some((x) => x.isIntersecting); });
  seen.observe(el);
  const resize = () => { layout(); if (still) { pose(0); renderer.render(scene, camera); } };
  window.addEventListener("resize", resize);

  return () => {
    cancelAnimationFrame(raf);
    seen.disconnect();
    window.removeEventListener("resize", resize);
    geos.forEach((g) => g.dispose());
    light.dispose(); dark.dispose(); renderer.dispose();
    renderer.domElement.remove();
  };
}
