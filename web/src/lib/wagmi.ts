import { createConfig, http } from "wagmi";
import { base } from "wagmi/chains";
import { coinbaseWallet, injected } from "wagmi/connectors";

// Injected wallets (MetaMask, Rabby) and Coinbase Wallet. No WalletConnect: it needs a project id.
export const wagmiConfig = createConfig({
  chains: [base],
  connectors: [injected(), coinbaseWallet({ appName: "Virar Index" })],
  transports: { [base.id]: http(process.env.NEXT_PUBLIC_BASE_RPC_URL || "https://mainnet.base.org") },
  ssr: true,
});

export { builderSuffix } from "./builder";

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
