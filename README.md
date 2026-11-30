# Virar Index

Virar Index (short: Virar). Strategies built from Coinbase tokenized stocks on Base: each slot holds a stock while it beats its crypto pair (ETH, cbBTC or USDC) and flips toward the crypto asset when it does not.

- `contracts/`: Foundry project, see `contracts/README.md`. `forge build && forge test`
- `engine/`: TypeScript (Node 20+, viem).
  - `npm run spike`: read-only Base mainnet checks (Coinbase token API, Chainlink feeds, Aerodrome quotes, Aave and Morpho).
  - `npm run fetch`: daily history (Tiingo stocks, Coinbase Exchange ETH and BTC).
  - `npm run liquidity`: lists Base pools per stock (DexScreener) and quotes executable routes (KyberSwap, Velora) against Chainlink.
  - `npm run backtest`: signal engine and backtest of the pre-registered variants; writes `engine/backtest/results.json`.
- `web/`: app (empty for now).

Copy `.env.example` to `.env` and fill in `TIINGO_API_KEY`. `BASE_RPC_URL` defaults to the public Base endpoint.
