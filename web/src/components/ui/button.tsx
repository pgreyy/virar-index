"use client";
// Shared pill controls with the navbar's feel. Hover: background fades in over 150 ms (only on devices that hover;
// tailwind.config future.hoverOnlyWhenSupported). Press: scale 0.97 for 100 ms. Focus-visible: 2px accent ring with a
// 2px offset. Primary buttons brighten on hover and nudge a trailing <Arrow /> 3px right. Reduced motion: instant.
import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "warn";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-mono font-semibold " +
  "transition-[background-color,color,border-color,filter,transform] duration-150 ease-out " +
  "active:scale-[0.97] active:duration-100 motion-reduce:transition-none motion-reduce:active:scale-100 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas " +
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:brightness-110",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-subtle",
  outline: "border border-line-strong bg-transparent text-ink2 hover:bg-primary/10 hover:text-ink",
  ghost: "bg-transparent text-ink2 hover:bg-primary/10 hover:text-ink",
  warn: "border border-warn bg-transparent text-warn hover:bg-subtle",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 px-3 text-[11px]",
  md: "h-9 px-4 text-xs",
  lg: "h-11 px-5 text-xs uppercase tracking-wider",
};

export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md", className?: string) =>
  cn(BASE, VARIANTS[variant], SIZES[size], className);

type Common = { variant?: ButtonVariant; size?: ButtonSize };

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & Common>(
  ({ variant, size, className, type = "button", ...props }, ref) => (
    <button ref={ref} type={type} className={buttonClass(variant, size, className)} {...props} />
  ),
);
Button.displayName = "Button";

/** A link that looks and behaves like a Button. */
export function ButtonLink({ href, variant, size, className, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & Common & { href: string }) {
  return <Link href={href} className={buttonClass(variant, size, className)} {...props} />;
}

/** Trailing arrow that nudges 3px right when its button is hovered. */
export const Arrow = () => (
  <span aria-hidden="true" className="inline-block transition-transform duration-150 group-hover:translate-x-[3px] motion-reduce:transition-none">→</span>
);

export type TxStatus = "idle" | "confirm" | "pending" | "success";

/**
 * Button for a transaction: idle label, then "Confirm in wallet…" with a spinner, "Pending…" while the transaction is
 * mined, and a brief check on success. Every label is laid out in the same grid cell, so the width never changes.
 */
export const TxButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & Common & { status: TxStatus; children: ReactNode }>(
  ({ status, children, className, disabled, ...props }, ref) => {
    const states: { key: TxStatus; icon: ReactNode; text: ReactNode }[] = [
      { key: "idle", icon: null, text: children },
      { key: "confirm", icon: <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />, text: "Confirm in wallet…" },
      { key: "pending", icon: <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />, text: "Pending…" },
      { key: "success", icon: <Check className="h-3.5 w-3.5" aria-hidden="true" />, text: "Done" },
    ];
    const busy = status !== "idle";
    return (
      <Button ref={ref} disabled={disabled && !busy} aria-busy={busy || undefined} aria-live="polite"
        className={cn(busy && "pointer-events-none", className)} {...props}>
        <span className="grid">
          {states.map((s) => (
            <span key={s.key} aria-hidden={s.key !== status}
              className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", s.key === status ? "visible" : "invisible")}>
              {s.icon}{s.text}
            </span>
          ))}
        </span>
      </Button>
    );
  },
);
TxButton.displayName = "TxButton";
