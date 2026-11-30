# Virar contracts

Foundry project. Unit tests run against mock tokens, feeds and routers (Coinbase stock token precompiles do not run in normal forks).

```
forge build
forge test
```

| Contract | Role |
|---|---|
| `VirarStrategyRegistry` | Listed assets (token, Chainlink feed, heartbeat) and strategy specs (slots, caps, vol target, fee), created by the curator |
| `VirarSignalOracle` | Keeper posts target weights per strategy; checks sum, slot caps, ETH/BTC caps and that every feed is fresh and in session; public `regime()` reads |
| `VirarVault` | One shared vault; one share token per strategy; USDC deposits and redemptions, instant in session, queued (request then settle) otherwise; NAV from Chainlink only; per-strategy and global caps |
| `VirarShare` | ERC-20 share token of one strategy, minted and burned by the vault |
| `VirarRebalancer` | Nets target changes across strategies, trades the remainder through whitelisted aggregator routers with keeper calldata; min-out, basis band, chunk limit, US hours only; tip paid on success |
| `VirarYieldAdapter` | Parks idle USDC, WETH, cbBTC in Aave V3, keeps 10% idle |
| `VirarFeeModule` | Streaming management fee (0.50% a year default), no performance fee |
| `lib/VirarSession` | New York time with US daylight saving: 24/5 feed window and US regular hours |
| `lib/VirarPricing` | Chainlink reads and freshness rules |

Admin contracts use `Ownable2Step`, so the owner can be a multisig. Vault and rebalancer can be paused; caps are adjustable. Market holidays are not modelled onchain; feed staleness covers them. Unaudited.
