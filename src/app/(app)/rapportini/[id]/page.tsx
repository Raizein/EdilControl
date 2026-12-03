import type { Metadata } from "next";
import { ReportDetail } from "@/components/rapportini/report-detail";

export const metadata: Metadata = { title: "Rapportino" };

export default async function ReportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportDetail id={id} />;
}
