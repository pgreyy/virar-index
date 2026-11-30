// Writes keeper/cost-curve.json from the newest liquidity run (a US-hours run when one exists).
// The keeper uses it only for the backtest's 0.4% cost gate, so signals match the backtest.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadCurves } from "../backtest/costs.js";

const c = loadCurves();
writeFileSync(resolve(new URL(".", import.meta.url).pathname, "cost-curve.json"), JSON.stringify(c, null, 2));
console.log(`cost curve from run at ${c.at} (US market open: ${c.usMarketOpen})`);
