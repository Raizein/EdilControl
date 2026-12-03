import type { Metadata } from "next";
import { EditReportView } from "@/components/rapportini/report-form-views";

export const metadata: Metadata = { title: "Modifica rapportino" };

export default async function EditReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditReportView id={id} />;
}
