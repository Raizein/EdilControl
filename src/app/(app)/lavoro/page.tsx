import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkWizard } from "@/components/lavoro/work-wizard";

export const metadata: Metadata = { title: "Registra lavoro" };

export default function RegisterWorkPage() {
  return (
    <Suspense>
      <WorkWizard />
    </Suspense>
  );
}
