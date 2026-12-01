"use client";
// Subtle reveal on scroll for the children marked data-reveal. Only elements that start below the viewport are
// hidden (after mount), so the server HTML is complete and nothing already on screen flickers. Off under reduced motion.
import { useEffect, useRef, type ReactNode } from "react";

export function Reveal({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const items = [...el.querySelectorAll<HTMLElement>("[data-reveal]")].filter((x) => x.getBoundingClientRect().top > innerHeight);
    items.forEach((x, i) => { x.dataset.reveal = "hidden"; x.style.transitionDelay = `${(i % 5) * 60}ms`; });
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { (e.target as HTMLElement).dataset.reveal = "shown"; io.unobserve(e.target); }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.1 });
    items.forEach((x) => io.observe(x));
    return () => io.disconnect();
  }, []);
  return <div ref={root}>{children}</div>;
}
