// Used by the fork tests through vm.ffi. Fetches a KyberSwap route on Base and prints
// abi.encode(address router, uint256 amountOut, bytes data) as hex.
// Usage: node script/kyber-calldata.mjs <tokenIn> <tokenOut> <amountIn> <senderAndRecipient>
const [tokenIn, tokenOut, amountIn, sender] = process.argv.slice(2);
const base = "https://aggregator-api.kyberswap.com/base/api/v1";
const headers = { "x-client-id": "virar", "content-type": "application/json" };
const r = await (await fetch(`${base}/routes?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`, { headers })).json();
if (!r?.data?.routeSummary) throw new Error("no route: " + JSON.stringify(r).slice(0, 200));
const b = await (await fetch(`${base}/route/build`, {
  method: "POST", headers,
  body: JSON.stringify({ routeSummary: r.data.routeSummary, sender, recipient: sender, slippageTolerance: 50, deadline: Math.floor(Date.now() / 1000) + 3 * 86400 }),
})).json();
if (!b?.data?.data) throw new Error("build failed: " + JSON.stringify(b).slice(0, 200));
const word = (hex) => hex.replace(/^0x/, "").padStart(64, "0");
const data = b.data.data.replace(/^0x/, "");
const len = data.length / 2;
const padded = data.padEnd(Math.ceil(data.length / 64) * 64, "0");
process.stdout.write("0x" + word(b.data.routerAddress) + word(BigInt(b.data.amountOut).toString(16)) + word("60") + word(len.toString(16)) + padded);
