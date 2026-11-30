// npx tsx --test backtest/partners.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankPartners } from "./sim.js";

test("WETH/cbBTC tie: keep the current partner, else the higher 3-month return", () => {
  const scores = { USD: 0, ETH: 3, BTC: 3 } as const;
  const ret = { USD: 0, ETH: 0.05, BTC: 0.12 } as const;
  assert.equal(rankPartners({ ...scores }, "ETH", { ...ret })[0], "ETH"); // current partner kept despite lower return
  assert.equal(rankPartners({ ...scores }, "USD", { ...ret })[0], "BTC"); // no incumbent: higher 3-month return
  assert.equal(rankPartners({ ...scores }, null, { ...ret, ETH: 0.2 })[0], "ETH");
  assert.equal(rankPartners({ USD: 0, ETH: -1, BTC: -3 }, "ETH", { ...ret })[0], "USD"); // both negative: USDC
  assert.equal(rankPartners({ USD: 0, ETH: 1, BTC: 3 }, "ETH", { ...ret })[0], "BTC"); // no tie: score decides
});
