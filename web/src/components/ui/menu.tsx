"use client";
// Shared menu look: the navbar dropdown's entrance (fade, 4px rise, scale 0.98 to 1, ~160 ms) and its row hover (soft
// highlight, the icon tile fills with accent). Used by the navbar, the wallet menu and Select.
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ElementType, type ReactNode } from "react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const MENU_MOTION = {
  initial: { opacity: 0, y: 4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 4, scale: 0.98 },
  transition: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
} as const;

export const MENU_PANEL = "border border-border bg-popover p-1.5";
export const menuRow = (active = false) =>
  cn(
    "group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm text-ink transition-colors duration-150",
    "hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none motion-reduce:transition-none",
    active && "bg-primary/10",
  );
export function IconTile({ icon: Icon }: { icon: ElementType }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors duration-150 group-hover:bg-accent group-hover:text-accent-foreground group-focus-visible:bg-accent group-focus-visible:text-accent-foreground">
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

/** Animated popover panel; `align` places it under its trigger. */
export function MenuPanel({ open, children, align = "left", className, id, role = "menu" }: {
  open: boolean; children: ReactNode; align?: "left" | "right"; className?: string; id?: string; role?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div id={id} role={role} {...MENU_MOTION}
          className={cn("absolute top-full z-50 mt-2 min-w-full origin-top", align === "right" ? "right-0" : "left-0", MENU_PANEL, className)}
          style={{ borderRadius: 16, boxShadow: "var(--shadow-popover)" }}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Pill-shaped select with an animated listbox (keyboard: arrows, Home/End, Enter, Escape). */
export function Select<T extends string | number>({ value, options, onChange, ariaLabel, className, size = "md" }: {
  value: T; options: { value: T; label: ReactNode; hint?: ReactNode }[]; onChange: (v: T) => void; ariaLabel: string; className?: string; size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  useEffect(() => { if (open) setCursor(Math.max(0, options.findIndex((o) => o.value === value))); }, [open, options, value]);
  const pick = (i: number) => { onChange(options[i].value); setOpen(false); };
  return (
    <div ref={box} className={cn("relative", className)}
      onKeyDown={(e) => {
        if (e.key === "Escape") { setOpen(false); return; }
        if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(true); return; }
        if (!open) return;
        if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(options.length - 1, c + 1)); }
        if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
        if (e.key === "Home") { e.preventDefault(); setCursor(0); }
        if (e.key === "End") { e.preventDefault(); setCursor(options.length - 1); }
        if (e.key === "Enter") { e.preventDefault(); pick(cursor); }
      }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        className={buttonClass("secondary", size, "w-full justify-between font-normal")}>
        <span className="truncate">{current?.label}</span>
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      <MenuPanel open={open} id={`${id}-list`} role="listbox" className="max-h-80 w-full overflow-y-auto">
        {options.map((o, i) => (
          <button key={String(o.value)} type="button" role="option" aria-selected={o.value === value}
            onMouseEnter={() => setCursor(i)} onClick={() => pick(i)} className={menuRow(i === cursor)}>
            <span className="flex-1">
              <span className="block text-sm">{o.label}</span>
              {o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}
            </span>
            {o.value === value && <Check className="h-4 w-4 text-accent" aria-hidden="true" />}
          </button>
        ))}
      </MenuPanel>
    </div>
  );
}
