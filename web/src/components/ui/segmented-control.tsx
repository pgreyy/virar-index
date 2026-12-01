"use client";
// A group of options with one sliding indicator, like the navbar's hover pill: the indicator rests on the selected item
// and glides (soft spring, ~250 ms) to the item under the mouse. Touch: no hover tracking, the indicator follows the
// selection. Reduced motion: MotionConfig reducedMotion="user" (providers) makes the move instant.
import { motion } from "framer-motion";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SegmentOption<T extends string | number> = { value: T; label: ReactNode; disabled?: boolean };

export const INDICATOR_SPRING = { type: "spring", stiffness: 420, damping: 36, mass: 0.8 } as const;

export function SegmentedControl<T extends string | number>({
  options, value, onChange, ariaLabel, size = "md", className, itemClassName, role = "tablist",
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string; // e.g. "grid grid-cols-4" for a grid of options
  itemClassName?: string;
  role?: "tablist" | "radiogroup";
}) {
  const id = useId();
  const [hover, setHover] = useState<T | null>(null);
  const on = hover ?? value;
  const itemRole = role === "tablist" ? "tab" : "radio";
  return (
    <div role={role} aria-label={ariaLabel} onPointerLeave={() => setHover(null)}
      className={cn("relative inline-flex items-center gap-0.5 rounded-full border border-line-subtle bg-canvas p-1", className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button key={String(o.value)} type="button" role={itemRole}
            aria-selected={role === "tablist" ? selected : undefined}
            aria-checked={role === "radiogroup" ? selected : undefined}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(o.value); }}
            onFocus={() => setHover(o.value)}
            onBlur={() => setHover(null)}
            className={cn(
              "relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-full font-mono transition-[color,transform] duration-150",
              "active:scale-[0.97] active:duration-100 motion-reduce:transition-none motion-reduce:active:scale-100",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
              "disabled:cursor-not-allowed disabled:opacity-40",
              size === "sm" ? "h-7 px-3 text-[11px]" : "h-8 px-3.5 text-xs",
              selected ? "font-semibold text-ink" : "text-ink2 hover:text-ink",
              itemClassName,
            )}>
            {on === o.value && (
              <motion.span layoutId={`${id}-indicator`} transition={INDICATOR_SPRING} aria-hidden="true"
                className={cn("absolute inset-0 rounded-full", selected ? "bg-primary/20" : "bg-primary/10")} />
            )}
            <span className="relative z-10">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
