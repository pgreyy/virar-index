# Vault v2: native index switch (live since 15 Dec 2026)

Vault v2 is live at `0x558B93b94280b7C80262730d83DbE0861640C60E` (deploy tx `0x8433db13f0e7de46687a3925458c9cdc4be61d69711162b03f36679390068c6d`, addresses in [deployments/base-v2.json](../deployments/base-v2.json)). Vault v1 ([VirarVault.sol](../contracts/src/VirarVault.sol), `0x7573D193B34189F002fa85D41e0Fdf6e191e7764`, now legacy) cannot be upgraded. Vault v2 ([VirarVaultV2.sol](../contracts/src/VirarVaultV2.sol)) is a new contract with the same accounting and the v1 invariants I1 to I14 ([paper §11](TECHNICAL_PAPER.md#11-onchain-invariants)), plus:

| Feature | What it does |
|---|---|
| `switchIndex(fromId, toId, shares, minSharesOut)` | Burns the caller's from-shares and mints to-shares at the same oracle NAV. The from-index's book gives up its pro-rata slice of every asset (no swaps); the next rebalance trades the slice toward the to-index's targets. Same conditions as an instant action on both indexes (live feeds, instant window). Fee `switchFeeBps`: default 0.05%, at most 1%, kept in the from-index's book for its remaining holders (plus the off-hours fee in 24/5 mode outside US hours). Respects the to-index cap; reverts below `minSharesOut`. |
| ERC-7540 operators | `setOperator(operator, approved)`, `isOperator(controller, operator)`. An operator can call `requestDeposit`, `requestRedeem`, `claim` and `switchIndex` for the owner (forms with an `owner` argument). |
| `cancelRequest(id, index)` | Before settlement, the owner (or an operator) takes back a queued deposit's USDC or a redemption's escrowed shares. Works while paused. Settlement steps over cancelled entries. |
| EIP-2612 permit | Share tokens are [VirarShareV2](../contracts/src/VirarShareV2.sol) (ERC20Permit), created by a factory to keep the vault under the 24 KB contract size limit. |
| Liquid share 30% | The v2 yield adapter keeps 30% of each token idle (`liquidBps` 3000, set at deploy from `deployments/config.base.json` `vaultV2.liquidBps`). |

v2 reuses v1's registry, signal oracle and fee module (same strategy ids, same daily targets, same treasury). It gets its own rebalancer, yield adapter and VirarSwitcher (the free, queued switch), all built from the existing sources.

## Evidence

- Unit tests, [contracts/test/VirarVaultV2.t.sol](../contracts/test/VirarVaultV2.t.sol): a switch leaves every other holder's NAV per share unchanged or higher (fuzzed amounts and fractions); refusals on weekend, off-hours and stale feeds; cap and `minSharesOut`; operator requests, claim and switch; cancel of deposits and redemptions and settlement over cancelled entries.
- Base fork test, [contracts/test/fork/VirarVaultV2Fork.t.sol](../contracts/test/fork/VirarVaultV2Fork.t.sol): deploy v2, deposit 1,000 USDC, rebalance into Coinbase NVDAc through KyberSwap, switch natively, rebalance the target index back to USDC, redeem.

## Going live (the owner decides; nothing here has been run)

1. Fork dry run: start an anvil fork of Base, then `RPC_URL=http://127.0.0.1:8546 npx tsx engine/deploy/deploy-v2.ts --out _private/base-v2.fork.json`.
2. Fund the deployer (about 30 transactions; v1's full deploy cost about 0.00012 ETH).
3. Mainnet: `npx tsx engine/deploy/deploy-v2.ts --out deployments/base-v2.json` (sets `"deployed": true`).
4. Verify: `npx tsx engine/deploy/verify.ts deployments/base-v2.json`.
5. Admin accepts ownership: `npx tsx engine/deploy/accept.ts deployments/base-v2.json` prints the calls for the vault, rebalancer, adapter and switcher.
6. Small smoke test on v2 (deposit, native switch, redeem).
7. Flip `deployments/active.json` to `"vaultVersion": 2`, commit and push. The keeper (GitHub Actions), the app, `/api/tx` and the Bankr skill (through `/api/tx` and `/api/state`) all follow this one value.

## Migration (v1 to v2)

v1 has no operators, so only the holder can move a v1 position. Each move is holder-signed: the app shows "Move to v2" on Portfolio once v2 is active (redeem in v1, then deposit the USDC into the same index in v2), and agents use `/api/tx?action=migrate&index=<id>&address=<0x>`.

1. Before the flip: `npx tsx engine/deploy/migrate-v2.ts` writes the list of v1 holders, positions, pending requests and claimable USDC (read only).
2. After the flip, admin on v1: lower each index cap to its current TVL so no new money enters v1. Do not pause v1: pausing blocks queue settlement.
3. Optional, admin on v1: `setExitFeeBps(0)` so instant migration is free.
4. Keep the v1 rebalance job running (`VAULT_VERSION=1 npx tsx keeper/rebalance.ts`) until v1 TVL is dust, so queued v1 redemptions settle.
