"use client";
// 3D tension web: an equity crystal and a rival crystal joined by filaments; one node per Flagship slot sits between
// them at its live stock share. Colors come from the theme tokens; auto-rotation is off under reduced motion.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { SlotState } from "@/lib/types";

const cssColor = (name: string) => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#5B8DEF");

export default function TensionWeb({ slots }: { slots: SlotState[] }) {
  const box = useRef<HTMLDivElement>(null);
  const key = slots.map((s) => `${s.stock}${s.stockPct}${s.rival}`).join();

  useEffect(() => {
    const el = box.current;
    if (!el || !el.clientWidth) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 0.1, 100);
    camera.position.set(0, 0.6, 6.2);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);

    const accent = cssColor("--accent-primary"), positive = cssColor("--accent-positive"), muted = cssColor("--text-muted");
    const group = new THREE.Group();
    scene.add(group);
    const stockShare = slots.length ? slots.reduce((a, s) => a + s.stockPct, 0) / (100 * slots.length) : 0.5;
    const geo = new THREE.OctahedronGeometry(1, 1);
    const stockCrystal = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: positive, wireframe: true, transparent: true, opacity: 0.55 }));
    stockCrystal.position.set(0.9, -0.65, 0);
    stockCrystal.scale.setScalar(0.8 + stockShare * 0.9);
    const rivalCrystal = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: accent, wireframe: true, transparent: true, opacity: 0.55 }));
    rivalCrystal.position.set(-0.9, 0.65, 0);
    rivalCrystal.scale.setScalar(0.8 + (1 - stockShare) * 0.9);
    group.add(stockCrystal, rivalCrystal);

    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      pts.push(new THREE.Vector3(-0.9 + Math.cos(a) * 1.1, 0.65 + Math.sin(a) * 0.7, Math.sin(a * 2) * 0.7));
      pts.push(new THREE.Vector3(0.9 - Math.cos(a) * 1.1, -0.65 - Math.sin(a) * 0.7, -Math.sin(a * 2) * 0.7));
    }
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: muted, transparent: true, opacity: 0.4 })));

    const nodeGeo = new THREE.SphereGeometry(0.07, 12, 12);
    slots.forEach((s, i) => {
      const t = s.stockPct / 100; // 0 at the rival crystal, 1 at the stock crystal
      const a = (i / Math.max(1, slots.length)) * Math.PI * 2;
      const p = new THREE.Vector3().lerpVectors(rivalCrystal.position, stockCrystal.position, t);
      p.add(new THREE.Vector3(Math.cos(a) * 0.35, Math.sin(a) * 0.35, Math.sin(a) * 0.5));
      const node = new THREE.Mesh(nodeGeo, new THREE.MeshBasicMaterial({ color: t >= 0.5 ? positive : accent }));
      node.position.copy(p);
      group.add(node);
    });

    let drag = false, px = 0, py = 0, raf = 0;
    const down = (e: PointerEvent) => { drag = true; px = e.clientX; py = e.clientY; };
    const up = () => { drag = false; };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      group.rotation.y += (e.clientX - px) * 0.008;
      group.rotation.x += (e.clientY - py) * 0.008;
      px = e.clientX; py = e.clientY;
    };
    const resize = () => {
      if (!el.clientWidth) return;
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointermove", move);
    window.addEventListener("resize", resize);
    const animate = () => {
      raf = requestAnimationFrame(animate);
      if (!drag && !reduced) {
        group.rotation.y += 0.0035;
        stockCrystal.rotation.y += 0.005;
        rivalCrystal.rotation.y -= 0.005;
      }
      renderer.render(scene, camera);
    };
    animate();
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("resize", resize);
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return <div ref={box} className="h-[380px] w-full cursor-grab active:cursor-grabbing sm:h-[430px]" role="img" aria-label="3D view of the Flagship slots between stock and rival" />;
}
