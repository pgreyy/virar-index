#!/usr/bin/env bash
# Full deploy dry run on a local Base mainnet fork with the real wallets (nothing is sent to Base).
# Output goes to _private/dryrun/. Usage: bash deploy/dryrun.sh   (from engine/)
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ../.env; set +a
OUT=../_private/dryrun; mkdir -p "$OUT"
PORT=8546
# Base-like fees (a fork defaults to about 1 gwei, ~150x Base); the L1 data fee is added by estimate.ts
anvil --fork-url "$BASE_RPC_URL" --port $PORT --chain-id 8453 --block-base-fee-per-gas 6000000 --gas-price 7000000 --silent > "$OUT/anvil.log" 2>&1 &
ANVIL_PID=$!
trap 'kill $ANVIL_PID 2>/dev/null || true' EXIT
for i in $(seq 1 60); do cast chain-id --rpc-url http://127.0.0.1:$PORT >/dev/null 2>&1 && break; sleep 1; done
export RPC_URL=http://127.0.0.1:$PORT DEPLOYMENT_FILE=_private/dryrun/base.fork.json PRIORITY_FEE_WEI=1000000 RPC_TIMEOUT_MS=300000
F="$OUT/base.fork.json"

echo "== deploy"; npx tsx deploy/deploy.ts --out "$F" --allow-placeholder-caps
echo "== cost at mainnet fees"; npx tsx deploy/estimate.ts "$F"
echo "== roles before acceptance"; npx tsx deploy/check.ts "$F" || true
echo "== ADMIN accepts ownership (impersonated on the fork)"; npx tsx deploy/accept.ts "$F" --impersonate
echo "== roles after acceptance"; npx tsx deploy/check.ts "$F" --expect-accepted
echo "== keeper signal job (posts with the KEEPER key on the fork)"; npx tsx keeper/signal.ts --allow-stale
VAULT=$(jq -r .contracts.VirarVault "$F")
REBAL=$(jq -r .contracts.VirarRebalancer "$F")
echo "== fork only: ADMIN switches vault and rebalancer to 24/5 so the deposits and trades can run outside US hours"
cast send "$VAULT" 'setInstantWindow(uint8)' 1 --from "$ADMIN_ADDRESS" --unlocked --rpc-url $RPC_URL >/dev/null
cast send "$REBAL" 'setTradingWindow(uint8)' 1 --from "$ADMIN_ADDRESS" --unlocked --rpc-url $RPC_URL >/dev/null
echo "== smoke deposit 20 USDC into Defensive, receiver ADMIN"; npx tsx deploy/smoke.ts "$F" deposit defensive 20
echo "== fork only: 5,000 USDC from the Aerodrome NVDAc/USDC pool (impersonated) into Flagship, to exercise routing"
POOL=0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC
cast rpc anvil_impersonateAccount $POOL --rpc-url $RPC_URL >/dev/null
cast rpc anvil_setBalance $POOL 0x16345785D8A0000 --rpc-url $RPC_URL >/dev/null
cast send 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 'transfer(address,uint256)' "$DEPLOYER_ADDRESS" 5000000000 --from $POOL --unlocked --rpc-url $RPC_URL >/dev/null
npx tsx deploy/smoke.ts "$F" deposit flagship 5000
echo "== keeper rebalance job (real execution on the fork, KEEPER key)"; npx tsx keeper/rebalance.ts
echo "== books after rebalance"; npx tsx deploy/books.ts "$F"
echo "== fork only: ADMIN switches both windows back to US session"
cast send "$VAULT" 'setInstantWindow(uint8)' 0 --from "$ADMIN_ADDRESS" --unlocked --rpc-url $RPC_URL >/dev/null
cast send "$REBAL" 'setTradingWindow(uint8)' 0 --from "$ADMIN_ADDRESS" --unlocked --rpc-url $RPC_URL >/dev/null
npx tsx deploy/check.ts "$F" --expect-accepted | grep -E "window|checks"
echo "== sweep deployer to ADMIN"; npx tsx deploy/smoke.ts "$F" sweep
