# Virar Index: guide for judges

Virar Index runs six onchain indexes on Base that pair Coinbase tokenized stocks with ETH, cbBTC or USDC. Each stock holds its position while it beats its rival and rotates into the rival when it does not. This page maps each Stocks Maxxing judging criterion to evidence in this repository and onchain. Track: **Programmable Stock Markets, Base**.

Live app: [virar.greyy.cc](https://virar.greyy.cc). Demo video (about 2 minutes): [https://youtu.be/Si1_KYNhSjE](https://youtu.be/Si1_KYNhSjE). Contracts and transaction hashes: [README, Live on Base mainnet](../README.md#live-on-base-mainnet). Full method: [TECHNICAL_PAPER.md](TECHNICAL_PAPER.md).

| Criterion | Short evidence |
|---|---|
| Innovation | Dynamic partners by dual momentum; majority-first pair naming |
| Technical depth | 14 onchain invariants, ERC sizing with a volatility target, cross-index netting, Chainlink-checked execution |
| Usability | Live app with instant and queued flows, live ticker, slot matrix, Flip Radar, rendered docs |
| Business / traction | 0.50% a year fee, no token, netting economics; live mainnet deposit and rebalance |
| Use of Base tokenized stocks | 8 Coinbase tokenized stocks, Chainlink 24/5 feeds, Base DEX routing, Aave V3 Base, ERC-8021 Builder Code |

## Innovation

Most trend products ask one question: hold the asset or go to cash. Virar asks two. The first is which rival a stock should be measured against today: ETH, BTC or cash. The second is whether the stock is beating that rival.

In the Flagship index, ETH and BTC are scored every day by three-horizon momentum against USD, and USDC is fixed at 0. So cash wins only when both crypto assets trend down. Each stock then votes on the ratio of its price to the chosen rival's, and the vote sets how much of the slot holds the stock (100, 67, 33 or 0%). A partner switch needs a 10-session lead. If ETH or BTC would breach its cap (40% and 30%), the weakest slots move to their next-best rival.

Names follow the money: a slot reads TSLA/USDC while TSLA holds most of it and USDC/NVDA once cash does.

The code is `choosePartners` in [engine/backtest/sim.ts](../engine/backtest/sim.ts); the tie-break rule is tested in [engine/backtest/partners.test.ts](../engine/backtest/partners.test.ts). The method is in [paper §5](TECHNICAL_PAPER.md#5-partner-selection-dual-momentum). The live view is the [Rivals page](https://virar.greyy.cc/rivals).

## Technical depth

- **The engine** ([engine/backtest/sim.ts](../engine/backtest/sim.ts)):
  - It sizes slots by equal risk contribution, solved by cyclical coordinate descent on an exponentially weighted covariance of asset returns.
  - A volatility target (20% a year for Steady, 40% for High Octane) scales the index into USDC.
  - Every change passes confirmation days, a cooldown and a cost gate built from measured DEX quotes. The quotes are in [engine/keeper/cost-curve.json](../engine/keeper/cost-curve.json).
- **One code path.** The same engine posts the daily targets ([engine/keeper/signal.ts](../engine/keeper/signal.ts)) and serves the app's live state ([web/src/lib/server/engine.ts](../web/src/lib/server/engine.ts)).
- **The contracts** ([contracts/src](../contracts/src)) enforce 14 invariants, listed in [paper §11](TECHNICAL_PAPER.md#11-onchain-invariants):
  - Posted weights must sum to 100% and respect the slot and ETH/BTC caps.
  - Every swap is whitelisted, has USDC on one side, is at most \$10k, stays inside a 150 bps basis band against Chainlink and meets a Chainlink-derived minimum output.
  - Each rebalance nets all six indexes, closes every net within \$2, and proves the vault's tokens back every book.
  - Deposits and redemptions settle instantly in session and through a free queue otherwise.
- **Tests** are in [contracts/test](../contracts/test).

## Usability

The app at [virar.greyy.cc](https://virar.greyy.cc) shows live state from the chain and the engine:

- a ticker of every Flagship pair with its score and split;
- the Liquid Capsule hero with a score simulator;
- a slot matrix with votes, weights, risk share and the distance to the next flip;
- a Flip Radar across all indexes;
- a rebalance log built from onchain events.

**Deposits** use the user's own wallet: an injected wallet or Coinbase Wallet, with no WalletConnect project id needed. The app approves USDC, deposits instantly in session, and queues for free when feeds are paused. Redemptions above the instant liquidity queue automatically and are claimed later. **Switch index** moves a position from one index to another without touching USDC: free through the queue (the keeper finishes it at the next price round) or instant in one transaction, with the approval and the switch sent as one batched call where the wallet supports it ([VirarSwitcher.sol](../contracts/src/VirarSwitcher.sol), tests in [VirarSwitcher.t.sol](../contracts/test/VirarSwitcher.t.sol) and a Base fork test in [VirarSwitcherFork.t.sol](../contracts/test/fork/VirarSwitcherFork.t.sol)). Revert reasons are shown in plain words.

**Docs** render the technical paper and glossary with KaTeX. The **Contracts** page lists every address with its verification status.

## Business / traction

- **Fees:** a 0.50% a year management fee, streamed as fee shares. There is no token.
- **Yield:** idle USDC is lent on Aave V3 Base, and 100% of the interest goes to holders.
- **Exit fees:** the instant exit fee and the off-hours fee stay in the vault for the remaining holders.
- **Shared vault:** opposite trades across indexes cancel before reaching a DEX. Every added index lowers trading costs for the existing ones, which is the economic reason to grow the shelf of indexes rather than launch separate vaults.
- **Traction** is honest and small:
  - The system is live on Base mainnet with a real deposit ([0x99ddc7ff…](https://base.blockscout.com/tx/0x99ddc7ffc7e647757f7de53daab538931e438d7c10e41f383346da759d89c73f)) and a real netted rebalance ([0x6f4e9f4b…](https://base.blockscout.com/tx/0x6f4e9f4bc1f09a40433d33349bbdd4ea2d94f2ec590172df6f542b96fcfd6000)).
  - TVL is a smoke-test amount (about \$20).
  - Vault v2 went live on 15 Dec 2026 ([deploy 0x8433db13…](https://base.blockscout.com/tx/0x8433db13f0e7de46687a3925458c9cdc4be61d69711162b03f36679390068c6d), address [0x558B93b9…](https://base.blockscout.com/address/0x558B93b94280b7C80262730d83DbE0861640C60E)). The app, the agent API and the Bankr skill use it; v1 is legacy and its holders move to v2 from Portfolio ([docs/VAULT_V2.md](VAULT_V2.md)).
  - Caps of \$10k to \$15k per index are set from measured liquidity.
- **Performance:** the backtested out-of-sample Flagship Steady result (26.8% a year, Sharpe 1.37, max drawdown −16.9%, 2023-01 to 2026-11) is in [results.json](../engine/backtest/results.json) and [paper §12](TECHNICAL_PAPER.md). Backtested, not a promise.

## Use of Base tokenized stocks

- **The stocks:** Virar is built around the 8 Coinbase tokenized stocks on Base (NVDA, META, GOOGL, AMZN, TSLA, MSTR, MSFT, AAPL).
- **Pricing:** they are priced by Chainlink's 24/5 equity feeds, which respect the session window and staleness rules ([engine/src/session.ts](../engine/src/session.ts), [VirarSignalOracle.sol](../contracts/src/VirarSignalOracle.sol)).
- **Trading:** they trade against USDC through KyberSwap and Velora on Base.
- **Configuration:** asset addresses, feeds, heartbeats and caps are in [deployments/config.base.json](../deployments/config.base.json).
- **Liquidity:** depth was measured per stock and per size before the caps were set ([paper §8.5 to §8.6](TECHNICAL_PAPER.md)).
- **Yield:** idle USDC goes to Aave V3 on Base.
- **Builder Code:** every transaction from the deploy scripts, keepers and web app carries the ERC-8021 Builder Code suffix ([engine/src/builderCode.ts](../engine/src/builderCode.ts), [web/src/lib/wagmi.ts](../web/src/lib/wagmi.ts)).
