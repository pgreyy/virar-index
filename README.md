# Virar Index

Virar Index (short: Virar). Strategies built from Coinbase tokenized stocks on Base: each slot holds a stock while it beats its crypto pair (ETH, cbBTC or USDC) and flips toward the crypto asset when it does not.

[Glossary](docs/GLOSSARY.md) · [Technical paper](docs/TECHNICAL_PAPER.md)

- `contracts/`: Foundry project, see `contracts/README.md`. `forge build && forge test`
- `engine/`: TypeScript (Node 20+, viem).
  - `npm run spike`: read-only Base mainnet checks (Coinbase token API, Chainlink feeds, Aerodrome quotes, Aave and Morpho).
  - `npm run fetch`: daily history (Tiingo stocks, Coinbase Exchange ETH and BTC).
  - `npm run liquidity`: lists Base pools per stock (DexScreener) and quotes executable routes (KyberSwap, Velora) against Chainlink.
  - `npm run backtest`: signal engine and backtest of the pre-registered variants; writes `engine/backtest/results.json`.
- `web/`: Next.js app, live at https://virar.greyy.cc. `npm ci && npm run build` (also run `npm ci` in `engine/`, whose signal code `/api/state` imports).
  - Overview, Indexes & Partner Board, Deposit & Composer, and Docs (the technical paper and glossary with KaTeX).
  - `GET /api/state`: live protocol state (onchain reads plus the signal engine, engine part cached 15 minutes). `GET /api/rebalances`: rebalance log from Rebalancer events.
  - `GET /api/snapshot`: daily Vercel Cron (21:30 UTC) that stores NAV per share, TVL and Chainlink prices for every index in Vercel Blob (`?backfill=1` fills every day since launch); needs `Authorization: Bearer $CRON_SECRET`. `GET /api/snapshots` serves them to the Live chart and the 7d and 30d returns.
  - Env: `BASE_RPC_URL`, `TIINGO_API_KEY`, `NEXT_PUBLIC_BUILDER_CODE` (appended to every write as an ERC-8021 suffix), `BLOB_READ_WRITE_TOKEN` (set by the Blob store), `CRON_SECRET`. Optional: `LOGS_RPC_URL`, `NEXT_PUBLIC_SHOW_INTRO` (default `true`; `?intro=1` forces the intro).
  - Design inputs: `web/design/design-tokens.json` and `web/design/virar-logo.svg`.

Copy `.env.example` to `.env` and fill in `TIINGO_API_KEY`. `BASE_RPC_URL` defaults to the public Base endpoint.

## Deploy and keeper

- `deployments/config.base.json`: everything the deploy sets (assets, feeds, strategies, caps, routers, rebalancer limits).
- `engine/deploy/deploy.ts`: deploys and configures all contracts on Base; every transaction carries the ERC-8021 Builder Code suffix. Ownership is two-step: the admin address is left as pending owner and accepts on each contract (`engine/deploy/accept.ts` prints the calls).
- `engine/deploy/check.ts`: checks owners, keeper and operator roles, caps and wiring onchain.
- `engine/deploy/dryrun.sh`: the full sequence (deploy, ownership acceptance, signal post, deposit, rebalance simulation, sweep) on a local Base fork.
- `engine/keeper/signal.ts`: daily after the US close, posts each strategy's target weights to the signal oracle.
- `engine/keeper/rebalance.ts`: during US hours, routes the net trades through KyberSwap (Velora as fallback) and calls the rebalancer Then parks idle USDC above the 10% liquid buffer in Aave (`engine/keeper/yield.ts`) and harvests the interest once a day (19:00 UTC run); it unparks first when a rebalance needs more USDC.
- `.github/workflows/keeper-*.yml`: the two keeper jobs on a schedule. They run only when the repository variable `KEEPER_ENABLED` is `true`, and need the secrets `KEEPER_PRIVATE_KEY`, `BASE_RPC_URL`, `TIINGO_API_KEY` and `BUILDER_CODE`.

