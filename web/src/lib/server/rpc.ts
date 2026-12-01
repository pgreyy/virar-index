import { createPublicClient, http } from "viem";
import { base } from "viem/chains";

export const rpcUrl = () => process.env.BASE_RPC_URL || "https://mainnet.base.org";
export const client = () =>
  createPublicClient({ chain: base, transport: http(rpcUrl(), { retryCount: 2, timeout: 20_000 }), batch: { multicall: true } });
