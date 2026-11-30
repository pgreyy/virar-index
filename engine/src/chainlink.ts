import { formatUnits, type Address } from "viem";
import { client } from "./client.js";
import { aggregatorAbi } from "./abis.js";
import { CRYPTO_FEEDS, EQUITY_FEEDS, TICKERS, type Ticker } from "./addresses.js";

export async function feedPrice(address: Address) {
  const [dec, rd] = await Promise.all([
    client.readContract({ address, abi: aggregatorAbi, functionName: "decimals" }),
    client.readContract({ address, abi: aggregatorAbi, functionName: "latestRoundData" }),
  ]);
  return { price: Number(formatUnits(rd[1], dec)), updatedAt: Number(rd[3]) };
}

/** Chainlink USD prices for the 8 stocks plus ETH and BTC. */
export async function allPrices(): Promise<Record<Ticker | "ETH" | "BTC", { price: number; updatedAt: number }>> {
  const out: any = {};
  for (const t of TICKERS) out[t] = await feedPrice(EQUITY_FEEDS[t]);
  out.ETH = await feedPrice(CRYPTO_FEEDS.ETH);
  out.BTC = await feedPrice(CRYPTO_FEEDS.BTC);
  return out;
}
