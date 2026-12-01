"use client";
import { usePathname } from "next/navigation";
import { SHOW_STUDIO, useUi, type Archetype } from "@/components/providers";

export const ARCHETYPES: { id: Archetype; n: string; label: string; short: string; button: string }[] = [
  { id: "CAPSULE", n: "01", label: "KINETIC LIQUID CAPSULE", short: "Liquid Capsule", button: "1. Liquid Capsule" },
  { id: "MONOLITH", n: "02", label: "3D TENSION WEB", short: "3D Tension Web", button: "2. 3D Tension Web" },
  { id: "WAKE", n: "03", label: "LONGITUDINAL WAKE", short: "Longitudinal Wake", button: "3. Longitudinal Wake" },
  { id: "EDITORIAL", n: "04", label: "SWISS SPLIT", short: "Swiss Split", button: "4. Swiss Split" },
];

export function ArchetypeRibbon() {
  const path = usePathname();
  const { archetype, setArchetype } = useUi();
  if (!SHOW_STUDIO || path !== "/") return null;
  const cur = ARCHETYPES.find((a) => a.id === archetype)!;
  return (
    <div className="border-b border-line-subtle bg-surface">
      <div className="num mx-auto flex min-h-10 max-w-page flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-xs sm:px-6">
        <div className="flex items-center gap-2">
          <span className="text-muted">LAYOUT ARCHETYPE:</span>
          <span className="font-semibold text-accent">{cur.n} / {cur.label}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {ARCHETYPES.map((a) => (
            <button key={a.id} onClick={() => setArchetype(a.id)} aria-pressed={archetype === a.id}
              className={`whitespace-nowrap rounded-[2px] px-2.5 py-1 ${archetype === a.id ? "bg-accent text-on-accent" : "border border-line-strong text-ink2"}`}>
              {a.button}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
