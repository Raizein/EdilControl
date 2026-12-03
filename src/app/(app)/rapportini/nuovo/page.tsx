import type { Metadata } from "next";
import { Suspense } from "react";
import { NewReportView } from "@/components/rapportini/report-form-views";

export const metadata: Metadata = { title: "Nuovo rapportino" };

export default function NewReportPage() {
  return (
    <Suspense>
      <NewReportView />
    </Suspense>
  );
}
