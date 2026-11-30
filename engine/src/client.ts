import "./env.js";
import { createPublicClient, http } from "viem";
import { base } from "viem/chains";

export const rpcUrl = process.env.BASE_RPC_URL || "https://mainnet.base.org";
export const client = createPublicClient({ chain: base, transport: http(rpcUrl, { batch: true, retryCount: 3 }) });
