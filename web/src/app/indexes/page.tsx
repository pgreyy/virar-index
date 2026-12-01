import { Suspense } from "react";
import { IndexesSurface } from "@/components/indexes/IndexesSurface";

export const metadata = { title: "Indexes · Virar Index" };

export default function IndexesPage() {
  return (
    <Suspense fallback={null}>
      <IndexesSurface />
    </Suspense>
  );
}
