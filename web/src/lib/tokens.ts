// Emits the CSS variables of design/design-tokens.json: dark on :root, light on :root[data-theme="light"].
import tokens from "../../design/design-tokens.json";

const vars = (o: Record<string, string>) =>
  Object.entries(o)
    .filter(([k]) => k.startsWith("--"))
    .map(([k, v]) => `${k}:${v};`)
    .join("");

const m = tokens.motion;
const common = [
  `--ease-standard:${m.easing.standard}`,
  `--ease-exit:${m.easing.exit}`,
  `--dur-fast:${m.duration.fast}`,
  `--dur-base:${m.duration.base}`,
  `--dur-capsule:${m.duration.capsuleFill}`,
  `--dur-polarity:${m.duration.polarity}`,
  `--dur-wave:${m.duration.waveSpin}`,
  `--dur-beacon:${m.duration.beaconPulse}`,
  `--shadow-popover:${tokens.shadow.popover}`,
  `--shadow-capsule:${tokens.shadow.capsuleInset}`,
].join(";");

export const tokenCss =
  `:root{${vars(tokens.color.dark as Record<string, string>)}--grain-opacity:${tokens.effects.grainOpacity.dark};--wordmark-opacity:0.06;--pattern-opacity:0.05;${common}}` +
  `:root[data-theme="light"]{${vars(tokens.color.light as Record<string, string>)}--grain-opacity:${tokens.effects.grainOpacity.light};--wordmark-opacity:0.07;--pattern-opacity:0.06}`;

export const stateColors = tokens.stateColors as Record<string, string>;
export const fontPairings = tokens.typography.pairings;
export const lockedPalette = { dark: tokens.color.dark.paletteName, light: tokens.color.light.paletteName };

/** Alternate palettes for the Studio drawer only (values from the prototype's PALETTES object, as the tokens file notes). */
export const PALETTES: Record<string, { label: string; dark: Record<string, string>; light: Record<string, string> }> = {
  GLACIAL_WAKE: { label: "Glacial Salt & Deep Ocean (Ref 1)", dark: {}, light: {} }, // locked dark: the token values
  MONOLITH_SILVER: { label: "Monolith Noir & Base Cobalt (Ref 4)", dark: {}, light: {} }, // locked light: the token values
  TEAK_REGATTA: {
    label: "Teak Deck & Buoy Orange (Ref 3)",
    dark: { "--bg-canvas": "#06131C", "--bg-surface": "#092634", "--bg-subtle": "#0E3346", "--bg-elevated": "#134158", "--border-subtle": "#153F54", "--border-strong": "#235B77", "--text-primary": "#F9F9F9", "--text-secondary": "#C5D3DC", "--text-muted": "#7D99AA", "--accent-primary": "#FF6E42", "--accent-secondary": "#004E72", "--accent-positive": "#10B981", "--accent-warning": "#FF6E42" },
    light: { "--bg-canvas": "#F9F9F9", "--bg-surface": "#FFFFFF", "--bg-subtle": "#EEF3F6", "--bg-elevated": "#FFFFFF", "--border-subtle": "#DCE5EB", "--border-strong": "#B8C9D4", "--text-primary": "#092634", "--text-secondary": "#345161", "--text-muted": "#637F8F", "--accent-primary": "#FF6E42", "--accent-secondary": "#004E72", "--accent-positive": "#059669", "--accent-warning": "#E85325" },
  },
  LIGHTHOUSE_SIGNAL: {
    label: "Lighthouse Signal & Sail (Ref 6)",
    dark: { "--bg-canvas": "#061822", "--bg-surface": "#092433", "--bg-subtle": "#103144", "--bg-elevated": "#163F56", "--border-subtle": "#183C52", "--border-strong": "#275773", "--text-primary": "#F4F1EE", "--text-secondary": "#B7C3C9", "--text-muted": "#8E9FA8", "--accent-primary": "#D91E48", "--accent-secondary": "#591624", "--accent-positive": "#10B981", "--accent-warning": "#F59E0B" },
    light: { "--bg-canvas": "#F4F1EE", "--bg-surface": "#FAF8F6", "--bg-subtle": "#E6E2DD", "--bg-elevated": "#FFFFFF", "--border-subtle": "#D5D0CA", "--border-strong": "#AEB7BD", "--text-primary": "#062534", "--text-secondary": "#324B57", "--text-muted": "#677B85", "--accent-primary": "#A50B2E", "--accent-secondary": "#004E72", "--accent-positive": "#059669", "--accent-warning": "#D97706" },
  },
};
