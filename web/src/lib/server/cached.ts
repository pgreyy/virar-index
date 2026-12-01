// Cached server reads for server-rendered pages: the same data as /api/state (about 60 s) and /api/rebalances
// (5 minutes), so crawlers and agents get live values in the initial HTML.
import { unstable_cache } from "next/cache";
import { rebalanceLog } from "./rebalances";
import { protocolState } from "./state";

export const cachedState = unstable_cache(protocolState, ["protocol-state-v1"], { revalidate: 60 });
export const cachedRebalances = unstable_cache(rebalanceLog, ["rebalance-log-v1"], { revalidate: 300 });
