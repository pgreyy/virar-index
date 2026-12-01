// Emits the CSS variables of design/design-tokens.json: dark (Glacial Salt & Deep Ocean) on :root,
// light (Monolith Noir & Base Cobalt) on :root[data-theme="light"]. These are the only palettes.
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
  `:root{${vars(tokens.color.dark as Record<string, string>)}--grain-opacity:${tokens.effects.grainOpacity.dark};${common}}` +
  `:root[data-theme="light"]{${vars(tokens.color.light as Record<string, string>)}--grain-opacity:${tokens.effects.grainOpacity.light}}`;

export const stateColors = tokens.stateColors as Record<string, string>;
