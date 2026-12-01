# Security

## Status

The Virar Index contracts are **unaudited**. They have Foundry unit and fork tests (`contracts/test`), and every deployed contract is verified on Sourcify (exact match). There has been no external audit or formal verification. Deposits are capped at \$10k to \$15k per index and \$400k across all indexes.

## Scope

In scope:

- The contracts in `contracts/src` as deployed on Base mainnet (addresses in [deployments/base.json](deployments/base.json) and the [README](README.md#live-on-base-mainnet)).
- The keepers in `engine/keeper` (signal posting, rebalancing, yield parking).
- The web app in `web/`, for anything that could make a user sign a transaction they did not intend.

Out of scope:

- Third-party contracts and services: Coinbase tokenized stocks, Chainlink feeds, KyberSwap, Velora, Aave V3 and Base itself.
- Backtest results, and the choice of trading rules.
- Rate limits of public RPC endpoints.

## Reporting a vulnerability

Please report privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue for a vulnerability.

Include the affected contract or file, the steps to reproduce (a Foundry test against a Base fork is ideal), and the impact. Please do not test against mainnet funds. A Base mainnet fork (`anvil --fork-url ...`) reproduces the full deployment; see `engine/deploy/dryrun.sh`.

## Operator controls

One admin wallet owns every contract, through two-step ownership. It can pause the vault and set caps, fees within hard limits (exit and off-hours fees at most 1%, management fee at most 2% a year), routers, trading windows and the idle-USDC buffer. One keeper wallet can post targets and run rebalances, within the onchain checks listed in the [technical paper, §11](docs/TECHNICAL_PAPER.md#11-onchain-invariants).
