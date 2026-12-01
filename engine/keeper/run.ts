// Runs one deployed strategy through the backtest simulator exactly as the daily signal job does: the strategy's variant
// (V2 Steady or V3 High Octane), its partner mode, and trading costs from the measured cost curve at the index's TVL cap.
import { STRATEGIES, VARIANTS } from "../backtest/config.js";
import { costAt, type Curve } from "../backtest/costs.js";
import { simulate, type Market } from "../backtest/sim.js";

/** `s` is one entry of deployments/config.base.json strategies; `curves` the curves of keeper/cost-curve.json. */
export function runDeployed(s: any, curves: Record<string, Curve>, fundUsd: number, m: Market) {
  const spec = STRATEGIES.find((x) => x.id === s.engineStrategy)!;
  const v = VARIANTS.find((x) => x.id === s.variant)!;
  const params = { ...v.params, dynamicPartners: !!s.dynamicPartners };
  const r = simulate(spec, m, params, (a, frac) => frac * costAt(curves[a], frac * fundUsd));
  return { spec, params, r };
}
