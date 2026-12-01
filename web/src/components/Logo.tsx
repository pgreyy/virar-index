// virar-logo.svg, exact paths. Its variables are mapped to theme tokens so the left sail stays visible in dark mode.
import type { CSSProperties } from "react";

export const LOGO_PATHS = {
  pennant: "M24 5L18.5 6.8L23.3 8.8",
  leftSail: "M9 12.5C12.8 20.5 16.5 27 20.2 31.4C18.9 23.8 19.6 16.5 22.6 10C16.8 11.4 12.4 12.1 9 12.5Z",
  rightSail: "M24.8 9.6C23.8 17.2 23.8 24.4 24.5 31.4C29.3 26.2 33.1 19.6 35.1 12C31 14.1 27.9 12.7 24.8 9.6Z",
  hull: "M9.6 33.4C14.8 32.7 18.9 36.1 22.3 38.5C25.8 35.8 29.9 32.7 34.7 33.4C31.3 36.8 26.8 38.9 22.3 39.9C17.9 38.9 13.4 36.8 9.6 33.4Z",
};

const mapped = {
  "--ink-primary": "var(--text-primary)",
  "--brand-primary": "var(--accent-primary)",
  "--brand-accent": "var(--text-muted)",
} as CSSProperties;

export function LogoMark({ size = 28, className, title = "Virar" }: { size?: number; className?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" fill="none" xmlns="http://www.w3.org/2000/svg" style={mapped} className={className} role="img" aria-label={title}>
      <path d={LOGO_PATHS.pennant} fill="var(--brand-accent, #7C94B8)" />
      <path d={LOGO_PATHS.leftSail} fill="var(--ink-primary, #14243E)" />
      <path d={LOGO_PATHS.rightSail} fill="var(--brand-primary, #2A4D88)" />
      <path d={LOGO_PATHS.hull} fill="var(--brand-accent, #7C94B8)" />
    </svg>
  );
}

/** Header tile: 36px, mark 28px inside, canvas fill, strong 1px border, radius 4px. */
export function LogoTile({ size = 36 }: { size?: number }) {
  return (
    <span className="inline-flex items-center justify-center rounded-[4px] border border-line-strong bg-canvas" style={{ width: size, height: size }}>
      <LogoMark size={Math.round(size * 0.78)} />
    </span>
  );
}
