// The active deployment. deployments/active.json "vaultVersion" picks the vault the app, /api/tx (and through it the
// Bankr skill) use: 2 = deployments/base-v2.json (live), 1 = deployments/base.json (v1, legacy; positions move to v2
// from Portfolio). Registry, oracle and fee module are shared by both versions.
import active from "../../../deployments/active.json";
import v1 from "../../../deployments/base.json";
import v2 from "../../../deployments/base-v2.json";

export const VAULT_VERSION = active.vaultVersion === 2 ? 2 : 1;
if (VAULT_VERSION === 2 && !v2.deployed) throw new Error("deployments/active.json selects vault v2, but base-v2.json is not deployed");

type Deployment = typeof v1 & { vaultVersion?: number; contracts: typeof v1.contracts & { VirarShareFactory?: string } };
export const deployment: Deployment = (VAULT_VERSION === 2 ? v2 : v1) as unknown as Deployment;
/** The v1 deployment, for migrating positions to v2. */
export const deploymentV1 = v1;
