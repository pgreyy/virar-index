import type { Config } from "tailwindcss";

// Colors and fonts are CSS variables generated from design/design-tokens.json (see src/lib/tokens.ts).
const v = (name: string) => `var(--${name})`;
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: v("bg-canvas"), surface: v("bg-surface"), subtle: v("bg-subtle"), elevated: v("bg-elevated"),
        "line-subtle": v("border-subtle"), "line-strong": v("border-strong"),
        ink: v("text-primary"), ink2: v("text-secondary"), muted: v("text-muted"),
        accent: v("accent-primary"), accent2: v("accent-secondary"), pos: v("accent-positive"),
        warn: v("accent-warning"), neg: v("accent-negative"), "on-accent": v("on-accent"),
      },
      fontFamily: { display: v("font-display"), body: v("font-body"), mono: v("font-mono"), placard: v("font-placard") },
      screens: { sm: "640px", md: "768px", lg: "1024px", xl: "1280px", "2xl": "1536px" },
      maxWidth: { page: "1440px" },
    },
  },
  plugins: [],
} satisfies Config;
