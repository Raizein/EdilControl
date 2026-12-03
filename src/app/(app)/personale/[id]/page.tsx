import type { Metadata } from "next";
import { EmployeeDetail } from "@/components/personale/employee-detail";

export const metadata: Metadata = { title: "Scheda dipendente" };

export default async function EmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmployeeDetail id={id} />;
}
