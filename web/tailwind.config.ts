import type { Config } from "tailwindcss";

// Colors and fonts are CSS variables generated from design/design-tokens.json (see src/lib/tokens.ts).
const v = (name: string) => `var(--${name})`;
/** A token color that also supports Tailwind opacity modifiers (bg-primary/10), via color-mix and <alpha-value>. */
const va = (name: string) => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`;
export default {
  content: ["./src/**/*.{ts,tsx}"],
  // hover styles only on devices that can hover (touch keeps the press feedback)
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      colors: {
        canvas: v("bg-canvas"), surface: v("bg-surface"), subtle: v("bg-subtle"), elevated: v("bg-elevated"),
        "line-subtle": v("border-subtle"), "line-strong": v("border-strong"),
        ink: v("text-primary"), ink2: v("text-secondary"), muted: v("text-muted"),
        accent2: v("accent-secondary"), pos: v("accent-positive"),
        warn: v("accent-warning"), neg: v("accent-negative"), "on-accent": v("on-accent"),
        // shadcn/ui names mapped onto the Virar tokens, so components from components/ui work unchanged
        background: va("bg-canvas"), foreground: va("text-primary"),
        primary: { DEFAULT: va("accent-primary"), foreground: va("on-accent") },
        "muted-foreground": va("text-secondary"), // ("muted" itself stays the app's text-muted color)
        accent: { DEFAULT: va("accent-primary"), foreground: va("on-accent") },
        popover: { DEFAULT: va("bg-elevated"), foreground: va("text-primary") },
        border: va("border-strong"), ring: va("accent-primary"),
      },
      fontFamily: { display: v("font-display"), body: v("font-body"), mono: v("font-mono"), placard: v("font-placard") },
      screens: { sm: "640px", md: "768px", lg: "1024px", xl: "1280px", "2xl": "1536px" },
      maxWidth: { page: "1440px" },
    },
  },
  plugins: [],
} satisfies Config;
