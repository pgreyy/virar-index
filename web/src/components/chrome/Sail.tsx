"use client";
// Full-bleed sailcloth behind the footer: a plane pinned along its left edge, billowing from layered noise plus a slow
// traveling wave, lit by one key light and a soft ambient. Grayscale. 30 fps cap, pixel ratio max 1.5, paused when off
// screen; a single still frame under reduced motion and below 768px. Three.js loads only when the footer comes near.
import { useEffect, useRef } from "react";

export function Sail() {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cleanup = () => {};
    let started = false;
    const near = new IntersectionObserver(
      (entries) => {
        if (started || !entries.some((e) => e.isIntersecting)) return;
        started = true;
        near.disconnect();
        import("three").then((THREE) => { cleanup = mount(THREE, el); });
      },
      { rootMargin: "600px 0px" },
    );
    near.observe(el);
    return () => { near.disconnect(); cleanup(); };
  }, []);

  return <div ref={box} className="pointer-events-none absolute inset-0" aria-hidden="true" />;
}

function mount(THREE: typeof import("three"), el: HTMLDivElement): () => void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.innerWidth < 768;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(el.clientWidth, el.clientHeight);
  el.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, el.clientWidth / el.clientHeight, 0.1, 100);
  // tilted, looking slightly down and left so the sail fills the right two thirds and runs off the edges
  camera.position.set(-1.5, 1.6, 17);
  camera.lookAt(2.2, -0.3, 0);

  const W = 14, H = 9, SX = 140, SY = 90;
  const geo = new THREE.PlaneGeometry(W, H, SX, SY);
  const pos = geo.attributes.position as InstanceType<typeof THREE.BufferAttribute>;
  const base = Float32Array.from(pos.array as Float32Array);
  const mat = new THREE.MeshStandardMaterial({ color: 0xbfc5cc, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const sail = new THREE.Mesh(geo, mat);
  sail.position.set(5.2, 0.4, 0);
  sail.rotation.set(-0.18, -0.62, 0.1);
  scene.add(sail);

  scene.add(new THREE.AmbientLight(0xffffff, 0.12));
  // grazing key light from the upper left so the folds read as light and shadow
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.position.set(-7, 5, 2.5);
  scene.add(key);

  // smooth pseudo noise from layered sines (cheap and deterministic)
  const noise = (x: number, y: number, t: number) =>
    Math.sin(x * 0.9 + t * 0.6) * Math.cos(y * 1.1 - t * 0.4) * 0.5 +
    Math.sin(x * 2.1 - y * 1.7 + t * 0.9) * 0.25 +
    Math.sin(x * 4.3 + y * 3.1 - t * 1.3) * 0.16 +
    Math.sin(x * 3.2 - y * 2.4 + t * 1.1) * 0.12;

  const update = (t: number) => {
    const a = pos.array as Float32Array;
    for (let i = 0; i < a.length; i += 3) {
      const x = base[i], y = base[i + 1];
      const u = (x + W / 2) / W; // 0 at the pinned (left) edge, 1 at the free edge
      const pin = u * u * (3 - 2 * u);
      const wave = Math.sin(u * 7.0 - t * 0.8 + y * 0.45) * 0.55;
      const belly = Math.sin(Math.PI * (y / H + 0.5)) * 1.6 * u;
      a[i + 2] = pin * (belly + wave + noise(x * 0.5, y * 0.5, t) * 1.1);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };

  let raf = 0, last = 0, visible = true;
  const t0 = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!visible || now - last < 1000 / 30) return;
    last = now;
    update((now - t0) / 1000);
    renderer.render(scene, camera);
  };
  update(2.4);
  renderer.render(scene, camera);
  if (!still) raf = requestAnimationFrame(frame);

  const seen = new IntersectionObserver((e) => { visible = e.some((x) => x.isIntersecting); });
  seen.observe(el);
  const resize = () => {
    if (!el.clientWidth) return;
    camera.aspect = el.clientWidth / el.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    if (still) renderer.render(scene, camera);
  };
  window.addEventListener("resize", resize);

  return () => {
    cancelAnimationFrame(raf);
    seen.disconnect();
    window.removeEventListener("resize", resize);
    geo.dispose(); mat.dispose(); renderer.dispose();
    renderer.domElement.remove();
  };
}
