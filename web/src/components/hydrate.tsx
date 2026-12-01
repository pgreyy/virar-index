// Server component: prefetches live data into a React Query cache and hands it to the client cache through
// HydrationBoundary, so the first HTML already shows live numbers. The client keeps refreshing as before.
import { HydrationBoundary, QueryClient, dehydrate } from "@tanstack/react-query";
import type { ReactNode } from "react";

export async function Hydrate({ queries, children }: { queries: { key: unknown[]; load: () => Promise<unknown> }[]; children: ReactNode }) {
  const qc = new QueryClient();
  // a failed prefetch only means the client fetches it as before
  await Promise.all(queries.map(async (q) => { try { qc.setQueryData(q.key, await q.load()); } catch { /* client fetches */ } }));
  return <HydrationBoundary state={dehydrate(qc)}>{children}</HydrationBoundary>;
}
