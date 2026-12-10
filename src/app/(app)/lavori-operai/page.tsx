import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkEntriesView } from "@/components/lavori-operai/work-entries-view";

export const metadata: Metadata = { title: "Lavori registrati" };

export default function WorkEntriesPage() {
  return (
    <Suspense>
      <WorkEntriesView />
    </Suspense>
  );
}
