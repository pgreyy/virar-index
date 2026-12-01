// virar-logo.svg, exact paths. Its variables are mapped to theme tokens so the left sail stays visible in dark mode.
import type { CSSProperties } from "react";

export const LOGO_PATHS = {
  pennant: "M24 5L18.5 6.8L23.3 8.8",
  leftSail: "M9 12.5C12.8 20.5 16.5 27 20.2 31.4C18.9 23.8 19.6 16.5 22.6 10C16.8 11.4 12.4 12.1 9 12.5Z",
  rightSail: "M24.8 9.6C23.8 17.2 23.8 24.4 24.5 31.4C29.3 26.2 33.1 19.6 35.1 12C31 14.1 27.9 12.7 24.8 9.6Z",
  hull: "M9.6 33.4C14.8 32.7 18.9 36.1 22.3 38.5C25.8 35.8 29.9 32.7 34.7 33.4C31.3 36.8 26.8 38.9 22.3 39.9C17.9 38.9 13.4 36.8 9.6 33.4Z",
};

export const mapped = {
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

/** Wordmark letters of virar-lockup.svg / virar-wordmark.svg (exact paths, in the wordmark group's own coordinates). */
/** Per-letter horizontal offsets of the tighter tracking in both files (same shapes). */
export const LETTER_DX = { v: 0, i: -3.4, r1: -9.5, a: -13.4, bar: -13.4, r2: -17.6 } as const;
/** Letter bounds inside the wordmark group: x 4 to 161.8 (the last R's right edge, 179.4 - 17.6), y 9 to 39. */
export const WORD_BOUNDS = { x0: 4, x1: 179.4 + LETTER_DX.r2, y0: 9, y1: 39 };
export const WORD = {
  v: "M4 9H12.2L20.4 31.2L28.6 9H36.6L24.2 39H16.6L4 9Z",
  r1: "M66 9H84.5C91.2 9 95.5 13 95.5 18.8C95.5 23.4 92.6 26.8 87.8 28L96.4 39H87.4L79.8 28.8H73.4V39H66V9ZM73.4 15.2V22.8H83.6C86.6 22.8 88.2 21.3 88.2 19C88.2 16.7 86.6 15.2 83.6 15.2H73.4Z",
  a: "M119.5 9H127.3L140 39H132L123.4 17.5L114.8 39H106.8L119.5 9Z",
  bar: "M113 28.5L133.8 24.8L132.4 29.8L111.6 33.5L113 28.5Z",
  r2: "M149 9H167.5C174.2 9 178.5 13 178.5 18.8C178.5 23.4 175.6 26.8 170.8 28L179.4 39H170.4L162.8 28.8H156.4V39H149V9ZM156.4 15.2V22.8H166.6C169.6 22.8 171.2 21.3 171.2 19C171.2 16.7 169.6 15.2 166.6 15.2H156.4Z",
};

function WordGroup({ x = 56 }: { x?: number }) {
  const at = (dx: number) => `translate(${dx},0)`;
  return (
    <g transform={`translate(${x}, 1)`}>
      <path d={WORD.v} fill="var(--ink-primary, #14243E)" />
      <g transform={at(LETTER_DX.i)}><rect x="46" y="9" width="7.4" height="30" rx="1" fill="var(--ink-primary, #14243E)" /></g>
      <g transform={at(LETTER_DX.r1)}><path d={WORD.r1} fill="var(--ink-primary, #14243E)" /></g>
      <g transform={at(LETTER_DX.a)}><path d={WORD.a} fill="var(--ink-primary, #14243E)" /></g>
      <g transform={at(LETTER_DX.bar)}><path d={WORD.bar} fill="var(--brand-accent, #7C94B8)" /></g>
      <g transform={at(LETTER_DX.r2)}><path d={WORD.r2} fill="var(--ink-primary, #14243E)" /></g>
    </g>
  );
}

/** virar-lockup.svg: mark plus wordmark, theme-mapped. `height` in px (width follows the 218 x 48 viewBox). */
export function Lockup({ height = 32, className }: { height?: number; className?: string }) {
  return (
    <svg height={height} width={(height * 218) / 48} viewBox="0 0 218 48" fill="none" xmlns="http://www.w3.org/2000/svg" style={mapped} className={className} role="img" aria-label="VIRAR">
      <g transform="translate(2, 2)">
        <path d={LOGO_PATHS.pennant} fill="var(--brand-accent, #7C94B8)" />
        <path d={LOGO_PATHS.leftSail} fill="var(--ink-primary, #14243E)" />
        <path d={LOGO_PATHS.rightSail} fill="var(--brand-primary, #2A4D88)" />
        <path d={LOGO_PATHS.hull} fill="var(--brand-accent, #7C94B8)" />
      </g>
      <WordGroup x={52} />
    </svg>
  );
}

/**
 * virar-wordmark.svg at exactly the container width. The viewBox is the letters' bounds (x 60 to 217.8, y 10 to 40)
 * with the bottom 18% left out, so the letters are cropped there. Colors come from the footer's --ft-word / --ft-bar.
 */
export function FooterWordmark() {
  const h = 30 * 0.82;
  return (
    <svg viewBox={`60 10 ${WORD_BOUNDS.x1 - WORD_BOUNDS.x0} ${h}`} className="block h-auto w-full" preserveAspectRatio="xMidYMin meet" xmlns="http://www.w3.org/2000/svg"
      style={{ "--ink-primary": "var(--ft-word)", "--brand-accent": "var(--ft-bar)" } as CSSProperties} role="img" aria-label="VIRAR">
      <WordGroup />
    </svg>
  );
}

/** virar-wordmark.svg uncropped, theme-mapped (letters text-primary, A crossbar text-muted). */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox={`60 10 ${WORD_BOUNDS.x1 - WORD_BOUNDS.x0} 30`} className={className} xmlns="http://www.w3.org/2000/svg" style={mapped} role="img" aria-label="VIRAR">
      <WordGroup />
    </svg>
  );
}
