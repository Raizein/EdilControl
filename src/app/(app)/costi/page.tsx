import type { Metadata } from "next";
import { Suspense } from "react";
import { CostsView } from "@/components/costi/costs-view";

export const metadata: Metadata = { title: "Costi e contabilità" };

export default function CostsPage() {
  return (
    <Suspense>
      <CostsView />
    </Suspense>
  );
}
