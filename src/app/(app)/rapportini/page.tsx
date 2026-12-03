import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportsList } from "@/components/rapportini/reports-list";

export const metadata: Metadata = { title: "Rapportini" };

export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsList />
    </Suspense>
  );
}
