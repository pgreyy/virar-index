<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <img src="docs/assets/banner-light.svg" alt="Virar Index. Every stock picks its strongest rival." width="100%">
</picture>

**Virar Index runs six onchain indexes on Base that pair Coinbase tokenized stocks with ETH, cbBTC or USDC. Each stock holds its position while it beats its rival and rotates into the rival when it does not.**

[Live app](https://virar.greyy.cc) · [Whitepaper (PDF)](docs/Virar_Whitepaper.pdf) · [Technical paper](docs/TECHNICAL_PAPER.md) · [Contracts](#live-on-base-mainnet) · [What's next](docs/ROADMAP.md) · [Demo video](https://youtu.be/Si1_KYNhSjE)

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

</div>

## Watch the demo

[![Virar Index demo video: every stock picks its strongest rival](docs/assets/demo-thumbnail.png)](https://youtu.be/Si1_KYNhSjE)

A walkthrough of the live app on Base mainnet, about 2 minutes: [https://youtu.be/Si1_KYNhSjE](https://youtu.be/Si1_KYNhSjE)

## TL;DR for judges

- **What it is:** six indexes in one shared ERC-4626-style vault on Base. Each index is a basket of slots, and each slot pairs a Coinbase tokenized stock (NVDA, META, GOOGL, AMZN, TSLA, MSTR, MSFT, AAPL) with a rival: ETH, cbBTC or USDC.
- **Track:** Programmable Stock Markets, Base.
- **Live on Base mainnet:** 7 contracts and 6 share tokens, all verified on Sourcify (exact match). There has been a real deposit and a real netted rebalance, and the app is live at [virar.greyy.cc](https://virar.greyy.cc). Transaction hashes are [below](#live-on-base-mainnet).
- **The core mechanism:** *dynamic partners*. Each stock picks its strongest rival every day by dual momentum: ETH and BTC are scored against USD, and USDC is fixed at 0. Then the stock's own trend against that rival sets how much of the slot holds the stock.
- **Headline result (backtested, not a promise):** out of sample, 2023-01 to 2026-11, with measured US-hours trading costs, the Flagship Steady index returned **26.8% a year with a Sharpe ratio of 1.37 and a maximum drawdown of −16.9%**. An equal-weight hold of the 8 stocks had a Sharpe of 1.23 and a −36.0% drawdown.

## Judging criteria map

| Criterion | Evidence in this repo |
|---|---|
| **Innovation** | Dynamic partner choice by dual momentum: [`choosePartners` in engine/backtest/sim.ts](engine/backtest/sim.ts), [paper §5](docs/TECHNICAL_PAPER.md#5-partner-selection-dual-momentum). Majority-first pair names ([live Rivals page](https://virar.greyy.cc/rivals)). |
| **Technical depth** | 14 invariants enforced onchain ([paper §11](docs/TECHNICAL_PAPER.md#11-onchain-invariants)). Equal-risk-contribution sizing with a volatility target ([sim.ts](engine/backtest/sim.ts), [paper §6](docs/TECHNICAL_PAPER.md#6-portfolio-construction)). Netting of all six indexes in one batch ([VirarRebalancer.sol](contracts/src/VirarRebalancer.sol)). Foundry tests in [contracts/test](contracts/test). |
| **Usability** | Live app with instant and queued deposits and redemptions, claim, switching between indexes (free or instant, [VirarSwitcher.sol](contracts/src/VirarSwitcher.sol)), a live ticker, slot matrix and Flip Radar ([virar.greyy.cc](https://virar.greyy.cc)). Docs rendered with KaTeX ([/docs](https://virar.greyy.cc/docs/paper)). |
| **Business / traction** | 0.50% a year management fee, no token, Aave USDC yield to holders ([Business model](#business-model--the-fare)). Live mainnet deposit and rebalance ([transactions](#live-on-base-mainnet)). TVL is a smoke-test amount today (about \$20). |
| **Use of Base tokenized stocks** | 8 Coinbase tokenized stocks priced by Chainlink 24/5 feeds ([deployments/config.base.json](deployments/config.base.json)). Routed through KyberSwap and Velora on Base, idle USDC lent on Aave V3 Base, and an ERC-8021 Builder Code on every transaction ([engine/src/builderCode.ts](engine/src/builderCode.ts)). |

There is one paragraph per criterion in [docs/JUDGES.md](docs/JUDGES.md), and a plain-text summary for AI evaluators in [llms.txt](llms.txt).

## Live on Base mainnet

Vault v2 is live: chain id 8453, deployed from block 70520751 on 15 Dec 2026. It adds a native index switch, ERC-7540 operators, cancel for queued requests and EIP-2612 permit on share tokens ([docs/VAULT_V2.md](docs/VAULT_V2.md), tests in [contracts/test/VirarVaultV2.t.sol](contracts/test/VirarVaultV2.t.sol) and [contracts/test/fork/VirarVaultV2Fork.t.sol](contracts/test/fork/VirarVaultV2Fork.t.sol)). Registry, signal oracle and fee module are shared with v1. Every contract is verified on Sourcify (exact match). Ownership moves to the admin wallet through two-step transfer: the admin is the pending owner of the v2 vault, rebalancer, yield adapter and switcher until it accepts.

| Contract | Address | Verification |
|---|---|---|
| VirarStrategyRegistry | [0x278d1E6f4bbDd47F60EB05f3ed5C5F20b9Be439B](https://base.blockscout.com/address/0x278d1E6f4bbDd47F60EB05f3ed5C5F20b9Be439B) | Sourcify exact match |
| VirarSignalOracle | [0x547bB8dB77956C6Ff93Ce575b243a4a82A9aF105](https://base.blockscout.com/address/0x547bB8dB77956C6Ff93Ce575b243a4a82A9aF105) | Sourcify exact match |
| VirarFeeModule | [0x01d5f6DE4f3bc81ea3307316b85e153d82890a34](https://base.blockscout.com/address/0x01d5f6DE4f3bc81ea3307316b85e153d82890a34) | Sourcify exact match |
| VirarShareFactory | [0xb340C388ba0Aa54E21287B81ed15faAA888bD5a0](https://base.blockscout.com/address/0xb340C388ba0Aa54E21287B81ed15faAA888bD5a0) | Sourcify exact match |
| VirarVaultV2 | [0x558B93b94280b7C80262730d83DbE0861640C60E](https://base.blockscout.com/address/0x558B93b94280b7C80262730d83DbE0861640C60E) | Sourcify exact match |
| VirarRebalancer | [0xBeff81C6473F0ECbf995b8c90A1cA2ad0aE8C3E3](https://base.blockscout.com/address/0xBeff81C6473F0ECbf995b8c90A1cA2ad0aE8C3E3) | Sourcify exact match |
| VirarYieldAdapter | [0x60c63De565eE19a802AA4FE6Fc63678C9bBF9fc9](https://base.blockscout.com/address/0x60c63De565eE19a802AA4FE6Fc63678C9bBF9fc9) | Sourcify exact match |
| VirarSwitcher | [0xE2916669D2dA06B2B85D27577af5C8F5451fF553](https://base.blockscout.com/address/0xE2916669D2dA06B2B85D27577af5C8F5451fF553) | Sourcify exact match |
| VirarSwitchReceiver (implementation) | [0x0d6352B22387e1D1c02527F69380CD87b44aaee0](https://base.blockscout.com/address/0x0d6352B22387e1D1c02527F69380CD87b44aaee0) | Sourcify exact match |

| Index (v2 share token) | Setting | Address | Verification |
|---|---|---|---|
| Virar Flagship | Steady, dynamic partners | [0xAEb80cF4A3E33Ed9E3f17d03Aa12F8E388EfacfD](https://base.blockscout.com/address/0xAEb80cF4A3E33Ed9E3f17d03Aa12F8E388EfacfD) | Sourcify exact match |
| AI vs ETH | Steady | [0xbFF645a22588FE653B3e86602215dCB0fF2f3640](https://base.blockscout.com/address/0xbFF645a22588FE653B3e86602215dCB0fF2f3640) | Sourcify exact match |
| Saylor Trade | Steady | [0xBAa23a66A2CFfA91f839a8FF5699FBAf8049C597](https://base.blockscout.com/address/0xBAa23a66A2CFfA91f839a8FF5699FBAf8049C597) | Sourcify exact match |
| Defensive | Steady | [0x73ec5B7865FfC3616771aFf965DF9209BFa44bFf](https://base.blockscout.com/address/0x73ec5B7865FfC3616771aFf965DF9209BFa44bFf) | Sourcify exact match |
| AI vs ETH | High Octane | [0xef6d9D76e30A65Bab7900ee36Ec2f8d6FB03207B](https://base.blockscout.com/address/0xef6d9D76e30A65Bab7900ee36Ec2f8d6FB03207B) | Sourcify exact match |
| Saylor Trade | High Octane | [0x837c970A132A391C2d41DCb0B01679d9bAC6062b](https://base.blockscout.com/address/0x837c970A132A391C2d41DCb0B01679d9bAC6062b) | Sourcify exact match |

### Vault v1 (legacy)

The first vault, deployed from block 64302774. The app sends new deposits to v2, and holders move their positions from Portfolio ("Move to v2"). The keeper keeps rebalancing and settling v1 until it is empty. Every v1 contract is verified on Sourcify (exact match) and owned by the admin wallet.

| Contract | Address | Verification |
|---|---|---|
| VirarVault (v1) | [0x7573D193B34189F002fa85D41e0Fdf6e191e7764](https://base.blockscout.com/address/0x7573D193B34189F002fa85D41e0Fdf6e191e7764) | Sourcify exact match |
| VirarRebalancer (v1) | [0x00cf7B2965D6f47eC1c3F22A4510fa1cc0707cA0](https://base.blockscout.com/address/0x00cf7B2965D6f47eC1c3F22A4510fa1cc0707cA0) | Sourcify exact match |
| VirarYieldAdapter (v1) | [0x2B763d630A141c83CE9E00dd4C3567e89f03F67c](https://base.blockscout.com/address/0x2B763d630A141c83CE9E00dd4C3567e89f03F67c) | Sourcify exact match |
| VirarSwitcher (v1) | [0xbC1B22fc67ae4072fB52FfF300140ddEA8C06D5A](https://base.blockscout.com/address/0xbC1B22fc67ae4072fB52FfF300140ddEA8C06D5A) | Sourcify exact match |
| Share v1: Virar Flagship (Steady, dynamic partners) | [0x10298e7D86e89E9D1ad4Fd889cbbA9814c33B479](https://base.blockscout.com/address/0x10298e7D86e89E9D1ad4Fd889cbbA9814c33B479) | Sourcify exact match |
| Share v1: AI vs ETH (Steady) | [0x18646a41130f100673120e5242AD9e92932Ed043](https://base.blockscout.com/address/0x18646a41130f100673120e5242AD9e92932Ed043) | Sourcify exact match |
| Share v1: Saylor Trade (Steady) | [0x63d01632C2c8FE772ad62708DBD52F97095e5733](https://base.blockscout.com/address/0x63d01632C2c8FE772ad62708DBD52F97095e5733) | Sourcify exact match |
| Share v1: Defensive (Steady) | [0x66c36115a6113c047D190162EC8194c4ae392860](https://base.blockscout.com/address/0x66c36115a6113c047D190162EC8194c4ae392860) | Sourcify exact match |
| Share v1: AI vs ETH (High Octane) | [0x5E858080cDE2d943501cBd7c2c1F71B048E850D7](https://base.blockscout.com/address/0x5E858080cDE2d943501cBd7c2c1F71B048E850D7) | Sourcify exact match |
| Share v1: Saylor Trade (High Octane) | [0x6f41f9E8C2f7a528211040ACD354E1E9b79ccA09](https://base.blockscout.com/address/0x6f41f9E8C2f7a528211040ACD354E1E9b79ccA09) | Sourcify exact match |

| What | Transaction |
|---|---|
| Smoke test: deposit 20 USDC into Defensive | [0x99ddc7ff…9c73f](https://base.blockscout.com/tx/0x99ddc7ffc7e647757f7de53daab538931e438d7c10e41f383346da759d89c73f) |
| First live rebalance: netted batch, buys AAPL for 4.05 USDC at 1.2 bps against Chainlink | [0x6f4e9f4b…fd6000](https://base.blockscout.com/tx/0x6f4e9f4bc1f09a40433d33349bbdd4ea2d94f2ec590172df6f542b96fcfd6000) |
| Smoke test: sweep the deployer's leftover USDC to the admin wallet | [0xb4b75d98…e283cd](https://base.blockscout.com/tx/0xb4b75d9862ac747d378a9d4389d1bab4957294be7a4cfcc6cdbc0edc39e283cd) |
| Smoke test: sweep the deployer's leftover ETH to the admin wallet (calldata is the Builder Code suffix) | [0x98bfd5b1…b48052](https://base.blockscout.com/tx/0x98bfd5b1976797b7d4bcb19d3048f3a3921a82114fb13c3edcda31d7f0b48052) |
| Deploy VirarSwitcher for v1 (switching between indexes), block 70249016 | [0x7f1c0716…57de12](https://base.blockscout.com/tx/0x7f1c0716d7e1275f7a06683bb380a0593b0f2ec3bc67580366d7a5097a57de12) |
| Deploy VirarVaultV2, vault v2 | [0x8433db13…068c6d](https://base.blockscout.com/tx/0x8433db13f0e7de46687a3925458c9cdc4be61d69711162b03f36679390068c6d) |
| Deploy VirarShareFactory (v2 share tokens) | [0x4eed773a…8b9895](https://base.blockscout.com/tx/0x4eed773ad3e0b421e1d6bcca7dbd9ce2f8e315a4e8b970f3ad2777d45d8b9895) |
| Deploy VirarSwitcher for v2 | [0xa8ff2e4e…4ec0a3](https://base.blockscout.com/tx/0xa8ff2e4eb2f6a5a195837309f776dd7d13bc9f65c9ee2f675f73a4438b4ec0a3) |
| Start ownership handover of the v2 vault to the admin wallet | [0x2ee8fcea…2085d1](https://base.blockscout.com/tx/0x2ee8fcea2057177bef19b37e96ecb05595e6fcb729e52a7fd80a5755b52085d1) |

Every deploy, keeper and sweep transaction carries the ERC-8021 Builder Code suffix ([engine/src/builderCode.ts](engine/src/builderCode.ts)), and so does every write from the web app ([web/src/lib/wagmi.ts](web/src/lib/wagmi.ts)).

## How it works · the tack

Once a day after the US close, the keeper rebuilds every index from market data:

1. It takes Tiingo adjusted closes for the stocks and Coinbase daily candles for ETH and BTC.
2. For each slot it forms the ratio of the stock to its rival and votes on that ratio over three horizons. The three votes set the stock's share of the slot: 100, 67, 33 or 0%.
3. In the Flagship, ETH and BTC are scored the same way against USD before that, and each stock takes the strongest rival. USDC scores 0.
4. Slot sizes come from equal risk contribution on an exponentially weighted covariance. The whole index then scales into USDC if forecast volatility is above target: 20% a year for Steady, 40% for High Octane.
5. The targets go to the onchain signal oracle, which checks them against the caps.

During US hours, the rebalancer nets every index's trades against each other, routes only the remainder through KyberSwap (Velora as fallback), and checks each swap against Chainlink before it books the result. NAV and share prices always use Chainlink prices.

```mermaid
flowchart LR
  A["Prices: Tiingo stocks, Coinbase ETH and BTC"] --> B["Rival scores: ETH and BTC vs USD, USDC = 0"]
  B --> C["Votes on stock / rival over 3 horizons"]
  C --> D["Stock share of each slot: 100, 67, 33 or 0%"]
  D --> E["ERC slot weights, caps"]
  E --> F["Volatility target, excess to USDC"]
  F --> G["VirarSignalOracle.postTargets"]
  G --> H["VirarRebalancer: net all indexes, route, check vs Chainlink"]
  H --> I["VirarVault books, NAV per share"]
```

```mermaid
flowchart TB
  K["Keeper: daily signal job, rebalance job every 30 min in US hours"] -->|postTargets| O["VirarSignalOracle"]
  K -->|execute| RB["VirarRebalancer"]
  REG["VirarStrategyRegistry: assets, feeds, slots, caps"] --> O
  REG --> V["VirarVault: books, NAV, deposits, redemptions, queue"]
  O --> RB
  RB -->|pushTokens, setBooks| V
  RB -->|swaps| X["KyberSwap / Velora routers"]
  V --> S["6 VirarShare tokens"]
  V --> F["VirarFeeModule: management fee"]
  Y["VirarYieldAdapter"] -->|park idle USDC| AAVE["Aave V3 Base"]
  V --> Y
  CL["Chainlink 24/5 feeds"] --> O
  CL --> V
  CL --> RB
  U["Users"] -->|deposit, redeem, request, claim| V
```

## The maths in one screen

The **ratio** of slot $i$ is stock price over rival price:

$$R_i(t) = \frac{P_{s_i}(t)}{P_{\pi_i}(t)}$$

The **vote and score** come from three horizons $H$, which are 21, 63 and 252 sessions for Steady and 63, 126 and 252 for High Octane. A change of exactly zero votes +1:

$$v_{i,h}(t) = \operatorname{sign}\big(\ln R_i(t) - \ln R_i(t-h)\big), \qquad S_i(t) = \sum_{h \in H} v_{i,h}(t) \in \{-3, -1, +1, +3\}$$

The **allocation** is the stock's share of the slot, set by the score:

$$\alpha_i = f(S_i), \qquad f(+3) = 1, \quad f(+1) = 0.67, \quad f(-1) = 0.33, \quad f(-3) = 0$$

For the **rival choice** (Flagship only), ETH and BTC are scored against USD and USDC is fixed at 0. So USDC wins only when both crypto scores are negative:

$$A_c(t) = \sum_{h \in H} \operatorname{sign}\big(\ln P_c(t) - \ln P_c(t-h)\big), \qquad A_{\text{USD}} = 0, \qquad \pi^*(t) = \arg\max_{c} A_c(t)$$

**Equal risk contribution:** slot weights $w$ make every slot add the same risk under the covariance $\Sigma$:

$$w_i\,(\Sigma w)_i = w_j\,(\Sigma w)_j \quad \forall\, i, j$$

The **volatility target** scales the whole index down into USDC when forecast volatility is above target, and never applies leverage:

$$\kappa = \min\!\left(1, \frac{\sigma^*}{\sqrt{w^{\top} \Sigma w}}\right)$$

Confirmation days, cooldowns, the cost gate, the partner hysteresis and the cap reassignment are all in the [technical paper](docs/TECHNICAL_PAPER.md).

## Results · the logbook

The table covers the out-of-sample period, 2023-01 to 2026-11, at a \$50k fund with measured US-hours trading costs. Source: [engine/backtest/results.json](engine/backtest/results.json). **Backtested, not a promise.**

| Index | CAGR | Sharpe | Max drawdown | Cost drag / yr |
|---|---|---|---|---|
| **Flagship Steady, dynamic partners** | 26.8% | 1.37 | −16.9% | 0.28% |
| Flagship Steady, fixed partners | 18.0% | 1.01 | −25.1% | 0.22% |
| Defensive Steady | 18.4% | 1.40 | −12.9% | 0.23% |
| AI vs ETH Steady / High Octane | 16.9% / 28.1% | 0.87 / 1.00 | −24.9% / −34.3% | 0.26% / 0.36% |
| Saylor Trade Steady / High Octane | 23.9% / 36.6% | 1.18 / 1.09 | −24.3% / −39.8% | 0.18% / 0.49% |
| Equal-weight hold, 8 stocks | 48.7% | 1.23 | −36.0% | |
| Hold ETH | 8.7% | 0.44 | −67.6% | |
| Hold BTC | 38.8% | 0.93 | −53.1% | |

Live NAV per share since 30 Nov 2026 is charted on the [Overview page](https://virar.greyy.cc) (Live tab, from daily onchain snapshots).

## Safety and limits · the reef chart

- **Onchain invariants** ([full list](docs/TECHNICAL_PAPER.md#11-onchain-invariants)): any action that breaks one of these reverts.
  - Posted weights sum to 100%.
  - The slot cap applies: 30% per slot, or 100% for a single-slot index.
  - WETH is capped at 40% and cbBTC at 30% of an index.
  - Every swap goes through a whitelisted router, has USDC on one side, is at most \$10k, stays inside a 150 bps basis band against Chainlink and meets a Chainlink-derived minimum output.
  - A batch must close every net within \$2 and leave every book backed.
  - Deposits respect the index and global caps.
  - Fees are bounded.
  - Ownership changes are two-step.
- **Unaudited.** The contracts have tests but no external audit. See [SECURITY.md](SECURITY.md).
- **Caps.** Deposits are capped at \$10k to \$15k per index and \$400k overall, set from measured DEX liquidity.
- **Issuer risk.** Coinbase tokenized stocks are tracking certificates issued by Coinbase, not shares. They depend on the issuer and its feeds.
- **Instant liquidity.** Instant redemptions are paid from idle USDC; larger ones queue for free.
- **Not available to US persons.** The app blocks deposits from US IP addresses and asks every wallet to confirm it is not a US person before its first deposit.
- **Operator keys.** One admin wallet owns the contracts, and one keeper wallet posts targets and runs rebalances.

## Use Virar from Bankr · the crew

Virar ships a Bankr skill in [skills/virar](skills/virar). It answers "what's Virar doing / what flipped today", explains any slot, reports a wallet's portfolio, and prepares deposits, redemptions and claims. It always shows the summary and asks for confirmation before it submits each step through the user's Bankr wallet. Install it in Bankr with:

```
install the virar skill from https://github.com/pgreyy/virar-index/tree/main/skills/virar
```

The skill uses three public endpoints, which any agent or wallet can call directly:

| Endpoint | Returns |
|---|---|
| `GET https://virar.greyy.cc/api/state` | Live state of every index, slot, rival score and the trading window |
| `GET https://virar.greyy.cc/api/tx?action=deposit\|redeem\|requestRedeem\|claim\|switch&index=<id>&amount=<usdc>&address=<0x>` (switch also takes `to=<id>`; free unless `mode=instant`) | Prepared calls `{chainId, steps:[{to, data, value, description}]}` with the approval when needed, the ERC-8021 Builder Code already appended, and a plain-English summary (amount, fee, instant or queued, cap left). Nothing is signed or sent |
| `GET https://virar.greyy.cc/api/portfolio?address=<0x>` | Positions, P/L, look-through holdings, pending requests, claimable USDC and activity |

## Business model · the fare

- A 0.50% a year management fee, streamed as fee shares. There is no token.
- Aave V3 USDC yield on idle cash goes 100% to holders.
- Exit and off-hours fees (0.10% and 0.50%) stay in the vault for the remaining holders.
- Every index shares one vault, so opposite trades net before they reach a DEX. Each added index makes the existing ones cheaper to run.

## Roadmap

Six features that turn Virar from a set of indexes into a platform. Details in [docs/ROADMAP.md](docs/ROADMAP.md).

| | Feature | In one line | Status |
|---|---|---|---|
| 01 | **Composer** | Describe a strategy in plain words, get a tested index | Designing |
| 02 | **Index of indexes** | One share that holds the whole Virar family | Designing |
| 03 | **Virar as collateral** | Borrow against your index shares | Exploring |
| 04 | **Flip receipts** | A shareable card every time a slot turns | Next up |
| 05 | **Open signal feed** | Every decision, public and verifiable | Next up |
| 06 | **virArena** | Every asset, one leaderboard | Exploring |

## Repo map

```
contracts/     Foundry project: vault, oracle, rebalancer, registry, fee module, yield adapter, share token, tests
engine/        TypeScript: signal engine and backtest (backtest/), keepers (keeper/), deploy and checks (deploy/),
               liquidity measurement (exec/), Base mainnet spikes (scripts/), shared code (src/)
web/           Next.js app served at virar.greyy.cc, including /api/state, which runs the same signal engine
docs/          Technical paper, glossary, judges' guide, README assets
deployments/   Deployed addresses (base.json) and the full deploy config (config.base.json)
.github/       Keeper workflows: daily signal post, rebalance every 30 minutes in US hours
llms.txt       Plain-text summary and evidence links for AI evaluators
```

## Run it locally

```bash
# engine: data, backtest, keeper dry runs (needs TIINGO_API_KEY in .env; see .env.example)
cd engine && npm ci
npm run fetch && npm run backtest          # writes engine/backtest/results.json
npx tsx keeper/signal.ts --dry-run          # today's targets, nothing sent

# contracts
cd contracts && forge build && forge test

# web app (it imports the engine, so install both)
cd engine && npm ci && cd ../web && npm ci && npm run dev
```

Keepers in production run as GitHub Actions ([.github/workflows](.github/workflows)). They run only when the repository variable `KEEPER_ENABLED` is `true` and the secrets `KEEPER_PRIVATE_KEY`, `BASE_RPC_URL`, `TIINGO_API_KEY` and `BUILDER_CODE` are set. Deploy and ownership checks: `engine/deploy/deploy.ts`, `engine/deploy/check.ts`, and the full fork rehearsal in `engine/deploy/dryrun.sh`.

## Demo video

[https://youtu.be/Si1_KYNhSjE](https://youtu.be/Si1_KYNhSjE) (about 2 minutes). See also [Watch the demo](#watch-the-demo) at the top.

## Licence

[MIT](LICENSE). Security reports: [SECURITY.md](SECURITY.md).
