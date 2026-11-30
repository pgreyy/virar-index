# Virar Index Glossary

Every term used in Virar's design, code and docs, with a one-line meaning. Grouped by layer.

## Name map

| Technical name | Name used in the product |
|---|---|
| Strategy | **Index** (each one is its own vault share) |
| Numeraire | **Partner** / **rival** |
| V2 settings | **Steady** |
| V3 settings | **High Octane** |
| Flagship | **Virar Flagship** |
| Fixed-partner presets | **AI vs ETH**, **Saylor Trade**, **Defensive** |

## Structure

| Term | Meaning |
|---|---|
| **Index** | A basket of pairs sold as one vault share. |
| **Slot** | One position inside an index: one stock plus its partner. |
| **Pair** | The stock and its partner in a slot, written majority-first (NVDA/ETH, or ETH/NVDA once ETH holds most of the slot). |
| **Numeraire / partner / rival** | The asset a stock is measured against and flips into: ETH (WETH), BTC (cbBTC) or USDC. |
| **Fixed partners** | Each stock always faces the same rival (presets). |
| **Dynamic partners** | Each stock picks its best rival daily (Flagship only). |
| **Flip** | A slot moving from mostly stock to mostly partner, or back. |
| **Partial flip** | Moving in steps (100 / 67 / 33 / 0% stock) instead of all-in or all-out. |
| **Regime** | A slot's current state: score, stock share and partner. |

## Signal maths

| Term | Meaning |
|---|---|
| **Ratio (R)** | Stock price ÷ partner price. Signals run on this line, not on the stock alone. |
| **Time-series momentum (TSMOM)** | Assets trending up tend to keep trending; the core idea (Moskowitz, Ooi, Pedersen 2012). |
| **Multi-horizon vote** | Three checks: is R higher than it was 1, 3 and 12 months ago? Each gives +1 or −1. |
| **Score (S)** | Sum of the three votes: +3, +1, −1 or −3. Maps to 100, 67, 33 or 0% stock. |
| **Dual momentum** | Two layers: first pick the strongest rival (absolute momentum), then ask whether the stock beats it (relative momentum). |
| **Absolute momentum** | Is ETH or BTC trending up on its own in USD? Used to score rivals. |
| **Relative momentum** | Is the stock beating its rival? Used for the slot vote. |
| **USDC = 0 rule** | Cash always scores 0. Crypto scores are odd, so USDC wins only when both ETH and BTC trend down. |
| **Tie-break** | If ETH and BTC tie, keep the current partner; with none, take the higher 3-month return. |
| **Moving average** | The classic trend signal; the multi-horizon vote asks the same question more robustly. |

## Anti-whipsaw rules

| Term | Meaning |
|---|---|
| **Hysteresis / confirmation** | A new score or partner must hold for a set number of days (10 for Steady, 5 for High Octane) before acting. |
| **Cooldown** | Minimum wait between changes to the same slot (5 days). |
| **Cost gate** | Skip a trade when its expected cost is above 0.4% of the slot change. |
| **Min trade** | Ignore trades smaller than $2. |
| **Drift band** | Re-weight early only if a weight drifts more than 10 points from target. |
| **Re-weight** | Resetting slot sizes to target (monthly by default). |

## Risk and sizing

| Term | Meaning |
|---|---|
| **ERC (Equal Risk Contribution)** | Size slots so each adds the same risk; calm slots get more money, wild ones less (Maillard, Roncalli, Teïletche 2010). |
| **Risk parity** | The family ERC belongs to: balance risk, not dollars. |
| **Risk contribution** | The share of the index's total volatility coming from one slot. |
| **Inverse volatility** | Fallback weighting: weight proportional to 1 ÷ volatility. |
| **Volatility (σ)** | How wildly a price moves, as % per year. |
| **EWMA** | Exponentially weighted moving average: a volatility estimate that counts recent days more. |
| **Center of mass** | How fast EWMA forgets; 60 days here. |
| **Annualize** | Converting daily volatility to a yearly figure. |
| **Volatility target** | Scale the whole index down into USDC when forecast volatility exceeds 20% (Steady) or 40% (High Octane). Never leveraged. |
| **Caps** | 5 to 30% per slot; ETH at most 40% and BTC at most 30% of an index. |
| **TVL cap** | Maximum deposits per index (up to $100k, $400k total), set from measured liquidity. |

## Prices and oracles

| Term | Meaning |
|---|---|
| **NAV** | Net asset value: holdings valued at Chainlink prices. |
| **NAV per share** | NAV ÷ shares outstanding for one index. |
| **Chainlink feed** | Onchain price source for stocks, ETH and BTC. |
| **Total-return feed** | The stock feed already includes splits and dividends through the multiplier; never apply it twice. |
| **multiplier** | The Coinbase stock token field that adjusts for splits and dividends (shown in UIs as the UI multiplier). |
| **24/5** | Stock feeds update around the clock on weekdays and freeze on weekends. |
| **In-session round** | A price update during market hours; only these count for signals. |
| **Heartbeat / deviation** | A feed updates every 24 hours, or sooner on a 0.5% move. |
| **Stale feed** | A price too old to trust; instant actions are refused. |
| **Data hash** | Fingerprint of the inputs behind each signal post, so anyone can recompute it. |

## Execution

| Term | Meaning |
|---|---|
| **Basis** | Gap between the DEX price and the Chainlink price. |
| **Basis gate** | Refuse to trade while that gap is too wide. |
| **Min-out** | The least the vault accepts from a swap, set from Chainlink. |
| **Slippage** | How much worse a fill is than the quote (1% max per route). |
| **bps** | Basis points; 1 bps = 0.01%. |
| **Aggregator** | Router that finds the best path across pools (KyberSwap, Velora). |
| **Router whitelist** | Only approved aggregators may move vault funds. |
| **Netting** | Opposite trades across indexes cancel internally; only the remainder trades on the market. |
| **Chunking** | Splitting large trades to reduce price impact. |
| **Implementation shortfall** | Actual execution cost vs the ideal price, shown in the rebalance log. |
| **Adverse selection / front-running** | Losing to faster or better-informed traders; mitigated by the basis gate and unpredictable timing (Harris, *Trading and Exchanges*). |
| **Trading window** | When the vault may trade: US session (default) or 24/5 mode. |

## Vault and contracts

| Term | Meaning |
|---|---|
| **Vault** | One shared contract holding the assets of all indexes. |
| **ERC-4626** | Tokenized vault standard (instant deposit and redeem). |
| **ERC-7540** | Asynchronous vault standard (queued deposit and redeem). |
| **Queue** | Off-hours requests that settle at the next valid price round, free. |
| **Instant exit fee** | 10 bps on instant redemptions; stays in the vault for remaining holders. |
| **Off-hours fee** | Extra 50 bps (max 1%) on instant actions outside US hours in 24/5 mode; stays in the vault. |
| **Management fee** | 0.50% per year, streaming. |
| **Signal oracle** | Contract storing daily targets; readable by any agent or vault. |
| **Keeper** | Bot wallet that posts signals and triggers rebalances. |
| **Rebalancer** | Contract that executes net trades under all checks. |
| **Yield adapter** | Parks idle USDC on Aave V3, keeping at least 10% liquid. |
| **Harvest** | Credits lending interest to the right index. |
| **Two-step ownership** | The deployer proposes a new owner; the owner wallet must accept. |
| **Builder Code (ERC-8021)** | Base's attribution tag appended to every transaction. |

## Testing and results

| Term | Meaning |
|---|---|
| **Backtest** | Running the rules on past prices. |
| **In-sample** | 2019 to 2022: data used to design the rules. |
| **Out-of-sample** | 2023 to 2026: data never used for tuning. |
| **Pre-registration** | Fixing the selection criterion before seeing results. |
| **Overfitting** | Rules that fit the past but fail live. |
| **CAGR** | Compound annual growth rate. |
| **Sharpe ratio** | Return per unit of volatility. |
| **Max drawdown** | Worst peak-to-trough fall. |
| **Turnover** | Share of the fund traded per year. |
| **Cost drag** | Yearly return lost to trading costs. |
| **Fork test** | Test against a copy of Base mainnet; nothing is sent. |
| **Dry run** | Full deploy rehearsal on a fork. |
| **Smoke test** | One small real transaction to prove the live system. |

## Product layers

| Term | Meaning |
|---|---|
| **Composer** | AI turns a plain request into a strategy spec and backtest; listings are curated. |
| **Bankr skill** | Lets Bankr users and agents deposit, query and get explanations by chat. |
| **Per-wallet runner** | An agent that mirrors an index in its own wallet using the oracle. |
| **Call the Flip** | Planned game layer: predict the next flip or partner switch. |
| **Robo Sets** | Set Protocol's automated trend strategies (2019 to 2023); Virar's ancestor. |

## References

- Moskowitz, Ooi, Pedersen (2012), *Time Series Momentum*, Journal of Financial Economics.
- Maillard, Roncalli, Teïletche (2010), *The Properties of Equally Weighted Risk Contribution Portfolios*, Journal of Portfolio Management.
- Harris (2003), *Trading and Exchanges: Market Microstructure for Practitioners*, Oxford University Press.
- Antonacci (2014), *Dual Momentum Investing*, McGraw-Hill.
