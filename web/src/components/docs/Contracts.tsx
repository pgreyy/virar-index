// Every address of the active deployment (deployments/active.json) with a Blockscout link and its Sourcify verification status (checked daily).
import { deployment } from "@/lib/deployment";
import { EXPLORER } from "@/lib/contracts";

async function sourcify(address: string): Promise<string> {
  try {
    const r = await fetch(`https://sourcify.dev/server/v2/contract/8453/${address}`, { next: { revalidate: 86400 } });
    if (r.status === 404) return "Not verified on Sourcify";
    if (!r.ok) return "Status unavailable";
    const j = await r.json();
    const m = j.match ?? j.runtimeMatch;
    return m === "exact_match" || m === "match" ? `Verified on Sourcify (${m === "exact_match" ? "exact" : "partial"} match)` : "Not verified on Sourcify";
  } catch {
    return "Status unavailable";
  }
}

export async function Contracts() {
  const entries = Object.entries(deployment.contracts as Record<string, string>);
  const status = await Promise.all(entries.map(([, a]) => sourcify(a)));
  const roles = [
    ["Admin (owner of every contract)", deployment.admin],
    ["Keeper (posts signals, runs rebalances)", deployment.keeper],
  ];
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold">Contracts</h1>
        <p className="mt-2 text-sm text-ink2">Base mainnet (chain id 8453), deployed from block {deployment.startBlock}.</p>
      </div>
      <div className="overflow-x-auto rounded-[4px] border border-line-strong bg-surface">
        <table className="num w-full text-left text-xs">
          <thead>
            <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
              <th scope="col" className="px-4 py-3">Contract</th><th scope="col" className="px-3 py-3">Address</th><th scope="col" className="px-4 py-3">Verification</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([name, a], i) => (
              <tr key={name} className="border-b border-line-subtle last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-semibold">{name}</th>
                <td className="px-3 py-3"><a className="text-accent hover:underline" href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer">{a} ↗</a></td>
                <td className="px-4 py-3 text-ink2">{status[i]}</td>
              </tr>
            ))}
            {roles.map(([name, a]) => (
              <tr key={name} className="border-b border-line-subtle last:border-0">
                <th scope="row" className="px-4 py-3 text-left font-normal text-ink2">{name}</th>
                <td className="px-3 py-3"><a className="text-accent hover:underline" href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer">{a} ↗</a></td>
                <td className="px-4 py-3 text-muted">Wallet</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
