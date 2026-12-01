import { Attribution } from "ox/erc8021";
import type { Hex } from "viem";
import { createConfig, http } from "wagmi";
import { base } from "wagmi/chains";
import { coinbaseWallet, injected } from "wagmi/connectors";
import deployment from "../../../deployments/base.json";

// Injected wallets (MetaMask, Rabby) and Coinbase Wallet. No WalletConnect: it needs a project id.
export const wagmiConfig = createConfig({
  chains: [base],
  connectors: [injected(), coinbaseWallet({ appName: "Virar Index" })],
  transports: { [base.id]: http(process.env.NEXT_PUBLIC_BASE_RPC_URL || "https://mainnet.base.org") },
  ssr: true,
});

/** ERC-8021 Builder Code suffix appended to every write (dataSuffix). Falls back to the suffix the deploy used. */
export const builderSuffix: Hex = process.env.NEXT_PUBLIC_BUILDER_CODE
  ? Attribution.toDataSuffix({ codes: [process.env.NEXT_PUBLIC_BUILDER_CODE] })
  : (deployment.builderCodeSuffix as Hex);

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
